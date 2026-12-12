import type { Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { test, expect } from './fixtures';
import { API, ARTICLE, SUB, cognito, google, panel as signInPanel, seedSession } from './account-helpers';

// Likes and the likers list (Task 27), against an in-memory API. ARTICLE is the fixture `fx-standalone`.
const ID = 'fx-standalone';
const ada = { sub: SUB, name: 'Ada Lovelace', headline: 'Cloud Architect' };
const person = (n: number) => ({ sub: `0b5f7c2e-1111-4a2b-9c3d-${String(n).padStart(12, '0')}`, name: `Reader ${n}` });

async function likesApi(page: Page) {
  const db = {
    liked: false, likes: 0, failWrite: false, failList: false, failMore: false, emptyTail: false, others: [] as { sub: string; name: string }[],
    calls: [] as { call: string; auth?: string; search: string }[],
    /** While set, like writes / likers reads wait for it (to look at the page mid-request). */
    holdWrite: null as Promise<void> | null, holdMore: null as Promise<void> | null,
  };
  await page.route(API, async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const call = `${req.method()} ${u.pathname}`;
    db.calls.push({ call, auth: req.headers().authorization, search: u.search });
    const ok = (json: unknown, status = 200) => route.fulfill({ status, json, headers: { 'access-control-allow-origin': '*' } });
    if (call.endsWith('/stats')) return ok({ views: 5, readers: 2, likes: db.likes, comments: 0 });
    if (call.endsWith('/view')) return ok({ views: 5, readers: 2 });
    if (call === 'GET /me') return ok({ ...ada, email: 'ada@example.com', emailPublic: false });
    if (u.pathname === `/blog/articles/${ID}/like`) {
      if (req.method() !== 'GET') {
        if (db.holdWrite) await db.holdWrite;
        if (db.failWrite) return ok({ error: 'internal' }, 500);
        const want = req.method() === 'PUT';
        if (want !== db.liked) { db.liked = want; db.likes += want ? 1 : -1; }
      }
      return ok({ liked: db.liked, likes: db.likes });
    }
    if (call === `GET /blog/articles/${ID}/likes`) {
      const hold = u.searchParams.has('cursor') ? db.holdMore : null;
      if (hold) await hold;
      if (db.failList || (db.failMore && u.searchParams.has('cursor'))) return ok({ error: 'internal' }, 500);
      const all = [...(db.liked ? [ada] : []), ...db.others];
      const from = Number(u.searchParams.get('cursor') ?? 0);
      const items = all.slice(from, from + 50);
      // emptyTail: like DynamoDB, a full last page still returns a cursor whose page is empty
      return ok({ items, ...(from + 50 < all.length || (db.emptyTail && items.length === 50) ? { cursor: String(from + 50) } : {}) });
    }
    return ok({ error: 'not_found' }, 404);
  });
  return db;
}

const bar = (page: Page) => page.locator('[data-engagement-bar]');
const likeButton = (page: Page) => bar(page).getByRole('button', { name: /^Like,/ });
const likedBy = (page: Page) => bar(page).getByRole('button', { name: 'Liked by' });
const panel = (page: Page) => page.getByRole('dialog', { name: 'Liked by' });
// Below 1024 px the engagement bar only shows once the page has scrolled.
const revealBar = (page: Page) => page.evaluate(() => window.scrollBy(0, 200));

test('like, see 1, open likers, open a profile card, unlike', async ({ page }) => {
  await seedSession(page);
  const db = await likesApi(page);
  await page.goto(ARTICLE);
  const like = likeButton(page);
  await expect(like).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => db.calls.some((c) => c.call === `GET /blog/articles/${ID}/like`)).toBe(true); // signed in: was it liked?

  await like.click();
  await expect(like).toHaveAttribute('aria-pressed', 'true');
  await expect(like).toHaveAccessibleName('Like, 1 like');
  // R7-9: the header's counts follow without a second stats GET
  await expect(page.locator('[data-live-counts]')).toContainText('1 like');
  expect(db.calls.filter((c) => /^GET \/blog\/articles\/.*\/stats$/.test(c.call))).toHaveLength(1);
  expect(db.calls.find((c) => c.call === `PUT /blog/articles/${ID}/like`)!.auth).toMatch(/^Bearer /);

  await likedBy(page).click();
  await expect(panel(page)).toBeFocused();
  const name = panel(page).getByRole('button', { name: 'Ada Lovelace' });
  await name.click();
  const card = panel(page).getByRole('group', { name: 'Profile' });
  await expect(card).toContainText('Cloud Architect');
  expect(db.calls.some((c) => c.call.startsWith('GET /users/'))).toBe(false); // the list already carried the profile
  await page.keyboard.press('Escape'); // the first Escape closes the card only
  await expect(card).toBeHidden();
  await expect(panel(page)).toBeVisible();
  await expect(name).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeHidden();
  await expect(likedBy(page)).toBeFocused();

  await like.click();
  await expect(like).toHaveAttribute('aria-pressed', 'false');
  await expect(like).toHaveAccessibleName('Like, 0 likes');
  await expect(page.locator('[data-live-counts]')).toContainText('0 likes');
  expect(db.calls.some((c) => c.call === `DELETE /blog/articles/${ID}/like`)).toBe(true);
});

test('signed-out like opens sign-in', async ({ page }) => {
  const db = await likesApi(page);
  const seen = await cognito(page);
  await page.goto(ARTICLE);
  await expect(likeButton(page)).toHaveAttribute('aria-pressed', 'false');
  await page.waitForLoadState('networkidle');
  expect(db.calls.some((c) => c.call.endsWith('/like'))).toBe(false); // no stored session: no GET …/like
  await likeButton(page).click();
  await google(page).click();
  await expect.poll(() => seen.authorize).toBe(1);
  expect(seen.idp).toEqual(['Google']);
  // back on the article it started from, signed in, and the click did not like anything by itself
  await expect(page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Your account' })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${ARTICLE}$`));
  expect(db.calls.some((c) => c.call === `PUT /blog/articles/${ID}/like`)).toBe(false);
});

test('a refused like rolls back and says so', async ({ page }) => {
  await seedSession(page);
  const db = await likesApi(page);
  db.failWrite = true;
  await page.goto(ARTICLE);
  await expect.poll(() => db.calls.some((c) => c.call === `GET /blog/articles/${ID}/like`)).toBe(true);
  await likeButton(page).click();
  await expect(bar(page).getByRole('status').filter({ hasText: 'Your like was not saved' })).toBeVisible();
  await expect(likeButton(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(likeButton(page)).toHaveAccessibleName('Like, 0 likes');
  await expect(page.locator('[data-live-counts]')).toContainText('0 likes');
});

test('likers list on a phone: above the bottom bar, Load more, empty and error states', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const db = await likesApi(page);
  db.others = Array.from({ length: 52 }, (_, i) => person(i + 1));
  db.likes = 52;
  await page.goto(ARTICLE);
  await revealBar(page);
  await likedBy(page).click();
  const list = panel(page);
  await expect(list.getByRole('listitem')).toHaveCount(50);
  const box = (await list.boundingBox())!, barBox = (await bar(page).boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(barBox.y); // opens above the bar
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await list.getByRole('button', { name: 'Load more' }).focus();
  await page.keyboard.press('Enter');
  await expect(list.getByRole('listitem')).toHaveCount(52);
  await expect(list.getByRole('button', { name: 'Reader 51' })).toBeFocused(); // focus moves to the first new name
  await expect(list.getByRole('button', { name: 'Load more' })).toHaveCount(0);
  expect(db.calls.filter((c) => c.call.endsWith('/likes')).map((c) => c.search)).toEqual(['', '?cursor=50']);

  // a click outside closes it; reopening reads it again
  await page.mouse.click(200, 100);
  await expect(list).toBeHidden();
  db.others = [];
  await likedBy(page).click();
  await expect(list).toContainText('No likes yet.');
  await likedBy(page).click();
  db.failList = true;
  await likedBy(page).click();
  await expect(list).toContainText('The list could not be loaded.');
  db.failList = false;
  db.others = [person(7)];
  await list.getByRole('button', { name: 'Try again' }).click();
  await expect(list.getByRole('button', { name: 'Reader 7' })).toBeVisible();
});

test('the like flips at once (before the server answers) and a second click while busy sends nothing', async ({ page }) => {
  await seedSession(page);
  const db = await likesApi(page);
  let release!: () => void;
  db.holdWrite = new Promise((r) => { release = r; });
  await page.goto(ARTICLE);
  await expect.poll(() => db.calls.some((c) => c.call === `GET /blog/articles/${ID}/like`)).toBe(true);
  await likeButton(page).click();
  await expect(likeButton(page)).toHaveAttribute('aria-pressed', 'true'); // optimistic, the PUT is still held
  await expect(likeButton(page)).toHaveAccessibleName('Like, 1 like');
  await likeButton(page).click(); // busy: ignored
  release();
  await expect.poll(() => db.liked).toBe(true);
  await page.waitForLoadState('networkidle');
  expect(db.calls.filter((c) => c.call.endsWith('/like') && !c.call.startsWith('GET'))).toHaveLength(1);
  await expect(likeButton(page)).toHaveAttribute('aria-pressed', 'true');
});

test('a sign-in that cannot load (offline, or a chunk gone after a deploy) says so', async ({ page }) => {
  await likesApi(page);
  await page.route(/\/_next\/static\/chunks\/.*\.js/, async (route) => {
    const r = await route.fetch();
    const body = await r.text();
    return body.includes('signinRedirect') ? route.abort() : route.fulfill({ response: r, body });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(ARTICLE);
  await likeButton(page).click();
  await google(page).click();
  await expect(signInPanel(page).getByRole('status').filter({ hasText: 'Sign-in could not start' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('signed-out like opens the panel, not a redirect', async ({ page }) => {
  await likesApi(page);
  const seen = await cognito(page);
  await page.goto(ARTICLE);
  await likeButton(page).click();
  await expect(signInPanel(page)).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${ARTICLE}$`));
  expect(seen.authorize).toBe(0);
});

test('the likers panel never drops focus: failed Load more, retry, an empty last page; a stale answer after reopening is ignored', async ({ page }) => {
  const db = await likesApi(page);
  db.others = Array.from({ length: 100 }, (_, i) => person(i + 1));
  db.emptyTail = true;
  db.failMore = true;
  await page.goto(ARTICLE);
  await revealBar(page);
  await likedBy(page).click();
  const list = panel(page);
  await expect(list.getByRole('listitem')).toHaveCount(50);
  await list.getByRole('button', { name: 'Load more' }).focus();
  await page.keyboard.press('Enter');
  await expect(list).toContainText('The list could not be loaded.');
  await expect(list.getByRole('button', { name: 'Try again' })).toBeFocused(); // the same button, relabelled
  db.failMore = false;
  await page.keyboard.press('Enter');
  await expect(list.getByRole('listitem')).toHaveCount(100);
  await expect(list.getByRole('button', { name: 'Reader 51' })).toBeFocused();
  await list.getByRole('button', { name: 'Load more' }).focus();
  await page.keyboard.press('Enter'); // the empty page DynamoDB returns after exactly 100
  await expect(list.getByRole('button', { name: 'Load more' })).toHaveCount(0);
  await expect(list).toBeFocused();
  await expect(list.getByRole('listitem')).toHaveCount(100);

  // a Load more still out when the panel is closed and reopened must not append to the new list
  db.emptyTail = false;
  await page.keyboard.press('Escape');
  await likedBy(page).click();
  await expect(list.getByRole('listitem')).toHaveCount(50);
  let release!: () => void;
  db.holdMore = new Promise((r) => { release = r; });
  await list.getByRole('button', { name: 'Load more' }).click();
  await likedBy(page).click(); // close…
  db.holdMore = null;
  await likedBy(page).click(); // …and reopen
  await expect(list.getByRole('listitem')).toHaveCount(50);
  release();
  await page.waitForLoadState('networkidle');
  await expect(list.getByRole('listitem')).toHaveCount(50);
  await expect(list.getByRole('button', { name: 'Load more' })).toBeVisible();
});

for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test(`no serious/critical axe violations with the likers list and a profile card open, at ${vp.width}px`, async ({ page }) => {
    await page.setViewportSize(vp);
    await seedSession(page);
    const db = await likesApi(page);
    db.liked = true;
    db.likes = 3;
    db.others = [person(1), person(2)];
    await page.goto(ARTICLE);
    await revealBar(page);
    await expect(likeButton(page)).toHaveAttribute('aria-pressed', 'true');
    await likedBy(page).click();
    await panel(page).getByRole('button', { name: 'Ada Lovelace' }).click();
    await expect(panel(page).getByRole('group', { name: 'Profile' })).toBeVisible();
    const r = await new AxeBuilder({ page }).analyze();
    expect(r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  });
}
