import { test, expect } from './fixtures';
import { profile } from '../src/content/site';

test('how-it-works: heading, accessible diagram, services table', async ({ page }) => {
  await page.goto('/how-it-works/');
  await expect(page.locator('h1')).toContainText('How this site is built');
  const svg = page.locator('svg[role="img"]').first();
  await expect(svg).toBeVisible();
  expect((await svg.getAttribute('aria-label'))?.length ?? 0).toBeGreaterThan(20);
  const table = page.locator('table');
  for (const s of ['AWS Amplify Hosting', 'Amazon API Gateway', 'AWS Lambda', 'Amazon DynamoDB', 'Amazon SNS', 'Amazon SQS', 'Amazon CloudWatch Synthetics', 'AWS Budgets'])
    await expect(table.getByText(s, { exact: true })).toBeVisible();
});

test('unknown path shows the 404 page', async ({ page }) => {
  await page.goto('/nope/');
  await expect(page.getByText('missed the beat')).toBeVisible();
  await expect(page.getByRole('link', { name: /home/i })).toHaveAttribute('href', '/');
});

test('footer link "How this site is built" resolves 200', async ({ page, request }) => {
  await page.goto('/');
  const href = await page.getByRole('contentinfo').getByRole('link', { name: 'How this site is built' }).getAttribute('href');
  expect(href).toBe('/how-it-works/');
  expect((await request.get(href!)).status()).toBe(200);
});

test('on a phone the architecture diagram scrolls instead of shrinking its text', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/how-it-works/');
  expect((await page.locator('svg[role="img"]').first().boundingBox())!.width).toBeGreaterThanOrEqual(720);
});

const meta = (page: import('@playwright/test').Page, sel: string) => page.locator(sel).first().getAttribute('content');
const canonical = (page: import('@playwright/test').Page) => page.locator('link[rel="canonical"]');

test('per-page canonical and social tags do not leak from the layout', async ({ page }) => {
  await page.goto('/');
  await expect(canonical(page)).toHaveAttribute('href', /\/$/);
  expect(await meta(page, 'meta[property="og:url"]')).toMatch(/\/$/);
  const homeTwitter = await meta(page, 'meta[name="twitter:title"]');
  expect(homeTwitter).toContain('Cloud & DevOps Engineer');
  expect(await meta(page, 'meta[name="twitter:image"]')).toContain('/og.png');

  await page.goto('/how-it-works/');
  await expect(canonical(page)).toHaveAttribute('href', /\/how-it-works\/$/);
  expect(await meta(page, 'meta[property="og:url"]')).toMatch(/\/how-it-works\/$/);
  const t = await meta(page, 'meta[name="twitter:title"]');
  expect(t).toBeTruthy();
  expect(t).not.toBe(homeTwitter);

  await page.goto('/nope/');
  const links = await canonical(page).evaluateAll((els) => els.map((e) => e.getAttribute('href')));
  for (const h of links) expect(h).not.toMatch(/^https?:\/\/[^/]+\/?$/);
});

test('privacy page lists what is stored', async ({ page, request }) => {
  await page.goto('/');
  const href = await page.getByRole('contentinfo').getByRole('link', { name: 'Privacy' }).getAttribute('href');
  expect(href).toBe('/privacy/');
  await expect(page.getByRole('contentinfo').getByRole('link', { name: 'Blog' })).toHaveAttribute('href', '/blog/');
  expect((await request.get(href!)).status()).toBe(200);

  await page.goto('/privacy/');
  await expect(page.locator('h1')).toContainText('Privacy');
  await expect(canonical(page)).toHaveAttribute('href', /\/privacy\/$/);
  expect(await meta(page, 'meta[name="description"]')).toBeTruthy();
  const main = page.locator('main');
  for (const word of ['Google', 'email', 'comments', 'subscriptions', 'delete', 'blog.visitor', 'SHA-256', '30 minutes', 'us-east-1', 'Last updated'])
    await expect(main).toContainText(word);
  await expect(main.getByRole('link', { name: profile.email }).first()).toHaveAttribute('href', `mailto:${profile.email}`);
  await expect(page.getByRole('navigation', { name: 'Primary' })).toBeVisible();
});

test('/account/ signed out offers Sign in, is noindex and self-canonical; robots.txt names no admin path', async ({ page, request }) => {
  await page.goto('/account/');
  await expect(page.getByRole('main').getByRole('button', { name: 'Sign in' })).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/account\/$/);
  const robots = await (await request.get('/robots.txt')).text();
  expect(robots).toContain('Disallow: /account/');
  expect(robots).not.toMatch(/admin|edit/i);
});
