import type { Page, Locator } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { test, expect } from './fixtures';
import { API, ARTICLE, SUB, cognito, google, panel, seedSession } from './account-helpers';

// Threaded comments (Task 28), against an in-memory API that keeps the server's rules (level-3 flattening, owner/admin
// delete, "[deleted]" when a comment has replies). ARTICLE is the fixture `fx-standalone`.
const ID = 'fx-standalone';
const BO = '0b5f7c2e-1111-4a2b-9c3d-0000000000b0';
const people: Record<string, { sub: string; name: string; headline?: string }> = {
  [SUB]: { sub: SUB, name: 'Ada Lovelace', headline: 'Cloud Architect' },
  [BO]: { sub: BO, name: 'Bo Diallo' },
};
type Stored = { id: string; parentId?: string; rootId: string; depth: number; body: string; authorSub: string; createdAt: string; updatedAt?: string; deleted?: boolean };

async function commentsApi(page: Page) {
  let clock = Date.parse('2026-12-01T10:00:00Z');
  let seq = 0;
  const db = {
    items: [] as Stored[], failList: false, failPage: false, failPost: 0, postError: { status: 429, error: 'rate_limited' },
    calls: [] as { call: string; auth?: string; search: string; body?: { body?: string; parentId?: string } }[],
    /** Stores a comment as the API would; returns it. */
    add(body: string, authorSub = SUB, parent?: Stored): Stored {
      const id = `c${String(++seq).padStart(3, '0')}`;
      clock += 60_000;
      const p = parent && parent.depth >= 3 ? db.items.find((x) => x.id === parent.parentId)! : parent;
      const c: Stored = { id, rootId: p ? p.rootId : id, depth: p ? p.depth + 1 : 1, ...(p ? { parentId: p.id } : {}), body, authorSub, createdAt: new Date(clock).toISOString() };
      db.items.push(c);
      return c;
    },
  };
  const dto = (c: Stored) => ({
    id: c.id, articleId: ID, rootId: c.rootId, depth: c.depth, ...(c.parentId ? { parentId: c.parentId } : {}), createdAt: c.createdAt,
    body: c.deleted ? '' : c.body, author: c.deleted ? null : people[c.authorSub] ?? null,
    ...(c.updatedAt && !c.deleted ? { updatedAt: c.updatedAt } : {}), ...(c.deleted ? { deleted: true } : {}),
  });
  const caller = (auth?: string) => (auth ? JSON.parse(Buffer.from(auth.split('.')[1], 'base64url').toString()) : {});
  await page.route(API, async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const call = `${req.method()} ${u.pathname}`;
    const auth = req.headers().authorization;
    const body = req.postData() ? JSON.parse(req.postData()!) : undefined;
    db.calls.push({ call, auth, search: u.search, body });
    const ok = (json: unknown, status = 200) => route.fulfill({ status, json, headers: { 'access-control-allow-origin': '*' } });
    if (call.endsWith('/stats')) return ok({ views: 5, readers: 2, likes: 0, comments: db.items.filter((c) => !c.deleted).length });
    if (call.endsWith('/view')) return ok({ views: 5, readers: 2 });
    if (call === `GET /blog/articles/${ID}/like`) return ok({ liked: false, likes: 0 });
    if (call === `GET /blog/articles/${ID}/comments`) {
      if (db.failList || (db.failPage && u.searchParams.has('cursor'))) return ok({ error: 'internal' }, 500);
      const roots = db.items.filter((c) => c.depth === 1).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const from = Number(u.searchParams.get('cursor') ?? 0);
      const page = roots.slice(from, from + 10).map((r) => r.id);
      const items = db.items.filter((c) => page.includes(c.rootId)).map(dto);
      return ok({ items, ...(from + 10 < roots.length ? { cursor: String(from + 10) } : {}) });
    }
    if (call === `POST /blog/articles/${ID}/comments`) {
      if (db.failPost) { db.failPost--; return ok({ error: db.postError.error }, db.postError.status); }
      const parent = body.parentId ? db.items.find((c) => c.id === body.parentId) : undefined;
      if (body.parentId && !parent) return ok({ error: 'invalid' }, 400);
      return ok(dto(db.add(body.body, caller(auth).sub, parent)), 201);
    }
    const m = /^\/comments\/[^/]+\/([^/]+)$/.exec(u.pathname);
    if (m) {
      const c = db.items.find((x) => x.id === m[1] && !x.deleted);
      if (!c) return ok({ error: 'not_found' }, 404);
      const who = caller(auth);
      const admin = (who['cognito:groups'] ?? []).includes('admin');
      if (req.method() === 'PATCH') {
        if (c.authorSub !== who.sub) return ok({ error: 'forbidden' }, 403);
        Object.assign(c, { body: body.body, updatedAt: new Date(clock += 60_000).toISOString() });
        return ok(dto(c));
      }
      if (c.authorSub !== who.sub && !admin) return ok({ error: 'forbidden' }, 403);
      const keep = db.items.some((x) => x.parentId === c.id);
      if (keep) Object.assign(c, { deleted: true, body: '' });
      else db.items.splice(db.items.indexOf(c), 1);
      return ok({ deleted: keep });
    }
    return ok({ error: 'not_found' }, 404);
  });
  return db;
}

const section = (page: Page) => page.locator('#comments');
const comment = (page: Page, text: string | RegExp) => section(page).getByRole('article').filter({ hasText: text });
/** How deep a comment sits: the number of lists around it (1 = a thread's first comment). */
const level = (c: Locator) => c.evaluate((el) => {
  let n = 0;
  for (let e: Element | null = el; e && e.id !== 'comments'; e = e.parentElement) if (e.tagName === 'OL') n++;
  return n;
});
const open = async (page: Page, path = ARTICLE) => {
  await page.goto(path);
  await section(page).scrollIntoViewIfNeeded();
};
const box = (page: Page, label: string | RegExp) => section(page).getByRole('textbox', { name: label });

test('comment, reply, reply to reply; a 4th-level reply shows @Name at level 3', async ({ page }) => {
  await seedSession(page);
  const db = await commentsApi(page);
  await open(page);
  await expect(section(page)).toContainText('No comments yet — start the conversation.');
  await expect(section(page).getByRole('heading', { level: 2 })).toHaveText('0 comments');

  await box(page, 'Add a comment').fill('First thoughts, **bold** ones');
  await expect(section(page)).toContainText('29 / 2000');
  await section(page).getByRole('button', { name: 'Post comment' }).click();
  const first = comment(page, 'First thoughts');
  await expect(first.locator('strong')).toHaveText('bold'); // rendered Markdown
  await expect(first).toBeFocused();
  await expect(box(page, 'Add a comment')).toHaveValue('');
  await expect(page.getByRole('status').filter({ hasText: 'Comment posted' })).toBeVisible();
  // R7-9: every count on the page follows, without a second stats GET
  await expect(section(page).getByRole('heading', { level: 2 })).toHaveText('1 comment');
  await expect(page.locator('[data-live-counts]')).toContainText('1 comment');
  await expect(page.locator('[data-engagement-bar] [data-slot="comment"]')).toContainText('1 comment');
  expect(db.calls.filter((c) => /^GET \/blog\/articles\/.*\/stats$/.test(c.call))).toHaveLength(1);
  expect(db.calls.find((c) => c.call === `POST /blog/articles/${ID}/comments`)!.auth).toMatch(/^Bearer /);

  await first.getByRole('button', { name: 'Reply to Ada Lovelace' }).click();
  await expect(box(page, 'Reply to Ada Lovelace')).toBeFocused();
  await page.keyboard.type('Second level reply');
  await section(page).getByRole('button', { name: 'Post reply' }).click();
  const second = comment(page, 'Second level reply');
  await expect(second).toBeVisible();
  expect(await level(second)).toBe(2);

  await second.getByRole('button', { name: /^Reply/ }).click();
  await box(page, /^Reply to/).fill('Third level reply');
  await page.keyboard.press('Tab'); // keyboard path: Cancel, then Post reply
  await page.keyboard.press('Tab');
  await expect(section(page).getByRole('button', { name: 'Post reply' })).toBeFocused();
  await page.keyboard.press('Enter');
  const third = comment(page, 'Third level reply');
  await expect(third).toBeVisible();
  expect(await level(third)).toBe(3);

  await third.getByRole('button', { name: /^Reply/ }).click();
  await expect(box(page, /^Reply to/)).toHaveValue('@Ada Lovelace ');
  await page.keyboard.type('Fourth, flattened');
  await page.keyboard.press('Enter'); // a newline in the box, not a submit
  await section(page).getByRole('button', { name: 'Post reply' }).click();
  const fourth = comment(page, 'Fourth, flattened');
  await expect(fourth).toContainText('@Ada Lovelace Fourth, flattened');
  expect(await level(fourth)).toBe(3); // a sibling of the level-3 comment, never deeper
  const posts = db.calls.filter((c) => c.call === `POST /blog/articles/${ID}/comments`);
  expect(posts.at(-1)!.body!.parentId).toBe(db.items[1].id); // the same parent as "Third"
  await expect(section(page).getByRole('heading', { level: 2 })).toHaveText('4 comments');
  // relative time, exact date on hover, machine-readable
  const time = first.locator('time');
  await expect(time).toHaveAttribute('datetime', db.items[0].createdAt);
  await expect(time).toHaveAttribute('title', /\d{4}/);
});

test('edit own shows edited', async ({ page }) => {
  await seedSession(page);
  const db = await commentsApi(page);
  db.add('Mine to fix');
  db.add('Bo says hi', BO);
  await open(page);
  const bo = comment(page, 'Bo says hi');
  await expect(bo).toBeVisible();
  await expect(bo.getByRole('button', { name: 'Edit' })).toHaveCount(0);
  await expect(bo.getByRole('button', { name: 'Delete' })).toHaveCount(0);
  const mine = comment(page, 'Mine to fix');
  await expect(mine.getByRole('button', { name: 'Delete your comment' })).toBeVisible(); // actions name their comment
  await mine.getByRole('button', { name: 'Edit your comment' }).click();
  const edit = box(page, 'Edit your comment');
  await expect(edit).toBeFocused();
  await expect(edit).toHaveValue('Mine to fix');
  await page.keyboard.press('Escape'); // cancels, focus back on the comment
  await expect(edit).toBeHidden();
  await expect(mine).toBeFocused();
  await mine.getByRole('button', { name: 'Edit' }).click();
  await edit.fill('Mine, fixed');
  await section(page).getByRole('button', { name: 'Save' }).click();
  const fixed = comment(page, 'Mine, fixed');
  await expect(fixed).toContainText('edited');
  await expect(fixed.getByText('edited')).toHaveAttribute('title', /^Edited /);
  const patch = db.calls.find((c) => c.call.startsWith('PATCH'))!;
  expect(patch.call).toBe(`PATCH /comments/${ID}/${db.items[0].id}`);
  expect(patch.body).toEqual({ body: 'Mine, fixed' });
});

test('delete own with replies shows [deleted]', async ({ page }) => {
  page.on('dialog', (d) => { throw new Error(`unexpected browser dialog: ${d.message()}`); });
  await seedSession(page);
  const db = await commentsApi(page);
  const root = db.add('Root to delete');
  db.add('Bo replies', BO, root);
  db.add('A lonely one');
  await open(page);
  await expect(section(page).getByRole('heading', { level: 2 })).toHaveText('3 comments');
  const target = comment(page, 'Root to delete');
  await target.getByRole('button', { name: 'Delete' }).click();
  const confirm = section(page).getByRole('group', { name: 'Confirm delete' });
  await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Enter'); // Enter by habit cancels
  await expect(confirm).toBeHidden();
  expect(db.calls.some((c) => c.call.startsWith('DELETE'))).toBe(false);
  await target.getByRole('button', { name: 'Delete' }).click();
  await confirm.getByRole('button', { name: 'Delete' }).click();
  const placeholder = section(page).getByRole('article', { name: 'Deleted comment' });
  await expect(placeholder).toHaveText('[deleted]');
  await expect(comment(page, 'Bo replies')).toBeVisible(); // the thread stays readable
  await expect(page.getByRole('status').filter({ hasText: 'Comment deleted' })).toBeVisible();
  await expect(section(page).getByRole('heading', { level: 2 })).toHaveText('2 comments');
  // without replies it is simply gone
  await comment(page, 'A lonely one').getByRole('button', { name: 'Delete' }).click();
  await confirm.getByRole('button', { name: 'Delete' }).click();
  await expect(comment(page, 'A lonely one')).toHaveCount(0);
  await expect(section(page).getByRole('heading', { level: 2 })).toHaveText('1 comment');
});

test('delete follows the server: a reply the page has not loaded keeps a [deleted] placeholder', async ({ page }) => {
  await seedSession(page);
  const db = await commentsApi(page);
  const root = db.add('Looks alone here');
  await open(page);
  await expect(comment(page, 'Looks alone here')).toBeVisible();
  db.add('A reply posted meanwhile', BO, root); // the page has not seen it
  await comment(page, 'Looks alone here').getByRole('button', { name: 'Delete your comment' }).click();
  await section(page).getByRole('group', { name: 'Confirm delete' }).getByRole('button', { name: 'Delete' }).click();
  await expect(section(page).getByRole('article', { name: 'Deleted comment' })).toHaveText('[deleted]');
});

test('a full thread says so', async ({ page }) => {
  await seedSession(page);
  const db = await commentsApi(page);
  db.add('A busy thread', BO);
  db.failPost = 1;
  db.postError = { status: 409, error: 'conflict' };
  await open(page);
  await comment(page, 'A busy thread').getByRole('button', { name: 'Reply to Bo Diallo' }).click();
  await box(page, 'Reply to Bo Diallo').fill('Me too');
  await section(page).getByRole('button', { name: 'Post reply' }).click();
  await expect(section(page).getByRole('alert').filter({ hasText: 'This thread is full — start a new comment.' })).toBeVisible();
  await expect(box(page, 'Reply to Bo Diallo')).toHaveValue('Me too');
});

test('signed-out user reads threads and sees Sign in to comment', async ({ page }) => {
  const db = await commentsApi(page);
  const root = db.add('A public thread');
  db.add('A public reply', BO, root);
  await open(page);
  await expect(comment(page, 'A public reply')).toBeVisible();
  expect(await level(comment(page, 'A public reply'))).toBe(2);
  await expect(section(page).getByRole('button', { name: 'Sign in to comment' })).toBeVisible();
  await expect(section(page).getByRole('textbox')).toHaveCount(0);
  await expect(section(page).getByRole('button', { name: /^Reply|^Edit|^Delete/ })).toHaveCount(0);
  // avatar/name/headline open the profile card, with the profile already in hand
  await comment(page, 'A public thread').getByRole('button', { name: /Ada Lovelace/ }).click();
  await expect(section(page).getByRole('group', { name: 'Profile' })).toContainText('Cloud Architect');
  expect(db.calls.some((c) => c.call.startsWith('GET /users/'))).toBe(false);
  expect(db.calls.filter((c) => c.call.endsWith('/comments')).every((c) => !c.auth)).toBe(true);
});

test('Sign in to comment opens the panel and returns to #comments', async ({ page }) => {
  await commentsApi(page);
  const seen = await cognito(page);
  await open(page);
  await section(page).getByRole('button', { name: 'Sign in to comment' }).click();
  await expect(panel(page)).toBeVisible();
  expect(seen.authorize).toBe(0);
  await google(page).click();
  await expect(page).toHaveURL(new RegExp(`${ARTICLE}#comments$`));
  await expect(box(page, 'Add a comment')).toBeVisible();
  expect(seen.idp).toEqual(['Google']);
});

test('admin sees Delete (not Edit) on someone else\'s comment', async ({ page }) => {
  await seedSession(page, { sub: SUB, name: 'Ada Lovelace' }, { 'cognito:groups': ['admin'] });
  const db = await commentsApi(page);
  db.add('Spam from Bo', BO);
  await open(page);
  const spam = comment(page, 'Spam from Bo');
  await expect(spam.getByRole('button', { name: 'Edit' })).toHaveCount(0);
  await spam.getByRole('button', { name: 'Delete comment by Bo Diallo' }).click();
  await section(page).getByRole('group', { name: 'Confirm delete' }).getByRole('button', { name: 'Delete' }).click();
  await expect(spam).toHaveCount(0);
  await expect(section(page)).toContainText('No comments yet');
});

test('Load more: 10 threads a page, focus on the first new one; a failed page keeps focus on its button', async ({ page }) => {
  const db = await commentsApi(page);
  for (let i = 1; i <= 12; i++) db.add(`Thread number ${i}.`);
  await open(page);
  await expect(section(page).getByRole('article')).toHaveCount(10);
  await expect(section(page).getByRole('article').first()).toContainText('Thread number 12.'); // newest first
  db.failPage = true;
  const more = section(page).getByRole('button', { name: 'Load more comments' });
  await more.focus();
  await page.keyboard.press('Enter');
  const retry = section(page).getByRole('button', { name: 'Try again' });
  await expect(retry).toBeFocused();
  await expect(section(page).getByRole('alert').filter({ hasText: 'More comments could not be loaded.' })).toBeVisible();
  db.failPage = false;
  await page.keyboard.press('Enter');
  await expect(section(page).getByRole('article')).toHaveCount(12);
  await expect(comment(page, 'Thread number 2.')).toBeFocused();
  await expect(section(page).getByRole('button', { name: /Load more|Try again/ })).toHaveCount(0);
});

test('a failed first load says so; Try again keeps focus until the list is there', async ({ page }) => {
  const db = await commentsApi(page);
  db.add('Back again');
  db.failList = true;
  await open(page);
  await expect(section(page)).toContainText('Comments could not be loaded.');
  db.failList = false;
  await section(page).getByRole('button', { name: 'Try again' }).click();
  await expect(comment(page, 'Back again')).toBeVisible();
  await expect(section(page).getByRole('region', { name: 'Comments' })).toBeFocused();
});

test('a refused comment is announced and the text is kept', async ({ page }) => {
  await seedSession(page);
  const db = await commentsApi(page);
  db.failPost = 1;
  await open(page);
  await box(page, 'Add a comment').fill('Not lost');
  await section(page).getByRole('button', { name: 'Post comment' }).click();
  await expect(section(page).getByRole('alert').filter({ hasText: 'commenting too fast' })).toBeVisible();
  await expect(box(page, 'Add a comment')).toHaveValue('Not lost');
  await section(page).getByRole('button', { name: 'Post comment' }).click();
  await expect(comment(page, 'Not lost')).toBeVisible();
});

test('if the comments code fails to load, Try again keeps focus and then loads it', async ({ page }) => {
  const db = await commentsApi(page);
  db.add('Second chance');
  let block = true;
  await page.route(/\/_next\/static\/chunks\/.*\.js/, async (route) => {
    const r = await route.fetch();
    const body = await r.text();
    return block && body.includes('start the conversation') ? route.abort() : route.fulfill({ response: r, body });
  });
  await open(page);
  const retry = section(page).getByRole('button', { name: 'Try again' });
  await retry.focus();
  block = false;
  await page.keyboard.press('Enter');
  await expect(comment(page, 'Second chance')).toBeVisible();
  await expect(section(page)).toBeFocused();
});

test('a #comment-<id> link loads the comments at once and scrolls to that comment', async ({ page }) => {
  const db = await commentsApi(page);
  for (let i = 1; i <= 6; i++) db.add(`Linked thread ${i}.`);
  await page.goto(`${ARTICLE}#comment-${db.items[0].id}`);
  const target = comment(page, 'Linked thread 1.');
  await expect(target).toBeFocused();
  await expect(target).toBeInViewport();
});

test('R7-5: the comments code and its renderer are not in the article\'s initial JS', async ({ page }) => {
  const db = await commentsApi(page);
  db.add('Lazy hello');
  const loaded: Promise<string>[] = [];
  page.on('response', (r) => { if (r.request().resourceType() === 'script') loaded.push(r.text().catch(() => '')); });
  const html = await (await page.request.get(ARTICLE)).text();
  const srcs = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => m[1]);
  expect(srcs.length).toBeGreaterThan(3);
  const initial = await Promise.all(srcs.map(async (s) => (await page.request.get(s)).text()));
  expect(initial.some((b) => b.includes('useSyncExternalStore') || b.length > 50_000)).toBe(true); // real JS was read
  expect(initial.filter((b) => b.includes('nofollow ugc noopener') || b.includes('start the conversation'))).toHaveLength(0);
  // …and they do arrive once the section is near
  await open(page);
  await expect(comment(page, 'Lazy hello')).toBeVisible();
  expect((await Promise.all(loaded)).some((b) => b.includes('nofollow ugc noopener'))).toBe(true);
});

for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test(`no serious/critical axe violations with threads, a reply box and a delete confirm open, at ${vp.width}px`, async ({ page }) => {
    await page.setViewportSize(vp);
    await seedSession(page);
    const db = await commentsApi(page);
    const root = db.add('Root for axe');
    const two = db.add('Level two', BO, root);
    db.add('Level three', SUB, two);
    db.add('Bo alone', BO);
    db.items[2].updatedAt = '2026-12-02T10:00:00.000Z';
    await open(page);
    const serious = async () => (await new AxeBuilder({ page }).analyze()).violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
    await comment(page, 'Level three').getByRole('button', { name: /^Reply/ }).click();
    await expect(box(page, /^Reply to/)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await serious()).toEqual([]);
    await comment(page, 'Level three').getByRole('button', { name: 'Delete' }).click();
    await expect(section(page).getByRole('group', { name: 'Confirm delete' })).toBeVisible();
    expect(await serious()).toEqual([]);
  });
}
