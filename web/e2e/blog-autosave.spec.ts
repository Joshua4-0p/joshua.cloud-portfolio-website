import { test, expect } from './fixtures';
import type { Page } from '@playwright/test';
import { API, art, axeClean, backend, READY, signInAs } from './admin-helpers';

const body = (page: Page) => page.getByRole('textbox', { name: 'Article body' });
const indicator = (page: Page) => page.getByTestId('save-indicator');
const SAVED = /^Saved \d\d:\d\d ✓$/;
const open = async (page: Page) => {
  await page.goto('/edit/?id=a1');
  await expect(body(page)).toBeEditable();
};

test.beforeEach(async ({ page }) => { await signInAs(page, ['admin']); });

test('typing autosaves without clicking save', async ({ page }) => {
  const db = await backend(page, [art('a1', READY)]);
  await open(page);
  await body(page).fill('Typed, never saved by hand.');
  await expect(indicator(page)).toHaveText('Saving…');
  await expect(indicator(page)).toHaveText(SAVED);
  expect(db.calls.filter((c) => c === 'PUT /admin/articles/a1')).toHaveLength(1);
  expect(db.articles.get('a1')!.draft.body).toBe('Typed, never saved by hand.');
  expect(await page.evaluate(() => localStorage.getItem('blog.draft.a1'))).toBeNull(); // the device copy is cleared once saved
});

test('reload mid-edit offers restore and recovers text', async ({ page }) => {
  const db = await backend(page, [art('a1', READY)]);
  let down = true;
  await page.route(API, (r) => (down && r.request().method() === 'PUT' ? r.abort() : r.fallback()));
  await open(page);
  await body(page).fill('Only on this device.');
  await expect(indicator(page)).toHaveText('Offline — saved on this device');
  page.on('dialog', (d) => void d.accept()); // the leave-page prompt
  await page.reload(); // still down: a 2 s retry landing before the reload would save it and leave nothing to restore
  await expect(body(page)).toHaveValue(READY.body); // never restored automatically
  down = false;
  const prompt = page.getByRole('region', { name: 'Restore unsaved changes from this device?' });
  await expect(prompt).toContainText('Only on this device.');
  await axeClean(page);
  await prompt.getByRole('button', { name: 'Restore' }).click();
  await expect(body(page)).toHaveValue('Only on this device.');
  await expect(prompt).toHaveCount(0);
  await expect(indicator(page)).toHaveText(SAVED);
  expect(db.articles.get('a1')!.draft.body).toBe('Only on this device.');
});

test('offline then online syncs', async ({ page, context }) => {
  const db = await backend(page, [art('a1', READY)]);
  await open(page);
  await context.setOffline(true);
  await body(page).fill('Written on a train.');
  await expect(indicator(page)).toHaveText('Offline — saved on this device');
  await page.waitForTimeout(2600); // past the 2 s retry: the next one is 4 s away
  expect(db.calls.filter((c) => c.startsWith('PUT'))).toEqual([]);
  await context.setOffline(false); // the online event saves at once, not after the backoff
  await expect(indicator(page)).toHaveText(SAVED, { timeout: 1500 });
  expect(db.articles.get('a1')!.draft.body).toBe('Written on a train.');
});

test('second tab save causes the conflict dialog in the first', async ({ page, context }) => {
  const db = await backend(context, [art('a1', READY)]); // both tabs share one database
  await open(page);
  const second = await context.newPage();
  await signInAs(second, ['admin']);
  await open(second);
  await body(second).fill('Saved in the second tab.');
  await expect(indicator(second)).toHaveText(SAVED);

  await body(page).fill('Mine, from the first tab.');
  const dialog = page.getByRole('dialog', { name: 'Changed elsewhere' });
  await expect(dialog).toBeVisible();
  await expect(indicator(page)).toHaveText('Changed elsewhere');
  await expect(dialog.getByRole('button', { name: 'Keep mine (overwrite)' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Load the newer version' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Compare side by side' }).click();
  await expect(dialog.getByLabel('This tab (mine)')).toContainText('Mine, from the first tab.');
  await expect(dialog.getByLabel('Newer version')).toContainText('Saved in the second tab.');
  await axeClean(page);
  await page.keyboard.press('Escape'); // leaves the comparison, keeps the choice open
  await expect(dialog.getByLabel('Newer version')).toHaveCount(0);
  await expect(dialog).toBeVisible();

  await dialog.getByRole('button', { name: 'Keep mine (overwrite)' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(indicator(page)).toHaveText(SAVED);
  expect(db.articles.get('a1')!.draft.body).toBe('Mine, from the first tab.');
  expect(db.articles.get('a1')!.version).toBe(3);
});

test('load the newer version replaces the text in this tab', async ({ page }) => {
  const db = await backend(page, [art('a1', READY)]);
  await open(page);
  const a = db.articles.get('a1')!;
  a.version = 5; a.draft = { ...a.draft, body: 'Theirs.' }; // saved elsewhere
  await body(page).fill('Mine.');
  const dialog = page.getByRole('dialog', { name: 'Changed elsewhere' });
  await dialog.getByRole('button', { name: 'Load the newer version' }).click();
  await expect(body(page)).toHaveValue('Theirs.');
  await expect(indicator(page)).toHaveText(SAVED);
  expect(await page.evaluate(() => localStorage.getItem('blog.draft.a1'))).toBeNull();
  await body(page).fill('Theirs, then mine.');
  await expect(indicator(page)).toHaveText(SAVED);
  expect(a.draft.body).toBe('Theirs, then mine.');
});

const seed = (page: Page, key: string, copy: object) =>
  page.addInitScript(([k, v]) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem(k, v); } }, [key, JSON.stringify(copy)]);
const stored = (page: Page, key = 'blog.draft.a1') => page.evaluate((k) => localStorage.getItem(k), key);

test('restore is offered by content and version, not the device clock; nothing is editable until the owner chooses', async ({ page }) => {
  await backend(page, [art('a1', READY, { version: 3 })]);
  // made on version 1, with a device clock far behind the server
  await seed(page, 'blog.draft.a1', { fields: { fields: { ...READY, tags: [], body: 'Offline words.' }, originallyPublishedAt: '' }, at: 0, version: 1 });
  await page.goto('/edit/?id=a1');
  const prompt = page.getByRole('region', { name: 'Restore unsaved changes from this device?' });
  await expect(prompt).toContainText('Offline words.');
  await expect(prompt).toContainText('made on an older version');
  // Typing cannot overwrite the offered copy, so a reload offers it again.
  await expect(body(page)).toBeDisabled();
  await expect(page.getByRole('textbox', { name: 'Title' })).toBeDisabled();
  await axeClean(page);
  await page.reload();
  await expect(prompt).toContainText('Offline words.');
  await prompt.getByRole('button', { name: 'Discard' }).click();
  await expect(prompt).toHaveCount(0);
  await expect(body(page)).toBeEditable();
  await expect(body(page)).toHaveValue(READY.body);
  expect(await stored(page)).toBeNull();
});

test('Discard right away removes the device copy', async ({ page }) => {
  await backend(page, [art('a1', READY)]);
  await seed(page, 'blog.draft.a1', { fields: { fields: { ...READY, tags: [], body: 'Old idea.' }, originallyPublishedAt: '' }, at: 0, version: 1 });
  await page.goto('/edit/?id=a1');
  const prompt = page.getByRole('region', { name: 'Restore unsaved changes from this device?' });
  await expect(prompt).not.toContainText('older version');
  await prompt.getByRole('button', { name: 'Discard' }).click();
  expect(await stored(page)).toBeNull();
});

test('a save the server refuses says the text is kept on this device, without promising a retry', async ({ page }) => {
  await backend(page, [art('a1', READY)]);
  await page.route(API, (r) => (r.request().method() === 'PUT' ? r.fulfill({ status: 413, json: { error: 'invalid' } }) : r.fallback()));
  await open(page);
  await body(page).fill('Too big for the server.');
  await expect(indicator(page)).toHaveText('Save failed — kept on this device');
  expect(JSON.parse((await stored(page))!).fields.fields.body).toBe('Too big for the server.');
});

test('Save draft says "Draft saved." only when everything is saved', async ({ page }) => {
  await backend(page, [art('a1', READY)]);
  let release = () => {};
  const gate = new Promise<void>((r) => { release = r; });
  await page.route(API, async (r) => { if (r.request().method() === 'PUT') await gate; return r.fallback(); });
  await page.clock.install();
  await open(page);
  await page.clock.pauseAt(Date.now() + 60_000); // no autosave timer fires unless the test says so
  await body(page).fill('First.');
  await page.getByRole('button', { name: 'Save draft' }).click(); // its PUT waits at the gate
  await body(page).fill('First, then more.');
  release();
  const toast = page.getByRole('status').filter({ hasText: 'Draft saved' });
  await expect(toast).toHaveText('Draft saved; saving your latest changes…');
  await page.clock.runFor(1500); // the autosave pause
  await expect(indicator(page)).toHaveText(SAVED);
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(toast).toHaveText('Draft saved.');
});

test('a new article typed while its creation fails is kept on the device, retried once at a time, and restorable', async ({ page }) => {
  const db = await backend(page, []);
  let posts = 0, down = true;
  await page.route(API, (r) => {
    if (r.request().method() !== 'POST' || new URL(r.request().url()).pathname !== '/admin/articles') return r.fallback();
    posts++;
    return down ? r.abort() : r.fallback();
  });
  await page.goto('/edit/?new=1');
  await body(page).pressSequentially('Draft from a plane.');
  await expect(indicator(page)).toHaveText('Offline — saved on this device');
  expect(posts).toBe(1); // one POST, not one per keystroke
  expect(JSON.parse((await stored(page, 'blog.draft.new'))!).fields.fields.body).toBe('Draft from a plane.');

  page.on('dialog', (d) => void d.accept()); // the leave-page prompt
  await page.reload();
  const prompt = page.getByRole('region', { name: 'Restore unsaved changes from this device?' });
  await expect(prompt).toContainText('Draft from a plane.');
  down = false;
  await prompt.getByRole('button', { name: 'Restore' }).click();
  await expect(page).toHaveURL(/\/edit\/\?id=n1$/);
  await expect(indicator(page)).toHaveText(SAVED);
  expect(db.articles.get('n1')!.draft.body).toBe('Draft from a plane.');
  expect(await stored(page, 'blog.draft.new')).toBeNull();
});

test('leaving by "← Articles" with unsaved changes asks first', async ({ page }) => {
  await backend(page, [art('a1', READY)]);
  await open(page);
  await body(page).fill('Not saved yet.');
  let asked = '';
  page.once('dialog', (d) => { asked = d.type(); void d.dismiss(); }); // stay on the page
  await page.getByRole('link', { name: '← Articles' }).click();
  await expect.poll(() => asked).toBe('beforeunload');
  await expect(body(page)).toHaveValue('Not saved yet.');
});
