import type { Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { test, expect } from './fixtures';
import { API, ARTICLE, KEY, SUB, cognito, google, panel, seedSession } from './account-helpers';

const me = (over: Record<string, unknown> = {}) => ({ sub: SUB, name: 'Ada Lovelace', email: 'ada@example.com', emailPublic: false, ...over });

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
    if (call.startsWith('GET ') && call.endsWith('/comments')) return ok({ items: [] });
    if (call === 'DELETE /me') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
    if (call === `GET /users/${SUB}`) {
      const { sub, name, picture, headline, profession, role, country, email, emailPublic } = db.profile as Record<string, string>;
      return ok(JSON.parse(JSON.stringify({ sub, name, picture, headline, profession, role, country, email: emailPublic ? email : undefined })));
    }
    return ok({ error: 'not_found' }, 404);
  });
  return db;
}

const navSignIn = (page: Page) => page.getByRole('navigation', { name: 'Primary' }).getByRole('button', { name: 'SIGN IN' });

test('first sign-in from an article: welcome step, Save and continue returns to the article', async ({ page }) => {
  const db = await api(page, me({ created: true }));
  const seen = await cognito(page);
  await page.goto(ARTICLE);
  await navSignIn(page).click();
  await google(page).click();
  await expect(page).toHaveURL(/\/account\/$/); // not back yet: the profile was just created
  await expect(page.getByRole('heading', { name: 'WELCOME, ADA' })).toBeVisible();
  await expect(page.getByText('Ada Lovelace · from your Google account')).toBeVisible();
  await expect(page.getByText('Tell readers a little about you (all optional):')).toBeVisible();
  await expect(page.getByLabel('Name')).toHaveValue('Ada Lovelace');
  await expect(page.getByLabel('Show my email on my profile')).not.toBeChecked();
  await page.getByLabel('Headline').fill('Cloud Architect | DevOps Engineer');
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect(page).toHaveURL(new RegExp(`${ARTICLE}$`));
  const put = db.calls.find((c) => c.call === 'PUT /me')!;
  expect(put.auth).toMatch(/^Bearer /);
  expect(put.body).toMatchObject({ name: 'Ada Lovelace', headline: 'Cloud Architect | DevOps Engineer', emailPublic: false });
  expect(put.body).not.toHaveProperty('sub');
  expect(db.calls.filter((c) => c.call === 'GET /me')).toHaveLength(1); // one GET /me for the callback and the form
  expect(seen.idp).toEqual(['Google']);
  await expect(page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Your account' })).toBeVisible();
});

test('first sign-in: Skip for now returns to #comments without saving', async ({ page }) => {
  const db = await api(page, me({ created: true }));
  await cognito(page);
  await page.goto(ARTICLE);
  await page.locator('#comments').scrollIntoViewIfNeeded();
  await page.getByRole('button', { name: 'Sign in to comment' }).click();
  await google(page).click();
  await page.getByRole('button', { name: 'Skip for now →' }).click();
  await expect(page).toHaveURL(new RegExp(`${ARTICLE}#comments$`));
  expect(db.calls.some((c) => c.call === 'PUT /me')).toBe(false);
});

test('first sign-in started on /account/: Skip shows the account view, no reload', async ({ page }) => {
  const db = await api(page, me({ created: true }));
  await cognito(page);
  await page.goto('/account/');
  await page.getByRole('main').getByRole('button', { name: 'Sign in' }).click();
  await google(page).click();
  await expect(page.getByRole('heading', { name: 'WELCOME, ADA' })).toBeVisible();
  const r = await new AxeBuilder({ page }).analyze();
  expect(r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  await page.getByRole('button', { name: 'Skip for now →' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'You can edit your profile any time.' })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Delete my account' })).toBeVisible();
  await expect(page).toHaveURL(/\/account\/$/);
  await expect(page.getByRole('heading', { name: 'WELCOME, ADA' })).toHaveCount(0);
  expect(db.calls.filter((c) => c.call === 'GET /me')).toHaveLength(1);
});

test('first sign-in started on /account/: Skip is disabled while saving; after Save the confirmation is focused', async ({ page }) => {
  const db = await api(page, me({ created: true }));
  await cognito(page);
  await page.route(API, async (route) => { if (route.request().method() === 'PUT') await new Promise((r) => setTimeout(r, 600)); await route.fallback(); });
  await page.goto('/account/');
  await page.getByRole('main').getByRole('button', { name: 'Sign in' }).click();
  await google(page).click();
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect(page.getByRole('button', { name: 'Skip for now →' })).toBeDisabled();
  const note = page.getByRole('status').filter({ hasText: 'Profile saved.' });
  await expect(note).toBeFocused();
  expect(db.calls.filter((c) => c.call === 'PUT /me')).toHaveLength(1);
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
});

test('a returning sign-in goes back to the page it started from', async ({ page }) => {
  await api(page);
  const seen = await cognito(page);
  await page.goto(ARTICLE);
  await navSignIn(page).click();
  await google(page).click();
  await expect(page).toHaveURL(new RegExp(`${ARTICLE}$`));
  await expect(page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Your account' })).toBeVisible();
  expect(seen.idp).toEqual(['Google']);
});

test('the panel opens from the nav with the copy, Esc closes it and focus returns to SIGN IN', async ({ page }) => {
  await page.goto(ARTICLE);
  const url = page.url();
  await navSignIn(page).click();
  const p = panel(page);
  await expect(p.getByText('JOIN THE CONVERSATION')).toBeVisible();
  await expect(p.getByRole('heading', { name: 'SIGN IN' })).toBeVisible();
  await expect(p.getByText('Like articles, comment and reply.')).toBeVisible();
  await expect(p.getByText('No password: use your Google account.')).toBeVisible();
  await expect(google(page)).toBeVisible();
  await expect(p.getByText('We keep your name, photo and the profile details you add.')).toBeVisible();
  await expect(p.getByRole('link', { name: 'Privacy →' })).toHaveAttribute('href', '/privacy/');
  expect(page.url()).toBe(url);
  await page.keyboard.press('Escape');
  await expect(p).toBeHidden();
  await expect(navSignIn(page)).toBeFocused();
  // the backdrop and ✕ close it too
  await navSignIn(page).click();
  await page.mouse.click(100, 400);
  await expect(p).toBeHidden();
  await navSignIn(page).click();
  await p.getByRole('button', { name: 'Close' }).click();
  await expect(p).toBeHidden();
});

test('Continue with Google goes to authorize with identity_provider=Google once, even on a double click', async ({ page }) => {
  await api(page);
  const seen = await cognito(page);
  await page.goto(ARTICLE);
  await navSignIn(page).click();
  await google(page).dblclick();
  await expect(page).toHaveURL(new RegExp(`${ARTICLE}$`));
  await expect(page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Your account' })).toBeVisible();
  expect(seen.authorize).toBe(1);
  expect(seen.idp).toEqual(['Google']);
});

test('Esc while the sign-in chunk loads: no redirect after dismissal, and the reopened button is enabled', async ({ page }) => {
  const seen = await cognito(page);
  await page.goto('/blog/');
  await page.waitForLoadState('networkidle');
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  await page.route(/\/_next\/static\/.*\.js/, async (r) => { await gate; await r.continue(); }); // the chunk is slow
  await navSignIn(page).click();
  await google(page).click();
  await expect(google(page)).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeHidden();
  release();
  await page.waitForLoadState('networkidle');
  expect(seen.authorize).toBe(0);
  await navSignIn(page).click();
  await expect(google(page)).toBeEnabled();
});

test.describe('in-app browser', () => {
  test.use({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 [LinkedInApp]/9.30.1' });
  test('LinkedIn-style UA: the panel says Google sign-in will not work here, and keeps the button', async ({ page }) => {
    await page.goto(ARTICLE);
    await navSignIn(page).click();
    await expect(panel(page).getByText("Google sign-in doesn't work inside this app's browser. Open this page in Safari or Chrome (use the app's ⋯ menu → Open in browser), then sign in.")).toBeVisible();
    await expect(google(page)).toBeEnabled();
  });
});

test('a normal browser does not get the in-app notice', async ({ page }) => {
  await page.goto(ARTICLE);
  await navSignIn(page).click();
  await expect(google(page)).toBeVisible();
  await expect(panel(page).getByText(/doesn't work inside this app's browser/)).toHaveCount(0);
});

test('phone menu: SIGN IN closes the menu and opens the panel; closing it focuses Open menu', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(ARTICLE);
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.getByRole('dialog', { name: 'Menu' }).getByRole('button', { name: 'SIGN IN' }).click();
  await expect(page.getByRole('dialog', { name: 'Menu' })).toHaveCount(0);
  await expect(panel(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Open menu' })).toBeFocused();
});

test('the panel has no serious/critical axe violations at 1440 and 390 px', async ({ page }) => {
  for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(vp);
    await page.goto(ARTICLE);
    if (vp.width < 1024) await page.getByRole('button', { name: 'Open menu' }).click();
    await page.getByRole('button', { name: 'SIGN IN' }).click();
    await expect(google(page)).toBeVisible();
    const r = await new AxeBuilder({ page }).analyze();
    expect(r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${vp.width}px ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  }
});

test('R7-3: "Already found an entry for username" signs in again once, automatically; twice in a row shows the error', async ({ page }) => {
  await api(page);
  const linked = { error: 'invalid_request', error_description: 'Already found an entry for username Google_1' };
  let n = 0, alwaysFail = false;
  const seen = await cognito(page, () => (alwaysFail || ++n === 1 ? linked : { code: 'c1' }));
  await page.goto('/account/');
  await page.getByRole('main').getByRole('button', { name: 'Sign in' }).click();
  await google(page).click();
  await expect(page.getByLabel('Name')).toHaveValue('Ada Lovelace');
  expect(seen.authorize).toBe(2);

  alwaysFail = true;
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto('/account/');
  await page.getByRole('main').getByRole('button', { name: 'Sign in' }).click();
  await google(page).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Sign-in did not complete' })).toBeVisible();
  expect(seen.authorize).toBe(4); // the click and one automatic retry, no loop
  expect(seen.idp).toEqual(['Google', 'Google', 'Google', 'Google']);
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
  await expect(page.getByText(/Your comments are not deleted: their text stays/)).toBeVisible();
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

test('Sign in: a sign-in chunk that cannot load shows a message instead of failing silently', async ({ page }) => {
  const rejections: string[] = [];
  page.on('pageerror', (e) => rejections.push(e.message));
  await page.goto('/blog/');
  await page.waitForLoadState('networkidle');
  await page.route(/\/_next\/static\/.*\.js/, (r) => r.abort()); // as offline, or the chunk gone after a deploy
  await navSignIn(page).click();
  await google(page).click();
  await expect(panel(page).getByRole('status').filter({ hasText: 'Sign-in could not start' })).toBeVisible();
  await expect(google(page)).toBeEnabled(); // busy cleared: it can be tried again
  expect(rejections).toEqual([]);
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
  await api(page);
  await page.goto('/account/');
  await expect(page.getByLabel('Name')).toHaveValue('Ada Lovelace');
  await page.getByRole('button', { name: 'Ada Lovelace' }).click();
  await page.getByRole('button', { name: 'Delete my account' }).click();
  const r = await new AxeBuilder({ page }).analyze();
  expect(r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
});
