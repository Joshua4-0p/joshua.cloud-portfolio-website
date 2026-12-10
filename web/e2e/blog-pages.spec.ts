import { test, expect } from './fixtures';
import type { Page } from '@playwright/test';
import blog from './fixtures/blog.json';

// Built with BLOG_FIXTURE=1 (scripts/build-e2e.mjs): the pages come from e2e/fixtures/blog.json.
const standalone = blog.articles.find((a) => !a.series)!;
const ARTICLE = `/blog/${standalone.slug}/`;
const STATS = '**/blog/articles/*/stats';
const cors = { 'access-control-allow-origin': '*' };

test('/blog/ lists every fixture article', async ({ page }) => {
  await page.goto('/blog/');
  await expect(page.locator('h1')).toContainText('Blog');
  const cards = page.locator('main article');
  await expect(cards).toHaveCount(blog.articles.length);
  for (const a of blog.articles) {
    await expect(page.getByRole('link', { name: a.title })).toHaveAttribute('href', `/blog/${a.slug}/`);
  }
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/blog\/$/);
});

test('article page renders markdown and code highlighting', async ({ page }) => {
  await page.goto(ARTICLE);
  await expect(page.locator('h1')).toHaveText(standalone.title);
  await expect(page.getByText(standalone.description).first()).toBeVisible();
  await expect(page.locator('.article h2').first()).toBeVisible();
  await expect(page.locator('.article pre code.hljs .hljs-keyword').first()).toBeVisible();
  await expect(page.getByText(`${standalone.readingMinutes} min read`)).toBeVisible();
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', new RegExp(`/blog/${standalone.slug}/$`));
  await expect(page.locator('meta[property="og:type"]')).toHaveAttribute('content', 'article');
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', /\/og\.png$/);
  await expect(page.locator('meta[name="twitter:title"]')).toHaveAttribute('content', new RegExp(standalone.title));
});

test('blog pages use the portfolio palette', async ({ page }) => {
  const colors = async (p: Page, url: string) => {
    await p.goto(url);
    return p.evaluate(() => { const s = getComputedStyle(document.body); return [s.backgroundColor, s.color]; });
  };
  const home = await colors(page, '/');
  expect(home).toEqual(['rgb(11, 11, 12)', 'rgb(242, 237, 228)']);
  expect(await colors(page, '/blog/')).toEqual(home);
  expect(await colors(page, ARTICLE)).toEqual(home);
});

test('nav section links on /blog/ go to /#about', async ({ page }) => {
  await page.goto('/blog/');
  const nav = page.getByRole('navigation', { name: 'Primary' });
  await expect(nav.getByRole('link', { name: /ABOUT/ })).toHaveAttribute('href', '/#about');
  await expect(nav.getByRole('link', { name: /CONTACT/ })).toHaveAttribute('href', '/#contact');
  await expect(nav.getByRole('link', { name: /JOSUE/ })).toHaveAttribute('href', '/#hero');
  await nav.getByRole('link', { name: /ABOUT/ }).click();
  await expect(page).toHaveURL(/\/#about$/);

  await page.goto('/');
  await expect(page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: /ABOUT/ })).toHaveAttribute('href', '#about');
});

test('blog pages mount the floating sound toggle and the footer', async ({ page }) => {
  await page.goto(ARTICLE);
  await expect(page.locator('[data-sound-toggle]')).toHaveCount(2); // floating pill + footer mirror
  await expect(page.locator('button.fixed[data-sound-toggle]')).toBeVisible();
  await expect(page.getByRole('contentinfo')).toBeVisible();
});

test('unpublished overlay appears when stats returns 404', async ({ page }) => {
  await page.route(STATS, (r) => r.fulfill({ status: 404, headers: cors, contentType: 'application/json', body: '{"error":"not_found"}' }));
  await page.goto(ARTICLE);
  await expect(page.getByText('This article is no longer available')).toBeVisible();
  // The withdrawn body leaves the tab order and the accessibility tree.
  const body = page.locator('.article');
  await expect(body.locator('xpath=ancestor-or-self::*[@inert]')).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Back to the blog' })).toBeFocused();
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => !!document.activeElement?.closest('.article'))).toBe(false);
});

test("a 404 that is not the API's not_found (unmatched route) shows no overlay", async ({ page }) => {
  let calls = 0;
  await page.route(STATS, (r) => { calls++; return r.fulfill({ status: 404, headers: cors, contentType: 'application/json', body: '{"message":"Not Found"}' }); });
  await page.goto(ARTICLE);
  await expect.poll(() => calls).toBe(1);
  await page.waitForTimeout(500);
  await expect(page.getByText('This article is no longer available')).toHaveCount(0);
});

test('an article with a wide table and code does not scroll the page sideways at 390 px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(ARTICLE);
  await expect(page.locator('.article .table-scroll table')).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('no overlay when stats succeeds or the API is unreachable', async ({ page }) => {
  let calls = 0;
  await page.route(STATS, (r) => { calls++; return r.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: '{"views":1,"readers":1,"likes":0,"comments":0}' }); });
  await page.goto(ARTICLE);
  await expect.poll(() => calls).toBe(1);
  await expect(page.getByText('This article is no longer available')).toHaveCount(0);

  await page.unroute(STATS); // back to the context-level abort: a network error
  await page.reload();
  await page.waitForTimeout(500);
  await expect(page.getByText('This article is no longer available')).toHaveCount(0);

  await page.route(STATS, (r) => r.fulfill({ status: 500, headers: cors, body: '' }));
  await page.reload();
  await page.waitForTimeout(500);
  await expect(page.getByText('This article is no longer available')).toHaveCount(0);
});

const VIEW = '**/blog/articles/*/view';

test('article page shows live counts from one stats GET and posts one view', async ({ page }) => {
  let stats = 0;
  const views: { id: string; body: { visitorId: string } }[] = [];
  await page.route(STATS, (r) => { stats++; return r.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: '{"views":41,"readers":9,"likes":3,"comments":1}' }); });
  await page.route(VIEW, (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { ...cors, 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'POST' } });
    views.push({ id: r.request().url().split('/').at(-2)!, body: r.request().postDataJSON() });
    return r.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: '{"views":42,"readers":9}' });
  });
  await page.goto(ARTICLE);
  await expect(page.locator('[data-live-counts]')).toHaveText('42 views · 9 readers · 3 likes · 1 comment');
  expect(stats).toBe(1);
  expect(views).toHaveLength(1);
  expect(views[0].id).toBe(standalone.id);
  expect(views[0].body.visitorId).toMatch(/^[0-9a-f-]{36}$/);
  expect(await page.evaluate(() => localStorage.getItem('blog.visitor'))).toBe(views[0].body.visitorId);
});

test('counts stay hidden, with no error shown, when the API answers 429', async ({ page }) => {
  let calls = 0;
  const throttled = (r: import('@playwright/test').Route) => { calls++; return r.fulfill({ status: 429, headers: cors, contentType: 'application/json', body: '{"message":"Too Many Requests"}' }); };
  await page.route(STATS, throttled);
  await page.route(VIEW, throttled);
  await page.goto(ARTICLE);
  await expect.poll(() => calls).toBeGreaterThanOrEqual(2);
  await page.waitForTimeout(300);
  await expect(page.locator('[data-live-counts]')).toHaveCount(0);
  await expect(page.getByText('This article is no longer available')).toHaveCount(0);
});

test('the view response wins even when the stats GET lands after it', async ({ page }) => {
  await page.route(STATS, async (r) => {
    await new Promise((res) => setTimeout(res, 1000));
    return r.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: '{"views":41,"readers":9,"likes":3,"comments":1}' });
  });
  await page.route(VIEW, (r) => r.request().method() === 'OPTIONS'
    ? r.fulfill({ status: 204, headers: { ...cors, 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'POST' } })
    : r.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: '{"views":42,"readers":10}' }));
  await page.goto(ARTICLE);
  await expect(page.locator('[data-live-counts]')).toHaveText('42 views · 10 readers · 3 likes · 1 comment');
});
