import { test, expect } from './fixtures';
import type { Page, Route } from '@playwright/test';
import { API, axeClean, signInAs } from './admin-helpers';

// A small in-memory admin API (shapes from infra/lambda/blog/admin.ts) plus the S3 presigned POST and the media CDN.
const S3 = /media-bucket\.s3\.us-east-1\.amazonaws\.com/;
const MEDIA = /media\.example\.com/;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const pixel = { name: 'pixel.png', mimeType: 'image/png', buffer: PNG };
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64'); // 1x1
const gif = (extra: number) => ({ name: 'image.gif', mimeType: 'image/gif', buffer: Buffer.concat([GIF, Buffer.alloc(extra)]) });

type Fields = { title: string; description: string; body: string; categories: string[]; tags: string[]; seriesId?: string; coverImage?: string };
type Art = { id: string; slug: string; status: string; version: number; draft: Fields & { savedAt: string }; published?: Fields; publishedAt?: string; originallyPublishedAt?: string; updatedAt: string; hasUnpublishedChanges: boolean };

const art = (id: string, f: Partial<Fields> = {}, extra: Partial<Art> = {}): Art => ({
  id, slug: '', status: 'draft', version: 1, updatedAt: '2026-12-01T10:00:00Z', hasUnpublishedChanges: false,
  draft: { title: '', description: '', body: '', categories: [], tags: [], savedAt: '2026-12-01T10:00:00Z', ...f }, ...extra,
});
const READY = { title: 'My Title', description: 'A short summary.', body: 'Some **text**.', categories: ['aws'] };

async function backend(page: Page, articles: Art[], s3: (r: Route) => Promise<void> = (r) => r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } })) {
  const db = {
    articles: new Map(articles.map((a) => [a.id, a])),
    series: [{ id: 's1', slug: 'serverless', name: 'Serverless' }] as { id: string; slug: string; name: string }[],
    categories: [{ slug: 'aws', name: 'AWS', order: 1 }, { slug: 'devops', name: 'DevOps', order: 2 }],
    tags: [{ slug: 'aws', name: 'aws', count: 3 }, { slug: 'cdk', name: 'cdk', count: 1 }],
    calls: [] as string[],
    bodies: [] as { call: string; body: Record<string, unknown> }[],
  };
  await page.route(API, async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname, m = req.method();
    const call = `${m} ${p}`;
    const body = req.postData() ? JSON.parse(req.postData()!) : {};
    if (p !== '/admin/build') { db.calls.push(call); db.bodies.push({ call, body }); }
    const ok = (json: unknown, status = 200, headers: Record<string, string> = {}) => route.fulfill({ status, json, headers });
    const id = p.split('/')[3];
    const a = db.articles.get(id);
    if (call === 'GET /admin/articles') return ok({ items: [...db.articles.values()] });
    if (call === 'POST /admin/articles') { const n = art('n1'); db.articles.set('n1', n); return ok(n, 201); }
    if (call === 'GET /admin/series') return ok({ items: db.series });
    if (call === 'POST /admin/series') { const s = { id: `s${db.series.length + 1}`, slug: 'x', name: body.name }; db.series.push(s); return ok(s, 201); }
    if (call === 'GET /admin/categories') return ok({ items: db.categories });
    if (call === 'GET /admin/tags') return ok({ items: db.tags });
    if (call === 'GET /admin/build') return ok({ status: 'NONE' });
    if (call === 'POST /admin/images/upload-url')
    {
      const key = `articles/a1/${body.contentType === 'image/gif' ? `g${body.bytes}.gif` : 'img1.webp'}`; // GIFs keep their size
      return ok({ url: 'https://media-bucket.s3.us-east-1.amazonaws.com/', fields: { key }, publicUrl: `https://media.example.com/${key}`, key });
    }
    if (m === 'DELETE' && p.startsWith('/admin/categories/')) return ok({ error: 'conflict', inUse: 2 }, 409);
    if (m === 'PUT' && /\/admin\/series\/\w+\/order/.test(p)) return ok({ articleIds: body.articleIds });
    if (!a) return ok({ error: 'not_found' }, 404);
    if (m === 'GET') return ok(a, 200, { etag: `"${a.version}"` });
    if (m === 'PUT') {
      if (req.headers()['if-match'] !== String(a.version)) return ok({ error: 'conflict', current: a }, 409);
      a.version++; a.draft = { ...body.fields, savedAt: '2026-12-09T10:00:00Z' };
      return ok({ version: a.version, savedAt: a.draft.savedAt });
    }
    if (p.endsWith('/publish')) {
      a.status = 'published'; a.slug ||= 'my-title'; a.publishedAt ??= '2026-12-09T10:00:00Z'; a.published = a.draft;
      return ok({ status: 'published', slug: a.slug, jobId: 'j1' });
    }
    if (p.endsWith('/unpublish')) { a.status = 'unlisted'; return ok({ status: 'unlisted', jobId: 'j2' }); }
    if (m === 'DELETE') { db.articles.delete(id); return route.fulfill({ status: 204 }); }
    return ok({ error: 'not_found' }, 404);
  });
  await page.route(S3, s3);
  await page.route(MEDIA, (r) => r.fulfill({ body: PNG, contentType: 'image/png' }));
  return db;
}

const open = async (page: Page, id = 'a1') => {
  await page.goto(`/edit/?id=${id}`);
  await expect(page.getByRole('textbox', { name: 'Article body' })).toBeEditable();
};
const body = (page: Page) => page.getByRole('textbox', { name: 'Article body' });
const badge = (page: Page) => page.getByTestId('status-badge');

test.beforeEach(async ({ page }) => { await signInAs(page, ['admin']); });

test('typing markdown and using the toolbar mix', async ({ page }) => {
  await backend(page, [art('a1')]);
  await open(page);
  await body(page).click();
  await page.keyboard.type('Hello');
  await page.keyboard.press('Shift+Home');
  await page.keyboard.press('Control+b');
  await page.keyboard.press('End');
  await page.keyboard.type(' world');
  await expect(body(page)).toHaveValue('**Hello** world');
  await expect(body(page)).toBeFocused();

  // a toolbar button keeps focus in the body and is undoable
  await page.keyboard.press('Shift+Home');
  await page.getByRole('button', { name: 'Heading 2' }).click();
  await expect(body(page)).toHaveValue('## **Hello** world');
  await expect(body(page)).toBeFocused();
  await page.keyboard.press('Control+z');
  await expect(body(page)).toHaveValue('**Hello** world');
});

test('preview shows bold, table and highlighted code', async ({ page }) => {
  await backend(page, [art('a1')]);
  await open(page);
  await body(page).fill('A **bold** move.\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n```ts\nconst x = 1;\n```\n\n==marked==\n\n![elsewhere](https://example.org/x.png)');
  await page.getByRole('tab', { name: 'Preview' }).click();
  const preview = page.getByRole('tabpanel', { name: 'Preview' });
  await expect(preview.locator('strong')).toHaveText('bold');
  await expect(preview.locator('table td').first()).toHaveText('1');
  await expect(preview.locator('pre code .hljs-keyword')).toHaveText('const');
  await expect(preview.locator('mark')).toHaveText('marked');
  await expect(preview.getByText('Copy to my storage')).toBeVisible(); // not on the media CDN: no <img> request
  await expect(preview.locator('img')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Write' }).click();
  await expect(body(page)).toBeVisible();
});

test('image upload inserts at the cursor and appears in preview', async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  const db = await backend(page, [art('a1')], async (r) => { await gate; await r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } }); });
  await open(page);
  await body(page).fill('before after');
  await body(page).evaluate((t: HTMLTextAreaElement) => t.setSelectionRange(7, 7));
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Insert image' }).click();
  await (await chooser).setFiles(pixel);
  await expect(body(page)).toHaveValue('before ![Uploading pixel.png…]()after');
  release();
  await expect(body(page)).toHaveValue('before ![pixel](https://media.example.com/articles/a1/img1.webp)after');
  expect(db.bodies.find((b) => b.call === 'POST /admin/images/upload-url')?.body).toMatchObject({ articleId: 'a1', contentType: 'image/webp' });
  await page.getByRole('tab', { name: 'Preview' }).click();
  await expect(page.getByRole('tabpanel', { name: 'Preview' }).locator('img')).toHaveAttribute('src', 'https://media.example.com/articles/a1/img1.webp');
});

test('two uploads with the same file name each land in their own spot, whatever order they finish in', async ({ page }) => {
  const held: Route[] = [];
  let both!: () => void;
  const ready = new Promise<void>((r) => { both = r; });
  await backend(page, [art('a1')], async (r) => { held.push(r); if (held.length === 2) both(); });
  await open(page);
  await body(page).fill('before after');
  await body(page).evaluate((t: HTMLTextAreaElement) => t.setSelectionRange(7, 7));
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Insert image' }).click();
  await (await chooser).setFiles([gif(0), gif(10)]); // same name, different sizes
  const [small, big] = [GIF.length, GIF.length + 10];
  await ready;
  // the second image finishes first
  const sizeOf = (r: Route) => (r.request().postDataBuffer()?.toString('latin1').includes(`g${big}.gif`) ? big : small);
  held.sort((a, b) => sizeOf(b) - sizeOf(a));
  for (const r of held) {
    await r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
    await expect(body(page)).toHaveValue(new RegExp(`g${sizeOf(r)}\\.gif`)); // resolved before the next one is released
  }
  await expect(body(page)).toHaveValue(`before ![image](https://media.example.com/articles/a1/g${small}.gif)![image](https://media.example.com/articles/a1/g${big}.gif)after`);
});

test('failed image upload removes the placeholder and shows an error', async ({ page }) => {
  await backend(page, [art('a1')], (r) => r.fulfill({ status: 403, headers: { 'access-control-allow-origin': '*' } }));
  await open(page);
  await body(page).fill('before after');
  await body(page).evaluate((t: HTMLTextAreaElement) => t.setSelectionRange(7, 7));
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Insert image' }).click();
  await (await chooser).setFiles(pixel);
  await expect(page.getByRole('status').filter({ hasText: 'Image upload failed (403).' })).toBeVisible();
  await expect(body(page)).toHaveValue('before after');
});

test('tags: pick existing, create new, max 4, remove', async ({ page }) => {
  const db = await backend(page, [art('a1', READY)]);
  await open(page);
  const input = page.getByRole('combobox', { name: 'Add a tag' });
  await expect(page.locator('datalist option')).toHaveCount(2); // existing tags are offered
  await input.fill('aws');
  await input.press('Enter');
  await input.fill('New-Tag,');
  await expect(page.getByText('Invalid tag')).toHaveCount(0);
  await input.fill('bad tag!');
  await input.press('Enter');
  await expect(page.getByText('Invalid tag')).toBeVisible();
  await input.fill('cdk');
  await input.press('Enter');
  await input.fill('four');
  await input.press('Enter');
  const list = page.getByRole('list', { name: 'Tags' });
  await expect(list.getByRole('listitem')).toHaveText(['aws', 'new-tag', 'cdk', 'four'].map((t) => new RegExp(`^${t}`)));
  await expect(input).toBeDisabled();
  await page.getByRole('button', { name: 'Remove tag aws' }).click();
  await expect(input).toBeEnabled();
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Draft saved' })).toBeVisible();
  expect(db.bodies.findLast((b) => b.call === 'PUT /admin/articles/a1')?.body).toMatchObject({ fields: { tags: ['new-tag', 'cdk', 'four'] } });
});

test('series: create a new series by name, then a second article picks it', async ({ page }) => {
  const db = await backend(page, [art('a1', READY), art('a2', READY)]);
  await open(page, 'a1');
  await page.getByRole('radio', { name: 'New series' }).check();
  await page.getByRole('textbox', { name: 'Series name' }).fill('Serverless Saga');
  await page.getByRole('button', { name: 'Create series' }).click();
  await expect(page.getByRole('combobox', { name: 'Series' })).toHaveValue('s2');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Draft saved' })).toBeVisible();
  expect(db.bodies.find((b) => b.call === 'POST /admin/series')?.body).toEqual({ name: 'Serverless Saga' });
  expect(db.articles.get('a1')!.draft.seriesId).toBe('s2');

  await open(page, 'a2');
  await page.getByRole('radio', { name: 'Existing series' }).check();
  await page.getByRole('combobox', { name: 'Series' }).selectOption({ label: 'Serverless Saga' });
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Draft saved' })).toBeVisible();
  expect(db.articles.get('a2')!.draft.seriesId).toBe('s2');
});

test('publish blocked with errors listed when description > 150 words', async ({ page }) => {
  const db = await backend(page, [art('a1', { ...READY, description: 'word '.repeat(151).trim() })]);
  await open(page);
  await expect(page.getByText('151 / 150 words')).toBeVisible();
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Fix these' })).toContainText('Description is over 150 words.');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(db.calls.filter((c) => !c.startsWith('GET'))).toEqual([]);
});

test('publish → unpublish → update flow calls the right endpoints and badges change', async ({ page }) => {
  const db = await backend(page, [art('a1', READY)]);
  await open(page);
  await expect(badge(page)).toHaveText('Draft');
  await expect(page.getByRole('button', { name: 'Delete' })).toBeVisible();

  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Publish article' });
  await expect(dialog).toContainText('/blog/my-title/');
  await expect(dialog.getByRole('checkbox', { name: 'Notify subscribers' })).toBeChecked();
  await dialog.getByRole('button', { name: 'Publish now' }).click();
  await expect(badge(page)).toHaveText('Published');
  await expect(page.getByRole('button', { name: 'Delete' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Update published article' })).toHaveCount(0);

  await body(page).fill('Some **new** text.');
  await expect(badge(page)).toHaveText('Published · unpublished changes');
  await page.getByRole('button', { name: 'Update published article' }).click();
  await expect(badge(page)).toHaveText('Published');

  await page.getByRole('button', { name: 'Unpublish' }).click();
  await page.getByRole('dialog', { name: 'Unpublish article' }).getByRole('button', { name: 'Unpublish' }).click();
  await expect(badge(page)).toHaveText('Unpublished');
  await expect(page.getByRole('button', { name: 'Publish', exact: true })).toBeVisible();

  expect(db.calls.filter((c) => !c.startsWith('GET'))).toEqual([
    'POST /admin/articles/a1/publish',
    'PUT /admin/articles/a1', 'POST /admin/articles/a1/publish',
    'POST /admin/articles/a1/unpublish',
  ]);
  const publishes = db.bodies.filter((b) => b.call.endsWith('/publish')).map((b) => b.body);
  expect(publishes).toEqual([{ notify: true }, { notify: false }]);
  expect(db.articles.get('a1')!.published!.body).toBe('Some **new** text.');
});

test('the PII override counts for one publish only, and Update asks again', async ({ page }) => {
  const db = await backend(page, [art('a1', { ...READY, body: 'My CGPA is 3.9.' })]);
  await open(page);
  const publishBtn = page.getByRole('button', { name: 'Publish', exact: true });
  const warning = page.getByRole('alert').filter({ hasText: 'personal data' });
  const override = page.getByRole('checkbox', { name: /publish anyway/ });

  await publishBtn.click();
  await expect(warning).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await override.check();
  await publishBtn.click();
  await page.getByRole('dialog', { name: 'Publish article' }).getByRole('button', { name: 'Publish now' }).click();
  await expect(badge(page)).toHaveText('Published');
  await expect(warning).toHaveCount(0);

  await body(page).fill('My CGPA is 4.0.');
  const update = page.getByRole('button', { name: 'Update published article' });
  await update.click();
  await expect(warning).toBeVisible();
  await expect(override).not.toBeChecked();
  expect(db.calls.filter((c) => c.endsWith('/publish'))).toHaveLength(1);

  // a new kind of hit after ticking the box needs a fresh confirmation
  await override.check();
  await body(page).fill('My CGPA is 4.0. Date of birth: never.');
  await update.click();
  await expect(override).not.toBeChecked();
  expect(db.calls.filter((c) => c.endsWith('/publish'))).toHaveLength(1);

  await override.check();
  await update.click();
  await expect(badge(page)).toHaveText('Published');
  expect(db.calls.filter((c) => c.endsWith('/publish'))).toHaveLength(2);
});

test('save draft conflict shows a plain message', async ({ page }) => {
  const db = await backend(page, [art('a1', READY)]);
  await open(page);
  db.articles.get('a1')!.version = 9; // saved elsewhere
  await body(page).fill('mine');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'changed somewhere else' })).toBeVisible();
});

test('new article creates a draft and opens it; delete returns to the list', async ({ page }) => {
  const db = await backend(page, []);
  await page.goto('/');
  await page.getByRole('button', { name: 'New article' }).click();
  await expect(page).toHaveURL(/\/edit\/\?id=n1$/);
  await expect(body(page)).toBeEditable();
  await page.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('dialog', { name: 'Delete article' }).getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('heading', { name: 'Articles' })).toBeVisible();
  expect(db.calls).toContain('DELETE /admin/articles/n1');
});

test('editor keyboard path passes axe', async ({ page }) => {
  await backend(page, [art('a1', READY)]);
  await open(page);
  await axeClean(page);
  await page.getByRole('textbox', { name: 'Title' }).focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('textbox', { name: 'Description' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Heading 1' })).toBeFocused();
  for (let i = 0; i < 16; i++) await page.keyboard.press('Tab'); // every toolbar button, then the body
  await expect(body(page)).toBeFocused();
  page.once('dialog', (d) => void d.accept('')); // the code-language prompt
  await page.keyboard.press('Control+Shift+K');
  await expect(body(page)).toHaveValue(/```\ncode\n```/);

  await page.getByRole('tab', { name: 'Write' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Preview' })).toHaveAttribute('aria-selected', 'true');
  await axeClean(page);
  await page.keyboard.press('ArrowLeft');

  const publish = page.getByRole('button', { name: 'Publish', exact: true });
  await publish.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Publish article' });
  await expect(dialog).toBeVisible();
  await axeClean(page);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(publish).toBeFocused();
});

test('series manager reorders parts with buttons; taxonomy refuses deleting a category in use', async ({ page }) => {
  const part = (id: string, title: string, pos: number) =>
    art(id, { ...READY, title, seriesId: 's1' }, { status: 'published', slug: id, publishedAt: '2026-11-01T00:00:00Z', published: { ...READY, tags: [], title, seriesId: 's1', seriesPosition: pos } as Fields });
  const db = await backend(page, [part('p1', 'Part one', 1), part('p2', 'Part two', 2)]);
  await page.goto('/#series');
  const parts = page.getByRole('list', { name: 'Parts of Serverless' });
  await expect(parts.getByRole('listitem')).toHaveText([/Part one/, /Part two/]);
  await parts.getByRole('button', { name: 'Move Part two up' }).focus();
  await page.keyboard.press('Enter');
  await expect(parts.getByRole('listitem')).toHaveText([/Part two/, /Part one/]);
  expect(db.bodies.find((b) => b.call === 'PUT /admin/series/s1/order')?.body).toEqual({ articleIds: ['p2', 'p1'] });
  await axeClean(page);

  await page.getByRole('link', { name: 'Categories & tags' }).click();
  await page.getByRole('button', { name: 'Delete category AWS' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'used by 2 articles' })).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'cdk' })).toContainText('1');
  await axeClean(page);
});
