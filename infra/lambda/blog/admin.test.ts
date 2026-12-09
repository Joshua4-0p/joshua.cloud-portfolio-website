import { describe, it, expect, beforeEach, vi } from 'vitest';
import { mockClient } from 'aws-sdk-client-mock';
import { DynamoDBClient, ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient, GetCommand, PutCommand, UpdateCommand, DeleteCommand, QueryCommand,
  TransactWriteCommand, BatchWriteCommand, BatchGetCommand,
} from '@aws-sdk/lib-dynamodb';
import { AmplifyClient, StartJobCommand, ListJobsCommand } from '@aws-sdk/client-amplify';
import { makeAdminHandler } from './admin';
import { ADMIN_ROUTES } from './admin-routes';
import { validateForPublish } from '../../../web/src/lib/blog/rules';

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const amplify = new AmplifyClient({});
const ddbMock = mockClient(ddb);
const ampMock = mockClient(amplify);
const MEDIA = 'media.example.net';
const NOW = Date.UTC(2026, 11, 9, 12, 0, 0);
const TS = new Date(NOW).toISOString();
const enqueue = vi.fn(async (_id: string) => {});
const handler = makeAdminHandler({
  ddb, amplify, tableName: 'T', appId: 'app1', branch: 'main', mediaHost: MEDIA, enqueue, now: () => NOW,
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
  ddbMock.reset(); ampMock.reset(); enqueue.mockClear();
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
