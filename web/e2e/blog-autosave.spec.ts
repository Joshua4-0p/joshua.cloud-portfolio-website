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
  down = false;
  await page.reload();
  await expect(body(page)).toHaveValue(READY.body); // never restored automatically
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
