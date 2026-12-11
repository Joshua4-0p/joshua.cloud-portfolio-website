import type { Page, Route } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { test, expect } from './fixtures';
import { jwt } from './admin-helpers';

// Portfolio accounts (Task 26). Fake hosts from scripts/build-e2e.mjs: Cognito at auth.example.com, client
// e2e-site-client, the blog API at blog.example.execute-api…; all mocked here, nothing real is reached.
const API = /blog\.example\.execute-api\.us-east-1\.amazonaws\.com/;
const AUTH = /^https:\/\/auth\.example\.com\//;
const ISSUER = 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_PDZIZtYgE';
const KEY = `oidc.user:${ISSUER}:e2e-site-client`;
const SUB = '0b5f7c2e-1111-4a2b-9c3d-123456789abc';
const ARTICLE = '/blog/hello-cloud/';

const me = (over: Record<string, unknown> = {}) => ({ sub: SUB, name: 'Ada Lovelace', email: 'ada@example.com', emailPublic: false, ...over });

/** The session oidc-client-ts would have stored after a sign-in. */
async function seedSession(page: Page, profile: Record<string, unknown> = { sub: SUB, name: 'Ada Lovelace' }) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const user = {
    id_token: jwt(profile), access_token: jwt({ sub: SUB, username: `Google_${SUB}`, exp }), refresh_token: 'r',
    token_type: 'Bearer', scope: 'openid email profile', expires_at: exp, profile,
  };
  // once per tab, so signing out really signs out
  await page.addInitScript(([k, v]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, v); sessionStorage.setItem('seeded', '1'); } }, [KEY, JSON.stringify(user)]);
}

/** An in-memory /me and /users/{sub}. */
async function api(page: Page, first: Record<string, unknown> = me()) {
  const db = { profile: { ...first } as Record<string, unknown>, calls: [] as { call: string; body?: unknown; auth?: string }[] };
  await page.route(API, async (route) => {
    const req = route.request();
    const call = `${req.method()} ${new URL(req.url()).pathname}`;
    const body = req.postData() ? JSON.parse(req.postData()!) : undefined;
    db.calls.push({ call, body, auth: req.headers().authorization });
    const ok = (json: unknown, status = 200) => route.fulfill({ status, json, headers: { 'access-control-allow-origin': '*' } });
    if (call === 'GET /me') { const r = { ...db.profile }; delete db.profile.created; return ok(r); }
    if (call === 'PUT /me') {
      if (String(body.headline ?? '').length > 120) return ok({ error: 'invalid' }, 400);
      db.profile = { ...db.profile, ...body };
      return ok(db.profile);
    }
    if (call === 'DELETE /me') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
    if (call === `GET /users/${SUB}`) {
      const { sub, name, picture, headline, profession, role, country, email, emailPublic } = db.profile as Record<string, string>;
      return ok(JSON.parse(JSON.stringify({ sub, name, picture, headline, profession, role, country, email: emailPublic ? email : undefined })));
    }
    return ok({ error: 'not_found' }, 404);
  });
  return db;
}

/**
 * Cognito's managed login: /oauth2/authorize answers each sign-in with `next()` (code or error) by redirecting back to
 * the callback; /oauth2/token returns tokens for the code; /logout lands on the home page.
 */
async function cognito(page: Page, next: () => Record<string, string> = () => ({ code: 'c1' })) {
  const seen = { authorize: 0, logout: 0 };
  await page.route(AUTH, async (route: Route) => {
    const u = new URL(route.request().url());
    const cors = { 'access-control-allow-origin': '*' };
    if (u.pathname === '/oauth2/authorize') {
      seen.authorize++;
      const back = new URLSearchParams({ ...next(), state: u.searchParams.get('state')! });
      return route.fulfill({ status: 302, headers: { location: `${u.searchParams.get('redirect_uri')}?${back}` } });
    }
    if (u.pathname === '/oauth2/token') {
      const exp = Math.floor(Date.now() / 1000) + 3600;
      return route.fulfill({ headers: cors, json: {
        id_token: jwt({ sub: SUB, name: 'Ada Lovelace', email: 'ada@example.com', iss: ISSUER, aud: 'e2e-site-client', exp }),
        access_token: jwt({ sub: SUB, username: `Google_${SUB}`, exp }), refresh_token: 'r', token_type: 'Bearer', expires_in: 3600,
      } });
    }
    if (u.pathname === '/oauth2/revoke') return route.fulfill({ status: 200, headers: cors, body: '' });
    if (u.pathname === '/logout') { seen.logout++; return route.fulfill({ status: 302, headers: { location: u.searchParams.get('logout_uri')! } }); }
    return route.fulfill({ status: 404 });
  });
  return seen;
}

const navSignIn = (page: Page) => page.getByRole('navigation', { name: 'Primary' }).getByRole('button', { name: 'SIGN IN' });

test('first sign-in lands on /account/ with the Google name pre-filled and optional fields editable', async ({ page }) => {
  const db = await api(page, me({ created: true }));
  await cognito(page);
  await page.goto(ARTICLE);
  await navSignIn(page).click();
  await expect(page).toHaveURL(/\/account\/$/); // not back to the article: the profile was just created
  await expect(page.getByText(/Welcome! Your name and picture come from your sign-in/)).toBeVisible();
  await expect(page.getByLabel('Name')).toHaveValue('Ada Lovelace');
  await expect(page.getByLabel('Show my email on my profile')).not.toBeChecked();
  await page.getByLabel('Headline').fill('Cloud Architect | DevOps Engineer');
  await page.getByLabel('Current position').fill('Lead');
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Profile saved.' })).toBeVisible();
  const put = db.calls.find((c) => c.call === 'PUT /me')!;
  expect(put.auth).toMatch(/^Bearer /);
  expect(put.body).toMatchObject({ name: 'Ada Lovelace', headline: 'Cloud Architect | DevOps Engineer', role: 'Lead', emailPublic: false });
  expect(put.body).not.toHaveProperty('sub');
  expect(db.calls.filter((c) => c.call === 'GET /me')).toHaveLength(1); // one GET /me for the callback and the form
  // the nav now shows the avatar
  await expect(page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Your account' })).toBeVisible();
});

test('a returning sign-in goes back to the page it started from', async ({ page }) => {
  await api(page);
  await cognito(page);
  await page.goto(ARTICLE);
  await navSignIn(page).click();
  await expect(page).toHaveURL(new RegExp(`${ARTICLE}$`));
  await expect(page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Your account' })).toBeVisible();
});

test('R7-3: "Already found an entry for username" signs in again once, automatically; twice in a row shows the error', async ({ page }) => {
  await api(page);
  const linked = { error: 'invalid_request', error_description: 'Already found an entry for username Google_1' };
  let n = 0, alwaysFail = false;
  const seen = await cognito(page, () => (alwaysFail || ++n === 1 ? linked : { code: 'c1' }));
  await page.goto('/account/');
  await page.getByRole('main').getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByLabel('Name')).toHaveValue('Ada Lovelace');
  expect(seen.authorize).toBe(2);

  alwaysFail = true;
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto('/account/');
  await page.getByRole('main').getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Sign-in did not complete' })).toBeVisible();
  expect(seen.authorize).toBe(4); // the click and one automatic retry, no loop
});

test('profile card opens from a name and closes with Esc', async ({ page }) => {
  await seedSession(page);
  await api(page, me({ headline: 'Cloud Architect', profession: 'Engineer', role: 'Lead', country: 'Cameroon', city: 'Buea' }));
  await page.goto('/account/');
  const name = page.getByRole('button', { name: 'Ada Lovelace' });
  await expect(name).toHaveAttribute('aria-expanded', 'false');
  await name.click();
  const card = page.locator(`#${await name.getAttribute('aria-controls')}`.replace(/:/g, '\\:'));
  await expect(name).toHaveAttribute('aria-expanded', 'true');
  await expect(card).toContainText('Cloud Architect');
  await expect(card).toContainText('Engineer · Lead');
  await expect(card).toContainText('Cameroon');
  await expect(card).not.toContainText('Buea'); // city is not on the card
  await expect(card).not.toContainText('ada@example.com'); // email private by default
  await page.keyboard.press('Escape');
  await expect(card).toBeHidden();
  await expect(name).toBeFocused();
  await name.click();
  await expect(card).toBeVisible();
  await page.mouse.click(5, 300); // outside
  await expect(card).toBeHidden();

  // opting in shows the email
  await page.getByLabel('Show my email on my profile').check();
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Profile saved.' })).toBeVisible();
  await page.getByRole('button', { name: 'Ada Lovelace' }).click();
  await expect(page.getByRole('link', { name: 'ada@example.com' })).toBeVisible();
});

test('a refused save is announced', async ({ page }) => {
  await seedSession(page);
  await api(page);
  await page.goto('/account/');
  await page.getByLabel('Headline').evaluate((el: HTMLInputElement) => { el.removeAttribute('maxlength'); });
  await page.getByLabel('Headline').fill('x'.repeat(121));
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'at most 120 characters' })).toBeVisible();
});

test('delete my account asks in the page, then deletes and signs out', async ({ page }) => {
  await seedSession(page);
  const db = await api(page);
  const seen = await cognito(page);
  page.on('dialog', () => { throw new Error('no browser dialogs'); });
  await page.goto('/account/');
  await page.getByRole('button', { name: 'Delete my account' }).click();
  const confirm = page.getByRole('group', { name: 'Confirm account deletion' });
  await expect(confirm).toContainText('cannot be undone');
  await expect(page.getByText(/shown as “Deleted user”/)).toBeVisible();
  await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  expect(db.calls.some((c) => c.call === 'DELETE /me')).toBe(false);
  await page.getByRole('button', { name: 'Delete my account' }).click();
  await page.getByRole('button', { name: 'Yes, delete my account' }).click();
  await expect(page).toHaveURL(/:4321\/$/);
  expect(db.calls.some((c) => c.call === 'DELETE /me')).toBe(true);
  expect(seen.logout).toBe(1);
  expect(await page.evaluate((k) => localStorage.getItem(k), KEY)).toBeNull();
});

test('nav: Sign in when signed out, the avatar when signed in, in the same slot', async ({ page, browser }) => {
  await page.goto('/blog/');
  const signIn = navSignIn(page);
  await expect(signIn).toBeVisible();
  const out = (await signIn.locator('xpath=ancestor::li').boundingBox())!;

  const ctx = await browser.newContext();
  const { blockApi } = await import('./fixtures');
  await blockApi(ctx);
  const p2 = await ctx.newPage();
  await seedSession(p2, { sub: SUB, name: 'Ada Lovelace' });
  await p2.goto('/blog/');
  const avatar = p2.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Your account' });
  await expect(avatar).toHaveAttribute('href', '/account/');
  await expect(avatar).toContainText('AL'); // initials without a picture
  const inn = (await avatar.locator('xpath=ancestor::li').boundingBox())!;
  expect(inn.width).toBeCloseTo(out.width, 0);
  expect(inn.x).toBeCloseTo(out.x, 0);
  await ctx.close();
});

test('R7-5: the sign-in library is not in the JS of /, /blog/ or an article', async ({ page }) => {
  const scripts: Promise<string>[] = [];
  page.on('response', (r) => { if (r.request().resourceType() === 'script') scripts.push(r.text().catch(() => '')); });
  for (const path of ['/', '/blog/', ARTICLE]) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
  }
  await seedSession(page); // signed in, the nav reads the stored session without the library
  await page.goto('/');
  await expect(page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Your account' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  const bodies = (await Promise.all(scripts)).filter(Boolean); // only bodies that actually loaded count
  expect(bodies.length).toBeGreaterThan(3);
  expect(bodies.some((b) => b.includes('useSyncExternalStore') || b.length > 50_000)).toBe(true); // the React runtime was read
  expect(bodies.filter((b) => b.includes('signinRedirect'))).toHaveLength(0);
});

test('no serious/critical axe violations on /account/ signed in', async ({ page }) => {
  await seedSession(page);
  await api(page, me({ created: true }));
  await page.goto('/account/');
  await expect(page.getByLabel('Name')).toHaveValue('Ada Lovelace');
  await page.getByRole('button', { name: 'Ada Lovelace' }).click();
  await page.getByRole('button', { name: 'Delete my account' }).click();
  const r = await new AxeBuilder({ page }).analyze();
  expect(r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
});
