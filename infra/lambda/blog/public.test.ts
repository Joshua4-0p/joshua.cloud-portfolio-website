import { describe, it, expect, beforeEach } from 'vitest';
import { mockClient } from 'aws-sdk-client-mock';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, QueryCommand, BatchGetCommand, PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { makePublicHandler } from './public';

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const ddbMock = mockClient(ddb);
let now = 1_800_000_000_000;
const handler = makePublicHandler({ ddb, tableName: 'T', getSalt: async () => 's', now: () => now });

type Item = Record<string, any>;
let table: Map<string, Item>;
let gsiPublished: Item[];
const put = (i: Item) => table.set(`${i.pk}|${i.sk}`, i);

const call = async (routeKey: string, params?: Record<string, string>, extra: Record<string, any> = {}) => {
  const r: any = await handler({ routeKey, pathParameters: params, headers: {}, isBase64Encoded: false, ...extra } as any);
  return { status: r.statusCode as number, body: r.body ? JSON.parse(r.body) : undefined, headers: r.headers ?? {} };
};

const fields = (title: string, over: Item = {}) => ({
  title, description: `${title} intro`, body: `# ${title}\n\nText.`, categories: ['devops'], tags: ['aws'], ...over,
});
const article = (id: string, over: Item = {}) => ({
  pk: `ART#${id}`, sk: 'META', id, slug: id, status: 'published', version: 2, authorSub: 'u1',
  publishedAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-02T10:00:00.000Z',
  draft: { ...fields(`${id} draft edit SECRET`), savedAt: 'x' }, published: { ...fields(`${id} live`), readingMinutes: 3 },
  gsi1pk: 'STATUS#published', gsi1sk: '2026-12-01T10:00:00.000Z', ...over,
});

beforeEach(() => {
  ddbMock.reset();
  table = new Map();
  gsiPublished = [];
  ddbMock.on(GetCommand).callsFake((i) => ({ Item: table.get(`${i.Key.pk}|${i.Key.sk}`) }));
  ddbMock.on(BatchGetCommand).callsFake((i) => ({
    Responses: Object.fromEntries(Object.entries(i.RequestItems as Record<string, { Keys: Item[] }>).map(([t, r]) =>
      [t, r.Keys.map((k) => table.get(`${k.pk}|${k.sk}`)).filter(Boolean)])),
  }));
  ddbMock.on(QueryCommand).callsFake((i) => {
    if (i.IndexName === 'GSI1') return { Items: i.ExpressionAttributeValues[':k'] === 'STATUS#published' ? gsiPublished : [] };
    // pk = :pk [AND begins_with(sk, :sk)], in sk order, honouring Limit/ExclusiveStartKey like DynamoDB does
    const pk = i.ExpressionAttributeValues[':pk'], prefix = i.ExpressionAttributeValues[':sk'] ?? '';
    const up = i.ScanIndexForward !== false;
    const after = (sk: string) => !i.ExclusiveStartKey || (up ? sk > i.ExclusiveStartKey.sk : sk < i.ExclusiveStartKey.sk);
    const all = [...table.values()].filter((x) => x.pk === pk && x.sk.startsWith(prefix) && after(x.sk))
      .sort((a, b) => (a.sk < b.sk ? -1 : 1) * (up ? 1 : -1));
    const Items = i.Limit ? all.slice(0, i.Limit) : all;
    const last = Items[Items.length - 1];
    return { Items, ...(i.Limit && Items.length === i.Limit ? { LastEvaluatedKey: { pk: last.pk, sk: last.sk } } : {}) };
  });
  // Conditional put: honours attribute_not_exists(pk) [OR #ttl < :now]; UpdateItem ADDs counters on STATS.
  ddbMock.on(PutCommand).callsFake((i) => {
    const old = table.get(`${i.Item.pk}|${i.Item.sk}`);
    const free = !old || (i.ConditionExpression.includes('#ttl < :now') && old.ttl < i.ExpressionAttributeValues[':now']);
    if (!free) throw Object.assign(new Error('cond'), { name: 'ConditionalCheckFailedException' });
    put(i.Item);
    return {};
  });
  ddbMock.on(UpdateCommand).callsFake((i) => {
    const k = `${i.Key.pk}|${i.Key.sk}`;
    const cur = table.get(k) ?? { ...i.Key };
    if (String(i.Key.pk).startsWith('RL#')) { // the rate limiter's counter
      cur.n = (cur.n ?? 0) + i.ExpressionAttributeValues[':one'];
      cur.ttl = i.ExpressionAttributeValues[':ttl'];
      table.set(k, cur);
      return { Attributes: { n: cur.n } };
    }
    const m = /ADD #f :one/.exec(i.UpdateExpression);
    if (!m) throw new Error(`unexpected update ${i.UpdateExpression}`);
    cur[i.ExpressionAttributeNames['#f']] = (cur[i.ExpressionAttributeNames['#f']] ?? 0) + 1;
    table.set(k, cur);
    return {};
  });
  put({ pk: 'TAXO', sk: 'CAT#devops', slug: 'devops', name: 'DevOps', order: 2 });
  put({ pk: 'TAXO', sk: 'CAT#ai', slug: 'ai', name: 'AI', order: 1 });
  put({ pk: 'TAXO', sk: 'TAG#aws', slug: 'aws', name: 'aws', count: 2 });
  put({ pk: 'TAXO', sk: 'TAG#old', slug: 'old', name: 'old', count: 0 });
});

describe('GET /blog/export', () => {
  it('export returns only published copies', async () => {
    const live = article('live');
    const draftOnly = article('draft-only', { status: 'draft', published: undefined, slug: undefined });
    const unlisted = article('gone', { status: 'unlisted', gsi1pk: 'STATUS#unlisted' });
    [live, draftOnly, unlisted].forEach(put);
    // The GSI is eventually consistent: it may still list articles whose base item has moved on.
    gsiPublished = [live, { ...draftOnly, status: 'published' }, { ...unlisted, status: 'published' }];

    const r = await call('GET /blog/export');
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.body.articles.map((a: Item) => a.slug)).toEqual(['live']);
    expect(r.body.articles[0]).toMatchObject({ id: 'live', title: 'live live', description: 'live live intro', readingMinutes: 3 });
    const raw = JSON.stringify(r.body);
    expect(raw).not.toContain('SECRET');
    expect(raw).not.toContain('draft');
    expect(raw).not.toContain('authorSub');
    const batch = ddbMock.commandCalls(BatchGetCommand)[0].args[0].input.RequestItems!.T;
    expect(batch.ConsistentRead).toBe(true);
    expect(r.body.categories.map((c: Item) => c.slug)).toEqual(['ai', 'devops']);
    expect(r.body.tags.map((t: Item) => t.slug)).toEqual(['aws']);
  });

  it('export includes series position and date prefers originallyPublishedAt', async () => {
    put({ pk: 'SERIES#s1', sk: 'META', id: 's1', slug: 'cdk-basics', name: 'CDK basics', description: 'Learn CDK', gsi1pk: 'SERIES' });
    const p2 = article('part-two', {
      originallyPublishedAt: '2024-05-06T00:00:00.000Z',
      published: { ...fields('Part two', { seriesId: 's1', seriesPosition: 2 }), readingMinutes: 5 },
    });
    const solo = article('solo', { publishedAt: '2026-12-05T00:00:00.000Z' });
    [p2, solo].forEach(put);
    gsiPublished = [p2, solo];

    const r = await call('GET /blog/export');
    const bySlug = Object.fromEntries(r.body.articles.map((a: Item) => [a.slug, a]));
    expect(bySlug['part-two'].series).toEqual({ id: 's1', slug: 'cdk-basics', name: 'CDK basics', position: 2 });
    expect(bySlug['part-two'].date).toBe('2024-05-06T00:00:00.000Z');
    expect(bySlug.solo.date).toBe('2026-12-05T00:00:00.000Z');
    expect(bySlug.solo.series).toBeUndefined();
    expect(r.body.series).toEqual([{ id: 's1', slug: 'cdk-basics', name: 'CDK basics', description: 'Learn CDK' }]);
    // newest first
    expect(r.body.articles.map((a: Item) => a.slug)).toEqual(['solo', 'part-two']);
  });

  it('export has updatedAt only after an update to a published article, never from autosave', async () => {
    const autosaved = article('autosaved', { lastPublishedAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-09T10:00:00.000Z' });
    const updated = article('updated', { lastPublishedAt: '2026-12-08T10:00:00.000Z' });
    const legacy = article('legacy'); // published before lastPublishedAt existed
    [autosaved, updated, legacy].forEach(put);
    gsiPublished = [autosaved, updated, legacy];
    const r = await call('GET /blog/export');
    const bySlug = Object.fromEntries(r.body.articles.map((a: Item) => [a.slug, a]));
    expect(bySlug.updated.updatedAt).toBe('2026-12-08T10:00:00.000Z');
    expect(bySlug.autosaved).not.toHaveProperty('updatedAt');
    expect(bySlug.legacy).not.toHaveProperty('updatedAt');
  });

  it('export pages through the GSI and retries unprocessed keys', async () => {
    const a = article('a'), b = article('b');
    [a, b].forEach(put);
    ddbMock.on(QueryCommand, { IndexName: 'GSI1' })
      .resolvesOnce({ Items: [a], LastEvaluatedKey: { pk: 'x' } })
      .resolvesOnce({ Items: [b] });
    ddbMock.on(BatchGetCommand)
      .resolvesOnce({ Responses: { T: [a] }, UnprocessedKeys: { T: { Keys: [{ pk: 'ART#b', sk: 'META' }], ConsistentRead: true } } })
      .resolvesOnce({ Responses: { T: [b] } });
    const r = await call('GET /blog/export');
    expect(r.body.articles.map((x: Item) => x.slug).sort()).toEqual(['a', 'b']);
  });
});

describe('GET /blog/articles/{slug}/stats', () => {
  beforeEach(() => {
    put({ pk: 'SLUG#live', sk: 'SLUG', slug: 'live', articleId: 'live' });
    put({ pk: 'ART#live', sk: 'STATS', views: 7, readers: 3, likes: 2 });
  });

  it('stats returns counts for a published article', async () => {
    put(article('live'));
    const r = await call('GET /blog/articles/{slug}/stats', { slug: 'live' });
    expect(r).toMatchObject({ status: 200, body: { views: 7, readers: 3, likes: 2, comments: 0 } });
  });

  it('stats 404 for unlisted', async () => {
    put(article('live', { status: 'unlisted' }));
    const r = await call('GET /blog/articles/{slug}/stats', { slug: 'live' });
    expect(r).toMatchObject({ status: 404, body: { error: 'not_found' } });
  });

  it('stats 404 for an orphaned slug lock and an unknown slug', async () => {
    put(article('live', { slug: 'renamed' }));
    expect((await call('GET /blog/articles/{slug}/stats', { slug: 'live' })).status).toBe(404);
    expect((await call('GET /blog/articles/{slug}/stats', { slug: 'nope' })).status).toBe(404);
  });

  it('stats rejects a malformed slug and unknown routes are 404', async () => {
    expect((await call('GET /blog/articles/{slug}/stats', { slug: 'A B' })).status).toBe(400);
    expect((await call('GET /blog/articles/{slug}/stats', { slug: `${'a'.repeat(80)}-50` })).status).toBe(404); // longest lockSlug: valid, just unknown
    expect((await call('GET /nope')).status).toBe(404);
  });
});

describe('POST /blog/articles/{id}/view', () => {
  const V1 = '3f8c1c2e-6f0a-4a7e-9d51-0b3a7f2d9c11';
  const view = (visitorId: unknown, id = 'live') =>
    call('POST /blog/articles/{id}/view', { id }, { body: JSON.stringify({ visitorId }) });
  const written = () => [...ddbMock.commandCalls(PutCommand), ...ddbMock.commandCalls(UpdateCommand)];
  beforeEach(() => { put(article('live')); });

  it('61st view from one IP within 10 minutes → 429 rate_limited (keyed by the salted IP hash)', async () => {
    const from = (ip: string, v: string) => call('POST /blog/articles/{id}/view', { id: 'live' },
      { body: JSON.stringify({ visitorId: v }), requestContext: { http: { sourceIp: ip } } });
    const uuid = (n: number) => `3f8c1c2e-6f0a-4a7e-9d51-${String(n).padStart(12, '0')}`;
    for (let n = 0; n < 60; n++) expect((await from('203.0.113.9', uuid(n))).status).toBe(200);
    expect(await from('203.0.113.9', uuid(60))).toMatchObject({ status: 429, body: { error: 'rate_limited' } });
    expect((await from('198.51.100.1', uuid(61))).status).toBe(200);
    const rl = [...table.keys()].filter((k) => k.startsWith('RL#'));
    expect(rl).toHaveLength(2);
    for (const k of rl) expect(k).toMatch(/^RL#view#[0-9a-f]{64}\|\d+$/); // never the raw IP
    now += 10 * 60_000;
    expect((await from('203.0.113.9', uuid(62))).status).toBe(200);
  });

  it('a new visitor adds a view and a reader', async () => {
    const r = await view(V1);
    expect(r).toMatchObject({ status: 200, body: { views: 1, readers: 1 } });
    const keys = [...table.keys()];
    expect(keys.some((k) => k.startsWith('VIEW#live#'))).toBe(true);
    expect(keys.some((k) => k.startsWith('READER#live#'))).toBe(true);
  });

  it('a refresh within 30 minutes does not add a view', async () => {
    await view(V1);
    now += 60_000;
    expect((await view(V1)).body).toMatchObject({ views: 1, readers: 1 });
  });

  it('the same visitor after 30 minutes adds a view but not a reader', async () => {
    await view(V1);
    now += 31 * 60_000; // the expired VIEW item may still exist: TTL deletion lags
    expect((await view(V1)).body).toMatchObject({ views: 2, readers: 1 });
    expect([...table.values()].find((x) => x.pk.startsWith('VIEW#'))!.ttl).toBe(Math.floor(now / 1000) + 1800);
  });

  it('a second visitor is a new reader', async () => {
    await view(V1);
    expect((await view('0a0a0a0a-1111-2222-3333-444444444444')).body).toMatchObject({ views: 2, readers: 2 });
  });

  it('invalid visitorId -> 400 with no writes', async () => {
    for (const bad of ['', 'not-a-uuid', 123, null, `${V1}x`]) expect((await view(bad)).status).toBe(400);
    expect((await call('POST /blog/articles/{id}/view', { id: 'live' }, { body: '{oops' })).status).toBe(400);
    expect((await call('POST /blog/articles/{id}/view', { id: 'live' }, { body: JSON.stringify({ visitorId: V1, pad: 'x'.repeat(9000) }) })).status).toBe(400);
    expect(written()).toHaveLength(0);
  });

  it('accepts an upper-case UUID', async () => {
    expect((await view(V1.toUpperCase())).status).toBe(200);
  });

  it('unpublished, unknown or malformed article ids -> 404/400 with no writes', async () => {
    put(article('gone', { status: 'unlisted' }));
    expect((await view(V1, 'gone')).status).toBe(404);
    expect((await view(V1, 'nope')).status).toBe(404);
    expect((await view(V1, 'a b')).status).toBe(400);
    expect(written()).toHaveLength(0);
  });

  it('raw visitorId is never written', async () => {
    await view(V1);
    const dump = JSON.stringify(written().map((c) => c.args[0].input));
    expect(dump).not.toContain(V1);
    for (const k of table.keys()) if (k.startsWith('VIEW#') || k.startsWith('READER#')) expect(k).toMatch(/^[A-Z]+#live#[0-9a-f]{64}\|[VR]$/);
  });

  it('a salt that cannot be read fails the route (500), never hashing with an empty salt', async () => {
    const h = makePublicHandler({ ddb, tableName: 'T', getSalt: async () => { throw new Error('ssm down'); } });
    const r: any = await h({ routeKey: 'POST /blog/articles/{id}/view', pathParameters: { id: 'live' }, body: JSON.stringify({ visitorId: V1 }), headers: {} } as any);
    expect(r.statusCode).toBe(500);
    expect(written()).toHaveLength(0);
  });
});

describe('GET /blog/stats', () => {
  const stats = (ids?: string) => call('GET /blog/stats', undefined, { queryStringParameters: ids === undefined ? undefined : { ids } });
  it('returns counts per id, zeroed when an article has no stats yet', async () => {
    put({ pk: 'ART#a', sk: 'STATS', views: 5, readers: 2, likes: 1, comments: 4 });
    const r = await stats('a,b');
    expect(r).toMatchObject({ status: 200, body: { a: { views: 5, readers: 2, likes: 1, comments: 4 }, b: { views: 0, readers: 0, likes: 0, comments: 0 } } });
    expect(ddbMock.commandCalls(BatchGetCommand)[0].args[0].input.RequestItems!.T.ConsistentRead).toBe(true);
  });

  it('stats batch caps at 50 ids', async () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `id${i}`).join(',');
    expect((await stats(ids(50))).status).toBe(200);
    expect((await stats(ids(51))).body).toEqual({ error: 'invalid' });
    expect((await stats(`${ids(51)}`)).status).toBe(400);
  });

  it('rejects missing, empty and malformed ids', async () => {
    for (const q of [undefined, '', ',', 'a b', 'a,b$']) expect((await stats(q)).status).toBe(400);
  });
});

describe('GET /users/{sub}', () => {
  const SUB = '0b5f7c2e-1111-4a2b-9c3d-123456789abc';
  const profile = (over: Item = {}) => ({
    pk: `USER#${SUB}`, sk: 'PROFILE', sub: SUB, name: 'Ada', picture: 'https://lh3.googleusercontent.com/a', headline: 'Builder',
    profession: 'Engineer', role: 'Lead', country: 'Cameroon', city: 'Buea', provider: 'google', email: 'ada@example.com',
    emailPublic: false, createdAt: '2026-12-01T00:00:00.000Z', ...over,
  });

  it('GET /users/{sub} hides email unless emailPublic', async () => {
    put(profile());
    const hidden = await call('GET /users/{sub}', { sub: SUB });
    expect(hidden.status).toBe(200);
    expect(hidden.body).toEqual({
      sub: SUB, name: 'Ada', picture: 'https://lh3.googleusercontent.com/a', headline: 'Builder', profession: 'Engineer', role: 'Lead', country: 'Cameroon',
    });
    put(profile({ emailPublic: true }));
    expect((await call('GET /users/{sub}', { sub: SUB })).body.email).toBe('ada@example.com');
  });

  it('a malformed sub is 400 and a missing profile is 404', async () => {
    expect((await call('GET /users/{sub}', { sub: 'USER#x' })).status).toBe(400);
    expect((await call('GET /users/{sub}', { sub: SUB })).status).toBe(404);
  });
});

describe('GET /blog/articles/{id}/likes', () => {
  const sub = (n: number) => `0b5f7c2e-1111-4a2b-9c3d-${String(n).padStart(12, '0')}`;
  const like = (n: number) => ({ pk: 'ART#live', sk: `LIKE#${sub(n)}`, gsi1pk: `USER#${sub(n)}`, gsi1sk: 'LIKE#2026', sub: sub(n), articleId: 'live' });
  const person = (n: number, over: Item = {}) => ({
    pk: `USER#${sub(n)}`, sk: 'PROFILE', sub: sub(n), name: `P${n}`, city: 'Buea', provider: 'google', email: `p${n}@example.com`, emailPublic: false, ...over,
  });
  const likes = (cursor?: string, id = 'live') => call('GET /blog/articles/{id}/likes', { id }, cursor === undefined ? {} : { queryStringParameters: { cursor } });

  it('lists the likers as public profiles; a liker whose profile is gone is omitted', async () => {
    put(article('live'));
    put(like(1)); put(like(2)); put(like(3));
    put(person(1, { headline: 'Builder', emailPublic: true })); put(person(3));
    const r = await likes();
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ items: [{ sub: sub(1), name: 'P1', headline: 'Builder', email: 'p1@example.com' }, { sub: sub(3), name: 'P3' }] });
  });

  it('pages 50 at a time with an opaque cursor', async () => {
    put(article('live'));
    for (let n = 1; n <= 60; n++) { put(like(n)); put(person(n)); }
    const one = await likes();
    expect(one.body.items).toHaveLength(50);
    expect(typeof one.body.cursor).toBe('string');
    expect(one.body.cursor).toMatch(/^[A-Za-z0-9_-]+$/);
    const two = await likes(one.body.cursor);
    expect(two.body.items.map((p: Item) => p.name)).toEqual(Array.from({ length: 10 }, (_, i) => `P${51 + i}`));
    expect(two.body.cursor).toBeUndefined();
  });

  it('a garbage cursor, or one from another article, is 400', async () => {
    put(article('live'));
    const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
    for (const c of ['', '!!!', 'bm90IGpzb24', enc(null), enc([1]), enc({ pk: 'ART#other', sk: `LIKE#${sub(1)}` }),
      enc({ pk: 'ART#live', sk: 'META' }), enc({ pk: 'ART#live', sk: `LIKE#${sub(1)}`, extra: 1 }), 'x'.repeat(400)]) {
      expect((await likes(c)).status, c).toBe(400);
    }
    expect((await likes(enc({ pk: 'ART#live', sk: `LIKE#${sub(1)}` }))).status).toBe(200);
  });

  it('an article that is not live is 404; a malformed id is 400', async () => {
    put(article('gone', { status: 'unlisted' })); put({ ...like(1), pk: 'ART#gone' }); put(person(1));
    expect((await likes(undefined, 'gone')).status).toBe(404);
    expect((await likes(undefined, 'missing')).status).toBe(404);
    expect((await likes(undefined, 'a b')).status).toBe(400);
  });
});

describe('GET /blog/articles/{id}/comments', () => {
  const SUBS = ['0b5f7c2e-1111-4a2b-9c3d-000000000001', '0b5f7c2e-1111-4a2b-9c3d-000000000002'];
  const person = (n: number, over: Item = {}) => ({
    pk: `USER#${SUBS[n]}`, sk: 'PROFILE', sub: SUBS[n], name: `P${n}`, city: 'Buea', email: `p${n}@example.com`, emailPublic: false, ...over,
  });
  const iso = (m: number) => new Date(Date.UTC(2026, 11, 1, 0, m)).toISOString();
  const cid = (n: number) => `01J${String(n).padStart(23, '0')}`;
  /** Stores a comment the way blog-user does: sk = CMT#<rootCreatedAt>#<rootId>#<path>. */
  const seed = (n: number, m: number, parent?: Item, over: Item = {}) => {
    const id = cid(n), at = iso(m);
    const c: Item = parent
      ? { pk: 'ART#live', sk: `${parent.sk}#${at}#${id}`, id, articleId: 'live', parentId: parent.id, rootId: parent.rootId, depth: parent.depth + 1 }
      : { pk: 'ART#live', sk: `CMT#${at}#${id}#${at}#${id}`, id, articleId: 'live', rootId: id, depth: 1 };
    Object.assign(c, { body: `body ${n}`, authorSub: SUBS[n % 2], createdAt: at, ...over });
    put(c);
    put({ pk: 'ART#live', sk: `CID#${id}`, cmtSk: c.sk });
    return c;
  };
  const list = (cursor?: string, id = 'live') => call('GET /blog/articles/{id}/comments', { id }, cursor === undefined ? {} : { queryStringParameters: { cursor } });

  it('comment page returns whole threads', async () => {
    put(article('live')); put(person(0, { headline: 'Builder', emailPublic: true })); put(person(1));
    // 12 threads (minute 1..12); thread 3 has replies to depth 3
    const roots = Array.from({ length: 12 }, (_, i) => seed(i + 1, i + 1));
    const r1 = seed(101, 30, roots[2]); seed(102, 31, r1); seed(103, 32, r1); seed(104, 33, roots[2]);
    const one = await list();
    expect(one.status).toBe(200);
    const rootsOf = (items: Item[]) => [...new Set(items.map((c) => c.rootId))];
    expect(rootsOf(one.body.items)).toEqual(roots.slice(2).reverse().map((c) => c.id)); // the newest 10 threads, newest first
    expect(one.body.items.filter((c: Item) => c.rootId === roots[2].id)).toHaveLength(5); // the 10th thread is whole
    expect(typeof one.body.cursor).toBe('string');
    const two = await list(one.body.cursor);
    expect(two.body.items.map((c: Item) => c.id)).toEqual([roots[1].id, roots[0].id]);
    expect(two.body.cursor).toBeUndefined();
    const reply = one.body.items.find((c: Item) => c.id === cid(103));
    expect(reply).toEqual({
      id: cid(103), articleId: 'live', parentId: cid(101), rootId: roots[2].id, depth: 3, body: 'body 103',
      author: { sub: SUBS[1], name: 'P1' }, createdAt: iso(32),
    });
    expect(one.body.items.find((c: Item) => c.id === cid(104)).author).toEqual({ sub: SUBS[0], name: 'P0', headline: 'Builder', email: 'p0@example.com' });
    expect(JSON.stringify(one.body)).not.toMatch(/Buea|authorSub|CID#|"sk"/);
  });

  it('a deleted comment has an empty body and no author; a gone profile is author null; edited has updatedAt', async () => {
    put(article('live')); put(person(0));
    const root = seed(1, 1, undefined, { deleted: true, body: '' });
    seed(2, 2, root, { authorSub: SUBS[1], updatedAt: iso(5) }); // P1 has no profile any more
    const r = await list();
    expect(r.body.items).toEqual([
      expect.objectContaining({ id: cid(2), author: null, updatedAt: iso(5), body: 'body 2' }),
      { id: cid(1), articleId: 'live', rootId: cid(1), depth: 1, body: '', author: null, createdAt: iso(1), deleted: true },
    ]);
  });

  it('no comments → empty list; not live → 404; malformed id or cursor → 400', async () => {
    put(article('live'));
    expect((await list()).body).toEqual({ items: [] });
    put(article('gone', { status: 'unlisted' }));
    expect((await list(undefined, 'gone')).status).toBe(404);
    expect((await list(undefined, 'a b')).status).toBe(400);
    const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
    const sk = `CMT#${iso(1)}#${cid(1)}#${iso(1)}#${cid(1)}`;
    for (const c of ['', '!!!', enc({ pk: 'ART#other', sk }), enc({ pk: 'ART#live', sk: 'LIKE#x' }), enc({ pk: 'ART#live', sk: `${sk}#x` }),
      enc({ pk: 'ART#live', sk, extra: 1 }), enc({ pk: 'ART#live', sk: `CMT#${iso(1)}#${cid(1)}` })]) {
      expect((await list(c)).status, c).toBe(400);
    }
    expect((await list(enc({ pk: 'ART#live', sk }))).status).toBe(200);
  });
});
