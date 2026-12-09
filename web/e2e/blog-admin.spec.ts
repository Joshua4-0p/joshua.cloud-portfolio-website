import { test, expect } from './fixtures';
import type { Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Admin site (out-admin/, fake hosts from scripts/build-e2e-admin.mjs). A fake session is seeded in the exact
// localStorage entry oidc-client-ts reads; the admin API is mocked with page.route (fixtures abort everything else).
const API = /admin\.example\.execute-api\.us-east-1\.amazonaws\.com/;
const KEY = 'oidc.user:https://cognito-idp.us-east-1.amazonaws.com/us-east-1_PDZIZtYgE:e2e-admin-client';

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (claims: object) => `${b64({ alg: 'none' })}.${b64(claims)}.sig`;
async function signInAs(page: Page, groups: string[]) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const user = {
    id_token: jwt({ sub: 'u1' }), access_token: jwt({ sub: 'u1', 'cognito:groups': groups, exp }), refresh_token: 'r',
    token_type: 'Bearer', scope: 'openid email profile', expires_at: exp,
    profile: { sub: 'u1', email: 'owner@example.com', name: 'Owner' },
  };
  await page.addInitScript(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify(user)]);
}

const fields = (title: string, extra: object = {}) => ({ title, description: '', body: '', categories: ['aws'], tags: [], savedAt: '2026-12-01T10:00:00Z', ...extra });
const zero = { views: 0, readers: 0, likes: 0, comments: 0 };
const ARTICLES = [
  { id: 'd1', slug: '', status: 'draft', version: 1, draft: fields('Draft one'), updatedAt: '2026-12-01T10:00:00Z', stats: zero, hasUnpublishedChanges: false },
  { id: 'p1', slug: 'live-one', status: 'published', version: 3, draft: fields('Live one'), publishedAt: '2026-11-20T09:00:00Z', updatedAt: '2026-11-20T09:00:00Z', stats: { views: 120, readers: 80, likes: 7, comments: 3 }, hasUnpublishedChanges: false },
  { id: 'p2', slug: 'edited-live', status: 'published', version: 5, draft: fields('Edited live', { seriesId: 's1', seriesPosition: 2 }), publishedAt: '2026-11-25T09:00:00Z', updatedAt: '2026-12-02T09:00:00Z', stats: zero, hasUnpublishedChanges: true },
  { id: 'u1', slug: 'withdrawn', status: 'unlisted', version: 4, draft: fields('Withdrawn'), publishedAt: '2026-10-01T09:00:00Z', updatedAt: '2026-11-01T09:00:00Z', stats: zero, hasUnpublishedChanges: false },
];

async function mockApi(page: Page, build: () => string = () => 'NONE') {
  const auth: (string | null)[] = [];
  await page.route(API, async (route) => {
    const req = route.request();
    auth.push(req.headers()['authorization'] ?? null);
    const p = new URL(req.url()).pathname;
    const body =
      p === '/admin/articles' ? { items: ARTICLES }
      : p === '/admin/series' ? { items: [{ id: 's1', slug: 'serverless', name: 'Serverless' }] }
      : p === '/admin/categories' ? { items: [{ slug: 'aws', name: 'AWS', order: 1 }] }
      : p === '/admin/build' ? { status: build() }
      : null;
    await route.fulfill(body ? { json: body } : { status: 404, json: { error: 'not_found' } });
  });
  return auth;
}

const axeClean = async (page: Page) => {
  const r = await new AxeBuilder({ page }).analyze();
  expect(r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);
};

test('signed out sees Sign in with Google, noindex and the neutral title', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
  await expect(page).toHaveTitle('Studio');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow');
  await axeClean(page);

  // Auth code + PKCE to the Cognito domain, straight to Google, back to the site root.
  await page.route(/auth\.example\.com/, (r) => r.fulfill({ body: 'cognito' }));
  await page.getByRole('button', { name: 'Sign in with Google' }).click();
  await page.waitForURL(/auth\.example\.com/);
  const u = new URL(page.url());
  expect(u.pathname).toBe('/oauth2/authorize');
  expect(Object.fromEntries(['client_id', 'redirect_uri', 'response_type', 'code_challenge_method', 'identity_provider'].map((k) => [k, u.searchParams.get(k)])))
    .toEqual({ client_id: 'e2e-admin-client', redirect_uri: 'http://localhost:4322/', response_type: 'code', code_challenge_method: 'S256', identity_provider: 'Google' });
});

test('sign out forgets the session and ends it at Cognito /logout', async ({ page }) => {
  await signInAs(page, []);
  await page.goto('/');
  await page.route(/auth\.example\.com/, (r) => r.fulfill({ body: 'cognito' }));
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.waitForURL(/auth\.example\.com/);
  const u = new URL(page.url());
  expect(u.pathname).toBe('/logout');
  expect(u.searchParams.get('client_id')).toBe('e2e-admin-client');
  expect(u.searchParams.get('logout_uri')).toBe('http://localhost:4322/');
});

test('non-admin sees Not authorised and no admin data is requested', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (r) => { if (API.test(r.url())) requests.push(r.url()); });
  await signInAs(page, []);
  await page.goto('/');
  await expect(page.getByText('Not authorised')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Articles' })).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(requests).toEqual([]);
});

test('admin sees drafts and published tabs with badges', async ({ page }) => {
  await signInAs(page, ['admin']);
  const auth = await mockApi(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Articles' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'New article' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Upload Markdown' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Sections' })).toContainText('Categories & tags');

  const table = page.getByRole('table');
  await expect(page.getByRole('button', { name: 'Drafts (1)' })).toHaveAttribute('aria-pressed', 'true');
  await expect(table.getByRole('row', { name: /Draft one/ })).toContainText('Draft');
  await expect(table.getByRole('row', { name: /Draft one/ })).toContainText('AWS');
  await axeClean(page);

  await page.getByRole('button', { name: 'Published (2)' }).click();
  await expect(table.getByRole('row', { name: /Live one/ })).toContainText('Published');
  await expect(table.getByRole('row', { name: /Live one/ })).toContainText('120');
  const edited = table.getByRole('row', { name: /Edited live/ });
  await expect(edited).toContainText('Published · unpublished changes');
  await expect(edited).toContainText('Serverless · Part 2');
  await expect(table.getByRole('link', { name: 'Edited live' })).toHaveAttribute('href', '/edit/?id=p2');

  await page.getByRole('button', { name: 'Unpublished (1)' }).click();
  await expect(table.getByRole('row', { name: /Withdrawn/ })).toContainText('Unpublished');
  await expect(table.getByRole('row', { name: /Draft one/ })).toHaveCount(0);

  expect(auth.length).toBeGreaterThan(0);
  for (const a of auth) expect(a).toMatch(/^Bearer /);
});

test('build status shows Building then Live', async ({ page }) => {
  await page.clock.install({ time: new Date() });
  await signInAs(page, ['admin']);
  let polls = 0;
  await mockApi(page, () => (++polls < 2 ? 'RUNNING' : 'SUCCEED'));
  await page.goto('/');
  await expect(page.getByRole('status').filter({ hasText: 'Site:' })).toHaveText('Site: Building…');
  await page.clock.fastForward(10_000);
  await expect(page.getByRole('status').filter({ hasText: 'Site:' })).toHaveText('Site: Live');
  await page.clock.fastForward(30_000);
  expect(polls).toBe(2); // stops polling once the build is done
});

test('sign-in callback exchanges the code and lands on the article list', async ({ page }) => {
  await mockApi(page);
  const exp = Math.floor(Date.now() / 1000) + 3600;
  let tokenForm = '';
  await page.route(/auth\.example\.com/, (r) => {
    if (new URL(r.request().url()).pathname !== '/oauth2/token') return r.fulfill({ body: 'cognito' });
    tokenForm = r.request().postData() ?? '';
    return r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: {
      id_token: jwt({ sub: 'u1', name: 'Owner', email: 'owner@example.com', iss: 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_PDZIZtYgE' }),
      access_token: jwt({ sub: 'u1', 'cognito:groups': ['admin'], exp }), refresh_token: 'r1', expires_in: 3600, token_type: 'Bearer',
    } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in with Google' }).click();
  await page.waitForURL(/auth\.example\.com/);
  const state = new URL(page.url()).searchParams.get('state');
  await page.goto(`/?code=abc&state=${state}`);
  await expect(page.getByRole('heading', { name: 'Articles' })).toBeVisible();
  await expect(page).toHaveURL('http://localhost:4322/'); // code and state are removed from the address bar
  expect(new URLSearchParams(tokenForm).get('code_verifier')).toBeTruthy();
  expect(new URLSearchParams(tokenForm).get('grant_type')).toBe('authorization_code');
});
