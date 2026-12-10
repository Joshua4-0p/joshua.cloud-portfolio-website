import { test, expect } from './fixtures';
import type { Page } from '@playwright/test';
import { art, axeClean, backend, PNG, signInAs } from './admin-helpers';

const md = (name: string, text: string) => ({ name, mimeType: 'text/markdown', buffer: Buffer.from(text) });
const upload = async (page: Page, files: ReturnType<typeof md>[]) => {
  await page.goto('/');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Upload Markdown' }).click();
  await (await chooser).setFiles(files);
};
const body = (page: Page) => page.getByRole('textbox', { name: 'Article body' });

test.beforeEach(async ({ page }) => { await signInAs(page, ['admin']); });

test('uploading a .md creates a draft and does not publish', async ({ page }) => {
  const db = await backend(page, []);
  await upload(page, [
    md('first.md', '---\ntitle: From dev.to\ndescription: Short.\ntags: [AWS, cdk]\ncategories: [aws, Cooking]\nseries: Brand New\ndate: 2024-03-05T10:00:00Z\npublished: true\n---\n\nHello **world**.\n'),
    md('second.md', '# Second one\n\n{% embed https://github.com/a/b %}\n'),
    md('notes.txt', 'not markdown'),
  ]);
  const results = page.getByRole('status').filter({ hasText: 'first.md' });
  await expect(results).toContainText('Unknown category "Cooking"');
  await expect(results).toContainText('{% embed https://github.com/a/b %}');
  await expect(results).toContainText('notes.txt');
  await expect(page.getByRole('link', { name: 'Open draft: From dev.to' })).toBeFocused();
  await axeClean(page);

  expect(db.calls.filter((c) => !c.startsWith('GET'))).toEqual(['POST /admin/series', 'POST /admin/articles', 'POST /admin/articles']);
  expect(db.calls.some((c) => c.includes('/publish'))).toBe(false);
  const first = db.articles.get('n1')!;
  expect(first.status).toBe('draft');
  expect(first.draft).toMatchObject({ title: 'From dev.to', description: 'Short.', body: 'Hello **world**.\n', tags: ['aws', 'cdk'], categories: ['aws'], seriesId: 's2' });
  expect(first.originallyPublishedAt).toBe('2024-03-05');
  expect(db.articles.get('n2')!.draft).toMatchObject({ title: 'Second one', description: '', body: '<https://github.com/a/b>\n' });

  await page.getByRole('link', { name: 'Open draft: From dev.to' }).click();
  await expect(page).toHaveURL(/\/edit\/\?id=n1$/);
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('From dev.to');
  await expect(page.getByTestId('status-badge')).toHaveText('Draft');
});

test('copy to my storage rewrites remote image URLs', async ({ page }) => {
  const db = await backend(page, [art('a1', {
    // Image syntax inside code is a sample: no offer, no picker, never rewritten.
    body: '![a](https://example.org/a.png)\n![b](https://example.org/broken.png)\n![a again](https://example.org/a.png "t")\n```\n![a](https://example.org/a.png)\n```\n`![c](./code.png)` ![local](./pic.png)',
    coverImage: 'https://example.org/cover.png',
  })]);
  await page.goto('/edit/?id=a1');
  await expect(page.getByText('3 images are hosted elsewhere')).toBeVisible();
  await axeClean(page);
  await page.getByRole('button', { name: 'Copy to my storage' }).click();
  await expect(page.getByText('1 image is hosted elsewhere')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'https://example.org/broken.png' })).toBeVisible();
  const imported = db.bodies.filter((b) => b.call === 'POST /admin/images/import').map((b) => b.body.url).sort();
  expect(imported).toEqual(['https://example.org/a.png', 'https://example.org/broken.png', 'https://example.org/cover.png']);
  await expect(body(page)).toHaveValue(/^!\[a\]\(https:\/\/media\.example\.com\/articles\/a1\/imp\d\.webp\)\n!\[b\]\(https:\/\/example\.org\/broken\.png\)\n!\[a again\]\(https:\/\/media\.example\.com\/articles\/a1\/imp\d\.webp "t"\)\n```\n!\[a\]\(https:\/\/example\.org\/a\.png\)\n```\n`!\[c\]\(\.\/code\.png\)` /);
  await expect(page.getByRole('img', { name: 'Cover' })).toHaveAttribute('src', /^https:\/\/media\.example\.com\/articles\/a1\/imp\d\.webp$/);

  // A local path gets its own picker; the one in code does not.
  await expect(page.getByRole('button', { name: /Upload this image/ })).toHaveCount(1);
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Upload this image: ./pic.png' }).click();
  await (await chooser).setFiles({ name: 'pic.png', mimeType: 'image/png', buffer: PNG });
  await expect(body(page)).toHaveValue(/`!\[c\]\(\.\/code\.png\)` !\[local\]\(https:\/\/media\.example\.com\/articles\/a1\/img1\.webp\)$/);
  await expect(page.getByRole('button', { name: /Upload this image/ })).toHaveCount(0);
  // Through edit(): autosave sends the rewritten body.
  await expect.poll(() => db.articles.get('a1')!.draft.body).toContain('articles/a1/img1.webp');
  expect(db.articles.get('a1')!.draft.coverImage).toMatch(/media\.example\.com/);
});

test('upload, edit, then publish works like a written article', async ({ page }) => {
  const db = await backend(page, []);
  await upload(page, [md('ready.md', '---\ntitle: Ready to go\ndescription: All set.\ncategories: AWS\ntags: aws\n---\n# Heading kept\n\nBody.\n')]);
  // Nothing to report: the draft opens straight away.
  await expect(page).toHaveURL(/\/edit\/\?id=n1$/);
  await expect(body(page)).toHaveValue('# Heading kept\n\nBody.\n');
  await body(page).fill('# Heading kept\n\nBody, edited.\n');
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await page.getByRole('dialog', { name: 'Publish article' }).getByRole('button', { name: 'Publish now' }).click();
  await expect(page.getByTestId('status-badge')).toHaveText('Published');
  expect(db.calls.filter((c) => !c.startsWith('GET'))).toEqual(['POST /admin/articles', 'PUT /admin/articles/n1', 'POST /admin/articles/n1/publish']);
  expect(db.articles.get('n1')!.published).toMatchObject({ title: 'Ready to go', body: '# Heading kept\n\nBody, edited.\n', categories: ['aws'] });
});
