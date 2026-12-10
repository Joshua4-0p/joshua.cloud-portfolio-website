import { test, expect } from './fixtures';
import type { Page } from '@playwright/test';
import blog from './fixtures/blog.json';

// Built with BLOG_FIXTURE=1 (scripts/build-e2e.mjs); Pagefind indexes out/blog/ in postbuild.
const STATS = /\/blog\/stats\?ids=/;
const cors = { 'access-control-allow-origin': '*' };
// A search result waits on hydration plus a cold Pagefind (worker, wasm, index chunks): slow on a loaded CI box.
const SEARCH = { timeout: 15_000 };
const cards = (page: Page) => page.locator('main article');
const titles = (page: Page) => cards(page).locator('h2');
const search = (page: Page) => page.getByRole('searchbox', { name: 'Search articles' });
const byTitle = (re: RegExp) => blog.articles.filter((a) => re.test(a.title)).map((a) => a.title);

test('cards show title, description, date, category, tags, image and counts', async ({ page }) => {
  const asked: string[] = [];
  await page.route(STATS, (r) => {
    asked.push(new URL(r.request().url()).searchParams.get('ids')!);
    const s = { views: 5, readers: 3, likes: 2, comments: 1 };
    return r.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(Object.fromEntries(blog.articles.map((a) => [a.id, s]))) });
  });
  await page.goto('/blog/');
  await expect(titles(page)).toHaveText(blog.articles.map((a) => a.title)); // newest first
  const card = cards(page).filter({ hasText: 'CDK from zero, part 2' });
  await expect(card).toContainText('Part 2 of a fixture series about AWS CDK.');
  await expect(card.locator('time')).toHaveText('20 Nov 2026');
  await expect(card).toContainText('DevOps');
  await expect(card).toContainText('#cdk');
  const img = card.locator('img');
  await expect(img).toHaveAttribute('src', '/images/flyer-cicd-640.webp');
  await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
  await expect(card.locator('[data-live-counts]')).toHaveText('5 views · 2 likes · 1 comment');
  // No cover image: the typographic cover instead.
  await expect(cards(page).filter({ hasText: 'Hello, Cloud' }).locator('[data-cover]')).toBeVisible();
  // The whole card is one link to the article: the date line, the cover and the counts all sit under it.
  await card.scrollIntoViewIfNeeded();
  for (const part of ['time', 'img', '[data-live-counts]'])
    expect(await card.locator(part).evaluate((el) => {
      const r = el.getBoundingClientRect();
      return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('a')?.getAttribute('href');
    })).toBe('/blog/cdk-from-zero-part-2/');
  expect(asked).toHaveLength(1);
  expect(asked[0].split(',').sort()).toEqual(blog.articles.map((a) => a.id).sort());
});

test('search finds an article by a word only in its body', async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route('**/pagefind/pagefind.js', async (r) => { await held; return r.continue(); });
  await page.goto('/blog/');
  await search(page).fill('Lambda');
  await expect(page.locator('[data-skeleton]').first()).toBeVisible(); // skeletons while Pagefind loads
  release();
  await expect(titles(page)).toHaveText(['Hello, Cloud'], SEARCH);
  await expect(page.getByRole('status')).toHaveText('1 article');
  await expect(page).toHaveURL(/\/blog\/\?q=Lambda$/);
  await expect(page.locator('[data-skeleton]')).toHaveCount(0);
});

test('search by tag', async ({ page }) => {
  await page.goto('/blog/');
  await search(page).fill('iac');
  await expect(titles(page)).toHaveText(['CDK from zero, part 1'], SEARCH);
});

test('category filter shows only that category', async ({ page }) => {
  await page.goto('/blog/');
  const chips = page.getByRole('group', { name: 'Categories' });
  await expect(chips.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
  await chips.getByRole('button', { name: 'DevOps' }).click();
  await expect(chips.getByRole('button', { name: 'DevOps' })).toHaveAttribute('aria-pressed', 'true');
  await expect(chips.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'false');
  await expect(titles(page)).toHaveText(byTitle(/CDK/));
  await expect(page).toHaveURL(/\/blog\/\?category=devops$/);
  await page.reload(); // the URL is the state
  await expect(titles(page)).toHaveText(byTitle(/CDK/));
  await chips.getByRole('button', { name: 'All' }).click();
  await expect(titles(page)).toHaveCount(blog.articles.length);
  await expect(page).toHaveURL(/\/blog\/$/);
});

test('search and category work together', async ({ page }) => {
  await page.goto('/blog/?q=fixture');
  await expect(search(page)).toHaveValue('fixture');
  await expect(titles(page)).toHaveCount(3, SEARCH);
  await page.getByRole('group', { name: 'Categories' }).getByRole('button', { name: 'DevOps' }).click();
  await expect(titles(page)).toHaveText(byTitle(/CDK/), SEARCH);
  await expect(page).toHaveURL(/\/blog\/\?q=fixture&category=devops$/);
  await page.getByRole('group', { name: 'Categories' }).getByRole('button', { name: 'Cloud Computing' }).click();
  await expect(titles(page)).toHaveText(['Hello, Cloud'], SEARCH);
});

test('/blog/category/devops/ is pre-rendered with the chip active', async ({ page }) => {
  const html = await (await page.request.get('/blog/category/devops/')).text();
  for (const t of byTitle(/CDK/)) expect(html).toContain(t);
  expect(html).not.toContain('Hello, Cloud');
  await page.goto('/blog/category/devops/');
  await expect(page.locator('h1')).toHaveText('DevOps');
  await expect(page.getByRole('group', { name: 'Categories' }).getByRole('button', { name: 'DevOps' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/blog\/category\/devops\/$/);
  await expect(titles(page)).toHaveText(byTitle(/CDK/));
  // Search on a category page stays inside the category.
  await search(page).fill('fixture');
  await expect(titles(page)).toHaveText(byTitle(/CDK/), SEARCH);
  // Another chip goes to the index with that filter (and the query).
  await page.getByRole('group', { name: 'Categories' }).getByRole('button', { name: 'Cloud Computing' }).click();
  await expect(page).toHaveURL(/\/blog\/\?q=fixture&category=cloud-computing$/);
  await expect(titles(page)).toHaveText(['Hello, Cloud'], SEARCH);
});

test('no results shows the empty state', async ({ page }) => {
  await page.goto('/blog/');
  await search(page).fill('zzqxv');
  await expect(page.getByRole('status')).toHaveText('No articles match — try another word or category', SEARCH);
  await expect(cards(page)).toHaveCount(0);
});

test('index.json lists every article newest first', async ({ page }) => {
  const r = await page.request.get('/blog/index.json');
  expect(r.ok()).toBe(true);
  const list = await r.json();
  expect(list.map((c: { slug: string }) => c.slug)).toEqual(blog.articles.map((a) => a.slug));
  expect(Object.keys(list[0]).sort()).toEqual(['categories', 'date', 'description', 'id', 'slug', 'tags', 'title']);
  expect(list[1].coverImage).toBe('/images/flyer-cicd-640.webp');
});

test('360px has no horizontal scroll', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  for (const url of ['/blog/', '/blog/category/devops/']) {
    await page.goto(url);
    await expect(cards(page).first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});
