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
const chip = (page: Page, name: string) => page.getByRole('navigation', { name: 'Categories' }).getByRole('link', { name, exact: true });
const NO_MATCH = 'No articles match — try another word or category';
/** Chips are real links: before hydration a click navigates to the category page, so in-place tests wait for React. */
const hydrated = (page: Page) => page.waitForFunction(() => Object.keys(document.getElementById('blog-q') ?? {}).some((k) => k.startsWith('__reactProps')));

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

test('search finds an article by a word only in its title', async ({ page }) => {
  await page.goto('/blog/');
  await search(page).fill('Gateway');
  await expect(titles(page)).toHaveText(['API Gateway basics'], SEARCH);
  await expect(page.getByRole('status')).toHaveText('1 article');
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
  await hydrated(page);
  const all = chip(page, 'All');
  await expect(all).toHaveAttribute('aria-current', 'page');
  await chip(page, 'DevOps').click();
  await expect(chip(page, 'DevOps')).toHaveAttribute('aria-current', 'page');
  await expect(all).not.toHaveAttribute('aria-current');
  await expect(titles(page)).toHaveText(byTitle(/CDK/));
  await expect(page).toHaveURL(/\/blog\/\?category=devops$/); // filtered in place, not navigated
  await page.reload(); // the URL is the state
  await expect(titles(page)).toHaveText(byTitle(/CDK/));
  await hydrated(page);
  await all.click();
  await expect(titles(page)).toHaveCount(blog.articles.length);
  await expect(page).toHaveURL(/\/blog\/$/);
});

test('category chips are links to the category pages (crawlable, no JS needed)', async ({ page }) => {
  const html = await (await page.request.get('/blog/')).text();
  expect(html).toContain('href="/blog/category/devops/"');
  expect(html).toContain('href="/blog/category/cloud-computing/"');
});

test('search and category work together', async ({ page }) => {
  await page.goto('/blog/?q=fixture');
  await expect(search(page)).toHaveValue('fixture'); // read from the URL after hydration
  await expect(titles(page)).toHaveCount(3, SEARCH);
  await chip(page, 'DevOps').click();
  await expect(titles(page)).toHaveText(byTitle(/CDK/), SEARCH);
  await expect(page).toHaveURL(/\/blog\/\?q=fixture&category=devops$/);
  await chip(page, 'Cloud Computing').click();
  await expect(titles(page)).toHaveText(['Hello, Cloud'], SEARCH);
});

test('/blog/category/devops/ is pre-rendered with the chip active', async ({ page }) => {
  const html = await (await page.request.get('/blog/category/devops/')).text();
  for (const t of byTitle(/CDK/)) expect(html).toContain(t);
  expect(html).not.toContain('Hello, Cloud');
  await page.goto('/blog/category/devops/');
  await expect(page.locator('h1')).toHaveText('DevOps');
  await expect(chip(page, 'DevOps')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/blog\/category\/devops\/$/);
  await expect(titles(page)).toHaveText(byTitle(/CDK/));
  // Search on a category page stays inside the category.
  await hydrated(page);
  await search(page).fill('fixture');
  await expect(page.getByRole('status')).toHaveText('2 articles', SEARCH);
  await expect(titles(page)).toHaveText(byTitle(/CDK/));
  // Another chip goes to that category page, keeping the query.
  await chip(page, 'Cloud Computing').click();
  await expect(page).toHaveURL(/\/blog\/category\/cloud-computing\/\?q=fixture$/);
  await expect(page.locator('h1')).toHaveText('Cloud Computing');
  await expect(search(page)).toHaveValue('fixture');
  await expect(titles(page)).toHaveText(['Hello, Cloud'], SEARCH);
});

test('the byline is not searchable', async ({ page }) => {
  await page.goto('/blog/');
  await search(page).fill('Engineer'); // in every article's byline ("Cloud & DevOps Engineer"), never in content
  await expect(page.getByRole('status')).toHaveText(NO_MATCH, SEARCH);
});

test('the nav BLOG link resets a filtered /blog/', async ({ page }) => {
  await page.goto('/blog/?q=fixture&category=devops');
  await expect(titles(page)).toHaveText(byTitle(/CDK/), SEARCH);
  await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: /BLOG/ }).click();
  await expect(page).toHaveURL(/\/blog\/$/);
  await expect(search(page)).toHaveValue('');
  await expect(chip(page, 'All')).toHaveAttribute('aria-current', 'page');
  await expect(titles(page)).toHaveCount(blog.articles.length);
});

test('no results shows the empty state', async ({ page }) => {
  await page.goto('/blog/');
  await search(page).fill('zzqxv');
  await expect(page.getByRole('status')).toHaveText(NO_MATCH, SEARCH);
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
