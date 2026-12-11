import { test, expect } from './fixtures';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import blog from './fixtures/blog.json';
import { SITE_URL } from '../src/content/site';

// Built with BLOG_FIXTURE=1 (scripts/build-e2e.mjs): pages, RSS and sitemap come from e2e/fixtures/blog.json.
const STATS = '**/blog/articles/*/stats';
const cors = { 'access-control-allow-origin': '*' };
const hello = blog.articles.find((a) => a.slug === 'hello-cloud')!;
const part1 = blog.articles.find((a) => a.slug === 'cdk-from-zero-part-1')!;
const part2 = blog.articles.find((a) => a.slug === 'cdk-from-zero-part-2')!;
const canonical = `${SITE_URL}/blog/${hello.slug}/`;
const noShareApi = (page: Page) => page.addInitScript(() => { delete (Navigator.prototype as { share?: unknown }).share; });
const hydrated = (page: Page) => page.waitForFunction(() =>
  Object.keys(document.querySelector('[data-share-toggle]') ?? {}).some((k) => k.startsWith('__reactProps')));
const seriesBoxes = (page: Page) => page.locator('[data-series-box]');
// Below 1024 px the engagement bar only shows once the page has scrolled 120 px.
const revealBar = (page: Page) => page.evaluate(() => window.scrollBy(0, 200));
const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page }).analyze();
  return r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
};

test('shows title, description, author, date, updated date, reading time, categories, tags, counts', async ({ page }) => {
  await page.route(STATS, (r) => r.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: '{"views":41,"readers":9,"likes":3,"comments":1}' }));
  await page.goto(`/blog/${hello.slug}/`);
  await expect(page.locator('h1')).toHaveText(hello.title);
  const header = page.locator('article header');
  await expect(header).toContainText(hello.description);
  await expect(header).toContainText('Tiaya Fotseu Josue');
  await expect(header.locator(`time[datetime="${hello.date}"]`)).toHaveText('5 Dec 2026');
  await expect(header.locator(`time[datetime="${hello.updatedAt}"]`)).toHaveText('8 Dec 2026');
  await expect(header).toContainText('Updated 8 Dec 2026');
  await expect(header).toContainText('1 min read');
  await expect(header.getByRole('link', { name: 'Cloud Computing' })).toHaveAttribute('href', '/blog/category/cloud-computing/');
  // A category slug missing from the taxonomy is a plain chip, not a link to a page that does not exist.
  await expect(header.locator('[data-orphan-category]')).toHaveText('orphan-topic');
  await expect(header.locator('a[href="/blog/category/orphan-topic/"]')).toHaveCount(0);
  await expect(header).toContainText('#aws');
  await expect(header).toContainText('#serverless');
  await expect(header.locator('[data-live-counts]')).toHaveText(/41 views · 9 readers · 3 likes · 1 comment/);
  // The engagement bar shows the like and comment counts from the same GET, and the share button.
  const bar = page.locator('[data-engagement-bar]');
  await expect(bar.getByText('3', { exact: true })).toBeVisible();
  await expect(bar.getByRole('button', { name: 'Share' })).toBeVisible();
  // Not updated: no "Updated" line.
  await page.goto(`/blog/${part2.slug}/`);
  await expect(page.locator('article header')).not.toContainText('Updated');
});

test('series box says "This article is part of the <name> series", Part 2 of 2, prev link works', async ({ page }) => {
  await page.goto(`/blog/${part2.slug}/`);
  await expect(seriesBoxes(page)).toHaveCount(2); // top and bottom
  const box = seriesBoxes(page).first();
  await expect(box).toContainText('This article is part of the CDK from zero series');
  await expect(box.locator('strong')).toHaveText('CDK from zero');
  await expect(box).toContainText('Part 2 of 2');
  await box.locator('summary').click();
  const parts = box.locator('ol li a');
  await expect(parts).toContainText([part1.title, part2.title]);
  await expect(parts.nth(1)).toHaveAttribute('aria-current', 'page');
  await expect(parts.nth(0)).not.toHaveAttribute('aria-current');
  await expect(box.getByRole('link', { name: /Next/ })).toHaveCount(0);
  await box.getByRole('link', { name: /Previous/ }).click();
  await expect(page).toHaveURL(new RegExp(`/blog/${part1.slug}/$`));
  await expect(seriesBoxes(page).first()).toContainText('Part 1 of 2');
  await expect(seriesBoxes(page).first().getByRole('link', { name: /Next/ })).toHaveAttribute('href', `/blog/${part2.slug}/`);
  await expect(page.locator('[data-series-box]')).toHaveCount(2);
  // A standalone article has none.
  await page.goto(`/blog/${hello.slug}/`);
  await expect(seriesBoxes(page)).toHaveCount(0);
});

test('series overview lists parts in order', async ({ page }) => {
  await page.goto('/blog/series/cdk-from-zero/');
  await expect(page.locator('h1')).toHaveText('CDK from zero');
  await expect(page.getByText('A fixture series.')).toBeVisible();
  await expect(page.locator('main ol li h2 a')).toHaveText([part1.title, part2.title]); // position order, not date
  await expect(page.locator('main ol li h2 a').first()).toHaveAttribute('href', `/blog/${part1.slug}/`);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${SITE_URL}/blog/series/cdk-from-zero/`);
  // The article's series box links to it.
  await page.goto(`/blog/${part1.slug}/`);
  await expect(seriesBoxes(page).first().getByRole('link', { name: 'CDK from zero', exact: true })).toHaveAttribute('href', '/blog/series/cdk-from-zero/');
});

test('related shows up to 3', async ({ page }) => {
  await page.goto(`/blog/${hello.slug}/`);
  const related = page.locator('[data-related]');
  await expect(related.locator('h3')).toHaveText(['API Gateway basics', 'Event-driven notes', 'Step Functions in practice']);
  // Only same-series or unrelated articles: no section.
  await page.goto(`/blog/${part2.slug}/`);
  await expect(page.locator('[data-related]')).toHaveCount(0);
});

test('copy link copies the canonical URL', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await noShareApi(page);
  await page.goto(`/blog/${hello.slug}/`);
  await hydrated(page);
  const toggle = page.locator('[data-share-toggle]');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('button', { name: 'Copy link' }).click();
  await expect(page.locator('[data-engagement-bar] [role="status"]')).toHaveText('Link copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(canonical);
  // Escape closes the menu and returns focus to the toggle.
  await toggle.click();
  await expect(page.getByRole('button', { name: 'Copy link' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Copy link' })).toHaveCount(0);
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
});

test('share links carry the encoded URL', async ({ page }) => {
  await noShareApi(page);
  await page.goto(`/blog/${hello.slug}/`);
  await hydrated(page);
  await page.locator('[data-share-toggle]').click();
  const u = encodeURIComponent(canonical), t = encodeURIComponent(hello.title);
  const expected: [string, string][] = [
    ['LinkedIn', `https://www.linkedin.com/sharing/share-offsite/?url=${u}`],
    ['X', `https://x.com/intent/post?url=${u}&text=${t}`],
    ['WhatsApp', `https://wa.me/?text=${encodeURIComponent(`${hello.title} ${canonical}`)}`],
    ['Facebook', `https://www.facebook.com/sharer/sharer.php?u=${u}`],
    ['Email', `mailto:?subject=${t}&body=${u}`],
  ];
  for (const [name, href] of expected) {
    const link = page.getByRole('link', { name, exact: true });
    await expect(link).toHaveAttribute('href', href);
    if (name === 'Email') await expect(link).not.toHaveAttribute('target');
    else {
      await expect(link).toHaveAttribute('target', '_blank');
      await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    }
  }
});

test('the native share sheet is used when available; cancelling it does nothing', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { shared: unknown[] };
    w.shared = [];
    Object.defineProperty(Navigator.prototype, 'share', {
      configurable: true,
      value: (d: unknown) => { w.shared.push(d); return Promise.reject(new DOMException('cancelled', 'AbortError')); },
    });
  });
  await page.goto(`/blog/${hello.slug}/`);
  await hydrated(page);
  const toggle = page.locator('[data-share-toggle]');
  // No menu on this path, so the button is a plain button, not a disclosure.
  await expect(toggle).not.toHaveAttribute('aria-expanded');
  await expect(toggle).not.toHaveAttribute('aria-controls');
  await toggle.click();
  expect(await page.evaluate(() => (window as unknown as { shared: unknown[] }).shared)).toEqual([{ title: hello.title, url: canonical }]);
  await expect(page.getByRole('button', { name: 'Copy link' })).toHaveCount(0);
});

test('JSON-LD BlogPosting present', async ({ page }) => {
  await page.goto(`/blog/${hello.slug}/`);
  const all = await page.locator('script[type="application/ld+json"]').allTextContents();
  const ld = all.map((s) => JSON.parse(s)).find((j) => j['@type'] === 'BlogPosting');
  expect(ld).toEqual({
    '@context': 'https://schema.org', '@type': 'BlogPosting', headline: hello.title, description: hello.description,
    datePublished: hello.date, dateModified: hello.updatedAt, author: { '@type': 'Person', name: 'Tiaya Fotseu Josue', url: SITE_URL },
    image: `${SITE_URL}/og.png`, mainEntityOfPage: canonical,
  });
  await page.goto(`/blog/${part2.slug}/`);
  const ld2 = (await page.locator('script[type="application/ld+json"]').allTextContents()).map((s) => JSON.parse(s)).find((j) => j['@type'] === 'BlogPosting');
  expect(ld2.dateModified).toBe(part2.date);
  expect(ld2.image).toBe(`${SITE_URL}${part2.coverImage}`);
});

test('rss.xml parses with the fixture items', async ({ page }) => {
  const r = await page.request.get('/blog/rss.xml');
  expect(r.ok()).toBe(true);
  const xml = await r.text();
  await page.goto('/blog/');
  await expect(page.locator('link[rel="alternate"][type="application/rss+xml"]')).toHaveAttribute('href', '/blog/rss.xml');
  const feed = await page.evaluate((x) => {
    const d = new DOMParser().parseFromString(x, 'application/xml');
    if (d.querySelector('parsererror')) return null;
    const text = (el: Element, sel: string) => el.querySelector(sel)?.textContent;
    return {
      title: text(d.documentElement, 'channel > title'),
      self: d.getElementsByTagNameNS('http://www.w3.org/2005/Atom', 'link')[0]?.getAttribute('href'),
      items: [...d.querySelectorAll('item')].map((i) => ({
        title: text(i, 'title'), link: text(i, 'link'), guid: text(i, 'guid'), permalink: i.querySelector('guid')?.getAttribute('isPermaLink'),
        pubDate: text(i, 'pubDate'), description: text(i, 'description'), categories: [...i.querySelectorAll('category')].map((c) => c.textContent),
      })),
    };
  }, xml);
  expect(feed).not.toBeNull();
  expect(feed!.title).toContain('Blog');
  expect(feed!.self).toBe(`${SITE_URL}/blog/rss.xml`);
  expect(feed!.items.map((i) => i.title)).toEqual(blog.articles.slice(0, 20).map((a) => a.title));
  expect(feed!.items[0]).toEqual({
    title: hello.title, link: canonical, guid: canonical, permalink: 'true', pubDate: 'Sat, 05 Dec 2026 09:00:00 GMT',
    description: hello.description, categories: ['Cloud Computing', 'orphan-topic'], // the orphan slug is listed raw
  });
});

test('sitemap lists articles and not __empty__', async ({ page }) => {
  const xml = await (await page.request.get('/sitemap.xml')).text();
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  const want = ['/', '/how-it-works/', '/privacy/', '/blog/', ...blog.articles.map((a) => `/blog/${a.slug}/`), '/blog/series/cdk-from-zero/',
    ...blog.categories.filter((c) => blog.articles.some((a) => a.categories.includes(c.slug))).map((c) => `/blog/category/${c.slug}/`)].map((p) => `${SITE_URL}${p}`);
  expect(locs.sort()).toEqual(want.sort());
  expect(xml).not.toContain('__empty__');
  expect(xml).toMatch(new RegExp(`<loc>${canonical}</loc>\\s*<lastmod>${hello.updatedAt}</lastmod>`));
  const robots = await (await page.request.get('/robots.txt')).text();
  expect(robots).toContain(`Sitemap: ${SITE_URL}/sitemap.xml`);
});

test('the engagement bar is a side rail at 1024 px and a bottom bar below, with no sideways scroll at 360 px', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/blog/${hello.slug}/`);
  const bar = page.locator('[data-engagement-bar]');
  const article = page.locator('article[data-pagefind-body]');
  await page.mouse.wheel(0, 1500);
  await expect.poll(async () => (await bar.boundingBox())!.x < (await article.boundingBox())!.x).toBe(true);
  expect((await bar.boundingBox())!.y).toBeLessThan(800);

  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto(`/blog/${hello.slug}/`);
  // On load it is hidden so it never covers the header's links; it fades in once the reader scrolls
  // (always shown under reduced motion).
  if (test.info().project.name !== 'reduced-motion') await expect(bar).toBeHidden();
  await revealBar(page);
  await expect(bar).toBeVisible();
  await expect(bar).toBeInViewport();
  const box = (await bar.boundingBox())!;
  expect(box.y + box.height).toBeGreaterThan(780 - 80); // pinned to the bottom while reading
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // At the end of the page it stops above the footer instead of covering it.
  await page.getByRole('contentinfo').scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const end = (await bar.boundingBox())!;
  const footer = (await page.getByRole('contentinfo').boundingBox())!;
  expect(end.y + end.height).toBeLessThanOrEqual(footer.y);
});

test('the open share menu stays inside a 360 px screen with 4-digit counts', async ({ page }) => {
  await page.route(STATS, (r) => r.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: '{"views":9999,"readers":9999,"likes":9999,"comments":9999}' }));
  await noShareApi(page);
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto(`/blog/${hello.slug}/`);
  await hydrated(page);
  await revealBar(page);
  await expect(page.locator('[data-engagement-bar] [data-slot="like"]')).toContainText('9999');
  await page.locator('[data-share-toggle]').click();
  const menu = page.locator('[data-engagement-bar] ul');
  await expect(menu).toBeVisible();
  const box = (await menu.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(360);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test(`no serious/critical axe violations: article with series box and share menu open, and a series page, at ${vp.width}px`, async ({ page }) => {
    test.slow();
    await page.setViewportSize(vp);
    await noShareApi(page);
    await page.goto(`/blog/${part2.slug}/`);
    await hydrated(page);
    await page.waitForTimeout(1500); // let reveals run
    await seriesBoxes(page).first().locator('summary').click();
    await revealBar(page);
    await page.locator('[data-share-toggle]').click();
    await expect(page.getByRole('button', { name: 'Copy link' })).toBeVisible();
    expect(await axe(page)).toEqual([]);
    await page.goto('/blog/series/cdk-from-zero/');
    await page.waitForTimeout(1500);
    expect(await axe(page)).toEqual([]);
  });
}
