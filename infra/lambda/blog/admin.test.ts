import { describe, it, expect, beforeEach, vi } from 'vitest';
import { mockClient } from 'aws-sdk-client-mock';
import { DynamoDBClient, ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient, GetCommand, PutCommand, UpdateCommand, DeleteCommand, QueryCommand,
  TransactWriteCommand, BatchWriteCommand, BatchGetCommand,
} from '@aws-sdk/lib-dynamodb';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { AmplifyClient, StartJobCommand, ListJobsCommand } from '@aws-sdk/client-amplify';
import { cleanFields, makeAdminHandler } from './admin';
import { ADMIN_ROUTES } from './admin-routes';
import { validateForPublish } from '../../../web/src/lib/blog/rules';

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const amplify = new AmplifyClient({});
const ddbMock = mockClient(ddb);
const ampMock = mockClient(amplify);
const s3 = new S3Client({ region: 'us-east-1', credentials: { accessKeyId: 'AK', secretAccessKey: 'SK' } });
const s3Mock = mockClient(s3);
const fetchMock = vi.fn();
const MEDIA = 'media.example.net';
const NOW = Date.UTC(2026, 11, 9, 12, 0, 0);
const TS = new Date(NOW).toISOString();
const enqueue = vi.fn(async (_id: string) => {});
const handler = makeAdminHandler({
  ddb, amplify, tableName: 'T', appId: 'app1', branch: 'main', mediaHost: MEDIA, s3, bucket: 'bkt', fetch: fetchMock as any, enqueue, now: () => NOW,
});

interface EvOpts { params?: Record<string, string>; body?: unknown; raw?: string; headers?: Record<string, string>; groups?: string[]; noAuth?: boolean; query?: Record<string, string> }
const ev = (routeKey: string, o: EvOpts = {}) => {
  const [method, path] = routeKey.split(' ');
  const groups = o.groups ?? ['admin'];
  const claims: Record<string, unknown> = { sub: 'u1' };
  if (groups.length) claims['cognito:groups'] = `[${groups.join(' ')}]`;
  return {
    routeKey, rawPath: path, pathParameters: o.params, queryStringParameters: o.query, headers: o.headers ?? {},
    body: o.raw ?? (o.body === undefined ? undefined : JSON.stringify(o.body)), isBase64Encoded: false,
    requestContext: { http: { method, path }, ...(o.noAuth ? {} : { authorizer: { jwt: { claims } } }) },
  } as any;
};
const call = async (routeKey: string, o?: EvOpts) => {
  const r: any = await handler(ev(routeKey, o));
  return { status: r.statusCode as number, body: r.body ? JSON.parse(r.body) : undefined, headers: r.headers ?? {} };
};

const fields = {
  title: 'Hello World', description: 'A short intro.',
  body: 'Some text.\n\n![x](https://media.example.net/articles/a1/x.webp)',
  categories: ['devops'], tags: ['aws', 'cdk'],
};
const draftItem = (over: Record<string, unknown> = {}) => ({
  pk: 'ART#a1', sk: 'META', id: 'a1', status: 'draft', version: 3, authorSub: 'u1', updatedAt: 'T0',
  draft: { ...fields, savedAt: 'T0' }, gsi1pk: 'STATUS#draft', gsi1sk: 'T0', ...over,
});
const publishedItem = (over: Record<string, unknown> = {}) => draftItem({
  status: 'published', slug: 'hello-world', publishedAt: 'P0', gsi1pk: 'STATUS#published', gsi1sk: 'P0',
  published: { ...fields, readingMinutes: 1 }, ...over,
});
const getArticle = (item: Record<string, unknown> | undefined) =>
  ddbMock.on(GetCommand, { Key: { pk: 'ART#a1', sk: 'META' } }).resolves({ Item: item });
const categories = () => ddbMock.on(QueryCommand, { ExpressionAttributeValues: { ':pk': 'TAXO', ':sk': 'CAT#' } })
  .resolves({ Items: [{ pk: 'TAXO', sk: 'CAT#devops', slug: 'devops', name: 'DevOps', order: 2 }] });
const txItems = () => {
  const calls = ddbMock.commandCalls(TransactWriteCommand);
  expect(calls).toHaveLength(1);
  return calls[0].args[0].input.TransactItems!;
};
const artUpdate = () => txItems().find((i) => i.Update?.Key?.pk === 'ART#a1')!.Update!;
const tagDeltas = () => Object.fromEntries(txItems().filter((i) => String(i.Update?.Key?.sk).startsWith('TAG#'))
  .map((i) => [i.Update!.Key!.sk, Object.values(i.Update!.ExpressionAttributeValues!).find((v) => typeof v === 'number')]));
const ccf = () => new ConditionalCheckFailedException({ message: 'no', $metadata: {} });

beforeEach(() => {
  ddbMock.reset(); ampMock.reset(); s3Mock.reset(); fetchMock.mockReset(); enqueue.mockClear();
  ddbMock.on(QueryCommand).resolves({ Items: [] });
  ampMock.on(StartJobCommand).resolves({ jobSummary: { jobId: '7' } as any });
});

describe('admin auth and limits', () => {
  it('non-admin JWT gets 403 on every admin route', async () => {
    for (const rk of ADMIN_ROUTES) {
      const r = await call(rk, { groups: [], params: { id: 'a1', slug: 'devops' }, body: { fields }, headers: { 'if-match': '3' } });
      expect(r.status, rk).toBe(403);
      expect(r.body).toEqual({ error: 'forbidden' });
    }
    expect(ddbMock.calls()).toHaveLength(0);
    expect(ampMock.calls()).toHaveLength(0);
  });

  it('missing JWT gets 401', async () => {
    const r = await call('GET /admin/articles', { noAuth: true });
    expect(r.status).toBe(401);
    expect(r.body).toEqual({ error: 'unauthorized' });
    expect(ddbMock.calls()).toHaveLength(0);
  });

  it('body over 256 KB is rejected before any DB call', async () => {
    const r = await call('PUT /admin/articles/{id}', { params: { id: 'a1' }, headers: { 'if-match': '3' }, raw: 'x'.repeat(256 * 1024 + 1) });
    expect(r.status).toBe(413);
    expect(r.body).toEqual({ error: 'invalid' });
    expect(ddbMock.calls()).toHaveLength(0);
  });
});

describe('articles and drafts', () => {
  it('create returns a draft with version 1 and no published copy', async () => {
    ddbMock.on(PutCommand).resolves({});
    const r = await call('POST /admin/articles', { body: { fields: { title: 'New' } } });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ status: 'draft', version: 1, slug: '', hasUnpublishedChanges: false, updatedAt: TS });
    expect(r.body.published).toBeUndefined();
    expect(r.body.draft).toEqual({ title: 'New', description: '', body: '', categories: [], tags: [], savedAt: TS });
    const put = ddbMock.commandCalls(PutCommand)[0].args[0].input;
    expect(put.Item).not.toHaveProperty('published');
    expect(put.Item).toMatchObject({ status: 'draft', version: 1, gsi1pk: 'STATUS#draft', authorSub: 'u1' });
    expect(put.Item!.pk).toBe(`ART#${r.body.id}`);
    expect(put.ConditionExpression).toContain('attribute_not_exists');
  });

  it('GET returns the article with a quoted etag', async () => {
    getArticle(draftItem());
    const r = await call('GET /admin/articles/{id}', { params: { id: 'a1' } });
    expect(r.status).toBe(200);
    expect(r.headers.etag).toBe('"3"');
    expect(r.body).toMatchObject({ id: 'a1', version: 3, status: 'draft' });
    expect(r.body).not.toHaveProperty('pk');
  });

  it('save with stale If-Match returns 409 with current and does not write', async () => {
    getArticle(draftItem({ version: 5 }));
    const r = await call('PUT /admin/articles/{id}', { params: { id: 'a1' }, headers: { 'if-match': '"3"' }, body: { fields } });
    expect(r.status).toBe(409);
    expect(r.body.error).toBe('conflict');
    expect(r.body.current).toMatchObject({ id: 'a1', version: 5 });
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
  });

  it('save without If-Match returns 428', async () => {
    const r = await call('PUT /admin/articles/{id}', { params: { id: 'a1' }, body: { fields } });
    expect(r.status).toBe(428);
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
  });

  it('save never touches published or status', async () => {
    getArticle(publishedItem());
    ddbMock.on(UpdateCommand).resolves({});
    const r = await call('PUT /admin/articles/{id}', {
      params: { id: 'a1' }, headers: { 'if-match': '3' },
      body: { fields: { ...fields, title: 'Edited' }, originallyPublishedAt: '2024-05-01' },
    });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ version: 4, savedAt: TS });
    const u = ddbMock.commandCalls(UpdateCommand)[0].args[0].input;
    const touched = new Set(Object.values(u.ExpressionAttributeNames!));
    for (const n of touched) expect(['draft', 'version', 'updatedAt', 'originallyPublishedAt']).toContain(n);
    expect(u.UpdateExpression).not.toMatch(/published\b|status|gsi/);
    expect(u.ConditionExpression).toBeDefined();
    expect(Object.values(u.ExpressionAttributeValues!)).toContainEqual({ ...fields, title: 'Edited', savedAt: TS });
  });

  it('delete is refused for an article that was ever published', async () => {
    getArticle(publishedItem({ status: 'unlisted', gsi1pk: 'STATUS#unlisted' }));
    const r = await call('DELETE /admin/articles/{id}', { params: { id: 'a1' } });
    expect(r.status).toBe(409);
    expect(r.body.error).toBe('conflict');
    expect(ddbMock.commandCalls(DeleteCommand)).toHaveLength(0);
  });

  it('delete removes a never-published draft', async () => {
    getArticle(draftItem());
    ddbMock.on(DeleteCommand).resolves({});
    const r = await call('DELETE /admin/articles/{id}', { params: { id: 'a1' } });
    expect(r.status).toBe(204);
    expect(ddbMock.commandCalls(DeleteCommand)[0].args[0].input.ConditionExpression).toContain('attribute_not_exists');
  });

  it('list filters by status and attaches stats', async () => {
    ddbMock.on(QueryCommand, { IndexName: 'GSI1', ExpressionAttributeValues: { ':k': 'STATUS#published' } })
      .resolves({ Items: [publishedItem({ draft: { ...fields, title: 'Changed', savedAt: 'T1' } })] });
    ddbMock.on(BatchGetCommand).resolves({ Responses: { T: [{ pk: 'ART#a1', sk: 'STATS', views: 4, readers: 2, likes: 1, comments: 0 }] } });
    const r = await call('GET /admin/articles', { query: { status: 'published' } });
    expect(r.status).toBe(200);
    expect(r.body.items).toHaveLength(1);
    expect(r.body.items[0]).toMatchObject({ id: 'a1', hasUnpublishedChanges: true, stats: { views: 4, readers: 2, likes: 1, comments: 0 } });
  });
});

describe('publish and unpublish', () => {
  it('publish copies draft to published, locks slug, starts an Amplify RELEASE job', async () => {
    getArticle(draftItem());
    categories();
    ddbMock.on(PutCommand).resolves({});
    ddbMock.on(TransactWriteCommand).resolves({});
    const r = await call('POST /admin/articles/{id}/publish', { params: { id: 'a1' }, body: { notify: true } });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ status: 'published', slug: 'hello-world', jobId: '7' });

    const lock = ddbMock.commandCalls(PutCommand)[0].args[0].input;
    expect(lock.Item).toMatchObject({ pk: 'SLUG#hello-world', sk: 'SLUG', articleId: 'a1' });
    expect(lock.ConditionExpression).toContain('attribute_not_exists');

    const u = artUpdate();
    const vals = Object.values(u.ExpressionAttributeValues!);
    expect(vals).toContainEqual({ ...fields, readingMinutes: 1 });
    expect(vals).toEqual(expect.arrayContaining(['published', 'STATUS#published', 'hello-world', TS]));
    expect(u.ConditionExpression).toBeDefined();
    expect(tagDeltas()).toEqual({ 'TAG#aws': 1, 'TAG#cdk': 1 });

    expect(ampMock.commandCalls(StartJobCommand)[0].args[0].input).toEqual({ appId: 'app1', branchName: 'main', jobType: 'RELEASE' });
    expect(enqueue).toHaveBeenCalledWith('a1');
  });

  it('publish with an invalid draft returns 400 with every error and starts no job', async () => {
    const bad = { title: '', description: '', body: '![x](https://evil.example.com/x.png)', categories: [], tags: ['Bad Tag'] };
    getArticle(draftItem({ draft: { ...bad, savedAt: 'T0' } }));
    categories();
    const r = await call('POST /admin/articles/{id}/publish', { params: { id: 'a1' }, body: { notify: true } });
    expect(r.status).toBe(400);
    expect(r.body.error).toBe('invalid');
    const expected = (validateForPublish(bad, MEDIA) as { errors: string[] }).errors;
    expect(expected.length).toBeGreaterThanOrEqual(5);
    expect(r.body.errors).toEqual(expect.arrayContaining(expected));
    expect(ampMock.commandCalls(StartJobCommand)).toHaveLength(0);
    expect(ddbMock.commandCalls(TransactWriteCommand)).toHaveLength(0);
    expect(ddbMock.commandCalls(PutCommand)).toHaveLength(0);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('publish rejects an unknown category', async () => {
    getArticle(draftItem({ draft: { ...fields, categories: ['devops', 'gone'], savedAt: 'T0' } }));
    categories();
    const r = await call('POST /admin/articles/{id}/publish', { params: { id: 'a1' }, body: {} });
    expect(r.status).toBe(400);
    expect(r.body.errors.join(' ')).toContain('gone');
  });

  it('slug collision gets -2', async () => {
    getArticle(draftItem());
    categories();
    ddbMock.on(PutCommand).resolves({});
    ddbMock.on(PutCommand, { Item: { pk: 'SLUG#hello-world' } }).rejects(ccf());
    ddbMock.on(TransactWriteCommand).resolves({});
    const r = await call('POST /admin/articles/{id}/publish', { params: { id: 'a1' }, body: { notify: false } });
    expect(r.status).toBe(200);
    expect(r.body.slug).toBe('hello-world-2');
    expect(ddbMock.commandCalls(PutCommand).map((c) => c.args[0].input.Item!.pk)).toEqual(['SLUG#hello-world', 'SLUG#hello-world-2']);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('second publish keeps the slug and publishedAt', async () => {
    getArticle(publishedItem({ notifiedAt: 'N0', draft: { ...fields, title: 'Renamed', tags: ['aws', 'iam'], savedAt: 'T1' } }));
    categories();
    ddbMock.on(TransactWriteCommand).resolves({});
    const r = await call('POST /admin/articles/{id}/publish', { params: { id: 'a1' }, body: { notify: true } });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ status: 'published', slug: 'hello-world', jobId: '7' });
    expect(ddbMock.commandCalls(PutCommand)).toHaveLength(0);
    const vals = Object.values(artUpdate().ExpressionAttributeValues!);
    expect(vals).toEqual(expect.arrayContaining(['P0', 'hello-world']));
    expect(vals).toContainEqual(expect.objectContaining({ title: 'Renamed' }));
    expect(tagDeltas()).toEqual({ 'TAG#iam': 1, 'TAG#cdk': -1 });
    expect(enqueue).not.toHaveBeenCalled(); // already notified
  });

  it('every publish sets lastPublishedAt (first publish included); publishedAt stays the first one', async () => {
    const set = () => {
      const u = artUpdate();
      const names = u.ExpressionAttributeNames ?? {};
      const pairs = [...u.UpdateExpression!.split(' REMOVE')[0].matchAll(/(#?\w+) = (:\w+)/g)];
      return Object.fromEntries(pairs.map(([, k, v]) => [names[k] ?? k, u.ExpressionAttributeValues![v]]));
    };
    getArticle(draftItem());
    categories();
    ddbMock.on(PutCommand).resolves({});
    ddbMock.on(TransactWriteCommand).resolves({});
    await call('POST /admin/articles/{id}/publish', { params: { id: 'a1' }, body: {} });
    expect(set()).toMatchObject({ publishedAt: TS, lastPublishedAt: TS });

    ddbMock.resetHistory();
    getArticle(publishedItem({ lastPublishedAt: 'P0' }));
    await call('POST /admin/articles/{id}/publish', { params: { id: 'a1' }, body: {} });
    expect(set()).toMatchObject({ publishedAt: 'P0', lastPublishedAt: TS });
  });

  it('publish into a series puts a new part last', async () => {
    getArticle(draftItem({ draft: { ...fields, seriesId: 's1', savedAt: 'T0' } }));
    categories();
    ddbMock.on(GetCommand, { Key: { pk: 'SERIES#s1', sk: 'META' } }).resolves({ Item: { id: 's1', name: 'S', slug: 's' } });
    ddbMock.on(QueryCommand, { IndexName: 'GSI2', ExpressionAttributeValues: { ':k': 'SERIES#s1' } })
      .resolves({ Items: [{ id: 'b1', gsi2sk: '0001', published: { seriesPosition: 1 } }, { id: 'b2', gsi2sk: '0002', published: { seriesPosition: 2 } }] });
    ddbMock.on(PutCommand).resolves({});
    ddbMock.on(TransactWriteCommand).resolves({});
    const r = await call('POST /admin/articles/{id}/publish', { params: { id: 'a1' }, body: {} });
    expect(r.status).toBe(200);
    const vals = Object.values(artUpdate().ExpressionAttributeValues!);
    expect(vals).toEqual(expect.arrayContaining(['SERIES#s1', '0003']));
    expect(vals).toContainEqual(expect.objectContaining({ seriesId: 's1', seriesPosition: 3 }));
  });

  it('unpublish sets unlisted, removes GSI2 keys, starts a job', async () => {
    getArticle(publishedItem({ gsi2pk: 'SERIES#s1', gsi2sk: '0001' }));
    ddbMock.on(TransactWriteCommand).resolves({});
    const r = await call('POST /admin/articles/{id}/unpublish', { params: { id: 'a1' } });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ status: 'unlisted', jobId: '7' });
    const u = artUpdate();
    expect(u.UpdateExpression).toMatch(/REMOVE/);
    const removed = u.UpdateExpression!.split('REMOVE')[1];
    const names = u.ExpressionAttributeNames!;
    expect(removed.split(',').map((s) => names[s.trim()] ?? s.trim()).sort()).toEqual(['gsi2pk', 'gsi2sk']);
    expect(Object.values(u.ExpressionAttributeValues!)).toEqual(expect.arrayContaining(['unlisted', 'STATUS#unlisted']));
    expect(tagDeltas()).toEqual({ 'TAG#aws': -1, 'TAG#cdk': -1 });
    expect(ampMock.commandCalls(StartJobCommand)).toHaveLength(1);
  });

  it('build reports the latest job', async () => {
    ampMock.on(ListJobsCommand).resolves({ jobSummaries: [{ jobId: '9', status: 'PROVISIONING', startTime: new Date(NOW) } as any] });
    const r = await call('GET /admin/build');
    expect(r.body).toEqual({ status: 'PENDING', jobId: '9', startedAt: TS });
    ampMock.on(ListJobsCommand).resolves({ jobSummaries: [] });
    expect((await call('GET /admin/build')).body).toEqual({ status: 'NONE' });
  });
});

describe('series and taxonomy', () => {
  it('deleting a category in use returns 409 with count', async () => {
    ddbMock.on(QueryCommand, { IndexName: 'GSI1', ExpressionAttributeValues: { ':k': 'STATUS#published' } }).resolves({
      Items: [publishedItem({ id: 'a1' }), publishedItem({ id: 'a2', draft: { ...fields, categories: ['ai'], savedAt: 'T' }, published: { ...fields, categories: ['ai'] } })],
    });
    ddbMock.on(QueryCommand, { IndexName: 'GSI1', ExpressionAttributeValues: { ':k': 'STATUS#draft' } })
      .resolves({ Items: [draftItem({ id: 'a3' })] });
    const r = await call('DELETE /admin/categories/{slug}', { params: { slug: 'devops' } });
    expect(r.status).toBe(409);
    expect(r.body).toEqual({ error: 'conflict', inUse: 2 });
    expect(ddbMock.commandCalls(DeleteCommand)).toHaveLength(0);
  });

  it('first category list seeds the seven defaults', async () => {
    ddbMock.on(BatchWriteCommand).resolves({});
    const r = await call('GET /admin/categories');
    expect(r.body.items.map((c: any) => c.slug)).toEqual([
      'cloud-computing', 'devops', 'networking', 'ai', 'containers', 'cybersecurity', 'software-development',
    ]);
    expect(r.body.items[3]).toEqual({ slug: 'ai', name: 'Artificial Intelligence (AI)', order: 4 });
    expect(ddbMock.commandCalls(BatchWriteCommand)[0].args[0].input.RequestItems!.T).toHaveLength(7);
  });

  it('deleting a tag in use returns 409 with count', async () => {
    ddbMock.on(GetCommand, { Key: { pk: 'TAXO', sk: 'TAG#aws' } }).resolves({ Item: { slug: 'aws', name: 'aws', count: 3 } });
    const r = await call('DELETE /admin/tags/{slug}', { params: { slug: 'aws' } });
    expect(r.body).toEqual({ error: 'conflict', inUse: 3 });
    expect(ddbMock.commandCalls(DeleteCommand)).toHaveLength(0);
  });

  it('series reorder renumbers positions in one transaction', async () => {
    ddbMock.on(QueryCommand, { IndexName: 'GSI2', ExpressionAttributeValues: { ':k': 'SERIES#s1' } }).resolves({
      Items: ['a1', 'a2', 'a3'].map((id, i) => ({ pk: `ART#${id}`, sk: 'META', id, gsi2sk: `000${i + 1}` })),
    });
    ddbMock.on(TransactWriteCommand).resolves({});
    const r = await call('PUT /admin/series/{id}/order', { params: { id: 's1' }, body: { articleIds: ['a3', 'a1', 'a2'] } });
    expect(r.status).toBe(200);
    const items = txItems();
    expect(items).toHaveLength(3);
    const got = items.map((i) => [i.Update!.Key!.pk, ...Object.values(i.Update!.ExpressionAttributeValues!).filter((v) => typeof v !== 'string' || /^\d{4}$/.test(v))]);
    expect(got).toEqual([['ART#a3', 1, '0001'], ['ART#a1', 2, '0002'], ['ART#a2', 3, '0003']]);
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
  });

  it('series reorder rejects a list that is not exactly the published parts', async () => {
    ddbMock.on(QueryCommand, { IndexName: 'GSI2', ExpressionAttributeValues: { ':k': 'SERIES#s1' } })
      .resolves({ Items: [{ id: 'a1' }, { id: 'a2' }] });
    const r = await call('PUT /admin/series/{id}/order', { params: { id: 's1' }, body: { articleIds: ['a1'] } });
    expect(r.status).toBe(400);
    expect(ddbMock.commandCalls(TransactWriteCommand)).toHaveLength(0);
  });
});

describe('draft body cap', () => {
  it('rejects a draft body over 200,000 bytes (UTF-8) with 400', async () => {
    const body = '\u00e9'.repeat(100_001); // 200,002 bytes, 100,001 chars
    const r = await call('PUT /admin/articles/{id}', { params: { id: 'a1' }, headers: { 'if-match': '3' }, body: { fields: { ...fields, body } } });
    expect(r.status).toBe(400);
    expect(r.body).toEqual({ error: 'invalid' });
    expect(ddbMock.calls()).toHaveLength(0);
  });
  it.each([
    ['title over 150 characters', { title: 'x'.repeat(151) }],
    ['description over 2,000 characters', { description: 'x'.repeat(2001) }],
  ])('rejects a draft %s with 400', async (_, over) => {
    const r = await call('PUT /admin/articles/{id}', { params: { id: 'a1' }, headers: { 'if-match': '3' }, body: { fields: { ...fields, ...over } } });
    expect(r.status).toBe(400);
    expect(ddbMock.calls()).toHaveLength(0);
  });
  it('accepts a title and description exactly at the caps', () =>
    expect(cleanFields({ ...fields, title: 'x'.repeat(150), description: 'x'.repeat(2000) }, false)).not.toBeNull());
});

describe('images', () => {
  const upload = (body: unknown) => call('POST /admin/images/upload-url', { body });
  const imp = (url: string) => call('POST /admin/images/import', { body: { articleId: 'a1', url } });
  const resp = (body: string | Uint8Array | ReadableStream | null, init: ResponseInit = {}) =>
    new Response(body, { status: 200, headers: { 'content-type': 'image/png' }, ...init });
  beforeEach(() => { getArticle(draftItem()); ddbMock.on(PutCommand).resolves({}); s3Mock.on(PutObjectCommand).resolves({}); });

  it('upload-url rejects image/svg+xml and bytes > 5 MB', async () => {
    expect((await upload({ articleId: 'a1', contentType: 'image/svg+xml', bytes: 100 })).status).toBe(400);
    expect((await upload({ articleId: 'a1', contentType: 'image/png', bytes: 5_000_001 })).status).toBe(400);
    expect((await upload({ articleId: 'a1', contentType: 'image/png', bytes: 0 })).status).toBe(400);
    expect(ddbMock.commandCalls(PutCommand)).toHaveLength(0);
  });

  it('upload-url 404s for an unknown article', async () => {
    getArticle(undefined);
    expect((await upload({ articleId: 'a1', contentType: 'image/png', bytes: 100 })).status).toBe(404);
  });

  it('upload-url key is server-generated under the article prefix', async () => {
    const r = await upload({ articleId: 'a1', contentType: 'image/webp', bytes: 1234, key: 'articles/other/evil.webp' });
    expect(r.status).toBe(200);
    expect(r.body.key).toMatch(/^articles\/a1\/[0-9A-Z]{26}\.webp$/);
    expect(r.body.publicUrl).toBe(`https://${MEDIA}/${r.body.key}`);
    expect(r.body.fields.key).toBe(r.body.key);
    expect(r.body.fields['Content-Type']).toBe('image/webp');
    expect(r.body.url).toMatch(/^https:\/\/bkt\.s3[.a-z0-9-]*\.amazonaws\.com\/?$/);
    const policy = JSON.parse(Buffer.from(r.body.fields.Policy, 'base64').toString());
    expect(policy.conditions).toContainEqual(['content-length-range', 1, 5_000_000]);
    expect(policy.conditions).toContainEqual(['eq', '$Content-Type', 'image/webp']);
    const exp = Date.parse(policy.expiration);
    expect(exp).toBeGreaterThan(Date.now() - 1000); // signed with real clock by the SDK
    const item = ddbMock.commandCalls(PutCommand)[0].args[0].input.Item!;
    expect(item).toMatchObject({ pk: 'ART#a1', sk: `IMG#${r.body.key}`, s3Key: r.body.key, bytes: 1234, contentType: 'image/webp', uploadedAt: TS });
  });

  it('import rejects http:, bad hosts, non-image content-type and bodies over 5 MB without writing to S3', async () => {
    expect((await imp('http://example.com/a.png')).status).toBe(400);
    expect((await imp('https://localhost/a.png')).status).toBe(400);
    expect((await imp('https://127.0.0.1/a.png')).status).toBe(400);
    expect((await imp('https://[::1]/a.png')).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockResolvedValueOnce(resp('<html>', { headers: { 'content-type': 'text/html' } }));
    expect((await imp('https://example.com/a')).status).toBe(400);

    // no content-length header: the stream is capped, not trusted
    const chunk = new Uint8Array(1_000_000);
    let sent = 0;
    const stream = new ReadableStream({ pull(c) { if (sent++ < 8) c.enqueue(chunk); else c.close(); } });
    fetchMock.mockResolvedValueOnce(resp(stream));
    expect((await imp('https://example.com/big.png')).status).toBe(400);
    expect(sent).toBeLessThan(8);

    // redirect to http, and too many redirects
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: 'http://example.com/x.png' } }));
    expect((await imp('https://example.com/r')).status).toBe(400);
    fetchMock.mockImplementation(async () => new Response(null, { status: 302, headers: { location: 'https://example.com/loop' } }));
    expect((await imp('https://example.com/loop')).status).toBe(400);
    expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(1 + 1 + 1 + 1 + 1 + 4);

    expect(s3Mock.commandCalls(PutObjectCommand)).toHaveLength(0);
    expect(ddbMock.commandCalls(PutCommand)).toHaveLength(0);
  });

  it('import stores the image and returns a media CDN URL', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 301, headers: { location: '/real.png' } }))
      .mockResolvedValueOnce(resp(new Uint8Array([1, 2, 3, 4])));
    const r = await imp('https://example.com/a.png');
    expect(r.status).toBe(200);
    expect(r.body.key).toMatch(/^articles\/a1\/[0-9A-Z]{26}\.png$/);
    expect(r.body.publicUrl).toBe(`https://${MEDIA}/${r.body.key}`);
    const put = s3Mock.commandCalls(PutObjectCommand)[0].args[0].input;
    expect(put).toMatchObject({ Bucket: 'bkt', Key: r.body.key, ContentType: 'image/png' });
    expect(Buffer.from(put.Body as Uint8Array)).toEqual(Buffer.from([1, 2, 3, 4]));
    expect(ddbMock.commandCalls(PutCommand)[0].args[0].input.Item).toMatchObject({ sk: `IMG#${r.body.key}`, bytes: 4, contentType: 'image/png' });
  });
});
