import { describe, it, expect, beforeEach } from 'vitest';
import { mockClient } from 'aws-sdk-client-mock';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, QueryCommand, BatchGetCommand } from '@aws-sdk/lib-dynamodb';
import { makePublicHandler } from './public';

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const ddbMock = mockClient(ddb);
const handler = makePublicHandler({ ddb, tableName: 'T', salt: 's' });

type Item = Record<string, any>;
let table: Map<string, Item>;
let gsiPublished: Item[];
const put = (i: Item) => table.set(`${i.pk}|${i.sk}`, i);

const call = async (routeKey: string, params?: Record<string, string>) => {
  const r: any = await handler({ routeKey, pathParameters: params, headers: {}, isBase64Encoded: false } as any);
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
    const prefix = i.ExpressionAttributeValues[':sk'] ?? '';
    return { Items: [...table.values()].filter((x) => x.pk === 'TAXO' && x.sk.startsWith(prefix)) };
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
