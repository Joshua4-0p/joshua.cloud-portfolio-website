import { test, expect, blockApi } from './fixtures';

test('every section is in static HTML (JS disabled)', async ({ browser }) => {
  const ctx = await browser.newContext({ javaScriptEnabled: false }); await blockApi(ctx); const page = await ctx.newPage();
  await page.goto('/');
  for (const id of ['hero','about','superpowers','work','achievements','community','drum','contact'])
    await expect(page.locator(`section#${id} h2, section#${id} h1`).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'The drum has a message for you — tap it' })).toHaveAttribute('href', '#drum');
  await expect(page.locator('#drum details li')).toHaveCount(8);
});
test('hint above the fold at 360x640 and 1280x720', async ({ page }) => {
  for (const s of [{width:360,height:640},{width:1280,height:720}]) {
    await page.setViewportSize(s); await page.goto('/');
    const box = await page.getByRole('link', { name: /The drum has a message/ }).boundingBox();
    expect(box!.y + box!.height).toBeLessThanOrEqual(s.height);
  }
});
test('no horizontal scroll at 360px; nav link reaches its section', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 }); await page.goto('/');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.getByRole('button', { name: /menu/i }).click();
  await page.getByRole('link', { name: /WORK/ }).click();
  await expect(page.locator('section#work')).toBeInViewport();
});

test('nav has BLOG and it reaches /blog/', async ({ page }) => {
  for (const width of [1024, 768]) { // 768 last: the rest of the test runs at tablet width
    await page.setViewportSize({ width, height: 900 }); await page.goto('/');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  const nav = page.getByRole('navigation', { name: 'Primary' });
  await expect(nav.getByRole('link', { name: /BLOG/ })).toHaveAttribute('href', '/blog/');
  for (const l of await nav.getByRole('listitem').all()) expect((await l.boundingBox())!.height).toBeLessThan(30); // one line each
  await nav.getByRole('link', { name: /BLOG/ }).click();
  await expect(page).toHaveURL(/\/blog\/$/);
  await expect(page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: /BLOG/ })).toHaveAttribute('href', '/blog/');
});

test('hero tagline does not overlap the marquee at 1440x900', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 }); await page.goto('/');
  const t = (await page.getByTestId('tagline').boundingBox())!;
  const m = (await page.getByTestId('marquee').boundingBox())!;
  expect(t.y + t.height).toBeLessThanOrEqual(m.y);
});

test('Writing links to internal blog articles', async ({ page }) => {
  await page.goto('/');
  const writing = page.getByRole('region', { name: 'Writing' });
  const links = writing.getByRole('list').getByRole('link');
  // The 3 newest fixture articles (the export is newest first), same tab, dated, labelled Blog.
  await expect(links).toHaveCount(3);
  expect(await links.evaluateAll((as) => as.map((a) => a.getAttribute('href')))).toEqual(['/blog/hello-cloud/', '/blog/cdk-from-zero-part-2/', '/blog/event-driven-notes/']);
  for (const a of await links.all()) expect(await a.getAttribute('target')).toBeNull();
  await expect(writing).not.toContainText('opens in a new tab');
  await expect(links.first()).toContainText('Hello, Cloud');
  await expect(links.first()).toContainText('5 Dec 2026 · Blog');
  const elsewhere = page.getByRole('region', { name: 'Elsewhere' });
  await expect(elsewhere.getByRole('link', { name: 'Blog on this site' })).toHaveAttribute('href', '/blog/');
  await expect(elsewhere).toContainText('Earlier posts: dev.to/joshuaer');
  await links.first().click();
  await expect(page).toHaveURL(/\/blog\/hello-cloud\/$/);
});
