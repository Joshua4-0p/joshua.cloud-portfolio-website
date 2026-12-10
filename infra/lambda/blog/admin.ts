import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient, GetCommand, PutCommand, UpdateCommand, DeleteCommand, QueryCommand, type QueryCommandInput,
  TransactWriteCommand, BatchWriteCommand, BatchGetCommand,
} from '@aws-sdk/lib-dynamodb';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { AmplifyClient, StartJobCommand, ListJobsCommand } from '@aws-sdk/client-amplify';
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import { json, parseJson, claims, isAdmin, routeKey } from './http';
import { art, slugKey, seriesKey, statsKey, catKey, tagKey, newId } from './keys';
import type { AdminRoute } from './admin-routes';
import { LIMITS, slugify, readingMinutes, validateForPublish } from '../../../web/src/lib/blog/rules';
import type { ArticleFields, AdminArticle, Stats, Series, Category, Tag } from '../../../web/src/lib/blog/types';

export interface AdminDeps {
  ddb: DynamoDBDocumentClient;
  amplify: AmplifyClient;
  tableName: string;
  appId: string;
  branch: string;
  mediaHost: string;
  s3: S3Client;
  bucket: string;
  fetch?: typeof fetch;
  enqueue?: (articleId: string) => Promise<void>;
  now?: () => number;
}

type Item = Record<string, any>;
type Res = APIGatewayProxyResultV2;
interface Ctx { e: APIGatewayProxyEventV2; body: Item; id: string; slug: string; sub: string }

export const MAX_BODY = 256 * 1024;
const STATUSES = ['draft', 'published', 'unlisted'] as const;
const PARAM_RE = /^[A-Za-z0-9_-]{1,90}$/; // slugs: slugify caps at 80, plus a "-n" suffix
const SLUG_RE = /^[a-z0-9-]{1,60}$/;
const SEED_CATEGORIES: [string, string][] = [
  ['cloud-computing', 'Cloud Computing'], ['devops', 'DevOps'], ['networking', 'Networking'],
  ['ai', 'Artificial Intelligence (AI)'], ['containers', 'Containers'], ['cybersecurity', 'Cybersecurity'],
  ['software-development', 'Software Development'],
];
const FIELD_KEYS = ['title', 'description', 'body', 'coverImage', 'categories', 'tags', 'seriesId', 'seriesPosition'] as const;
const IMAGE_TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
const IMPORT_TIMEOUT_MS = 5000;
const MAX_REDIRECTS = 3;
const ZERO: Stats = { views: 0, readers: 0, likes: 0, comments: 0 };

const err = (status: number, error: string, extra: Item = {}) => json(status, { error, ...extra });
const bad = () => err(400, 'invalid');
const notFound = () => err(404, 'not_found');
const conflict = (extra: Item = {}) => err(409, 'conflict', extra);
const noContent = (): Res => ({ statusCode: 204 });
const pad = (n: number) => String(n).padStart(4, '0');
const isName = (e: unknown, name: string) => (e as Error | undefined)?.name === name;
const isStr = (v: unknown): v is string => typeof v === 'string';
const isStrArr = (v: unknown): v is string[] => Array.isArray(v) && v.length <= 20 && v.every(isStr);
const okName = (v: unknown, max = 120): v is string => isStr(v) && v.trim().length > 0 && v.length <= max;
const okDate = (v: unknown) => v === undefined || v === null || (isStr(v) && v.length <= 40 && !Number.isNaN(Date.parse(v)));

/** Article fields from a request; `partial` fills missing ones with empty defaults (create). null = wrong shape. */
export function cleanFields(x: unknown, partial: boolean): ArticleFields | null {
  if (x === undefined && partial) x = {};
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
  const f: Item = { ...(partial ? { title: '', description: '', body: '', categories: [], tags: [] } : {}), ...x };
  const { title, description, body, categories, tags, coverImage, seriesId, seriesPosition } = f;
  if (!isStr(title) || !isStr(description) || !isStr(body) || !isStrArr(categories) || !isStrArr(tags)) return null;
  if (Buffer.byteLength(body) > LIMITS.bodyBytes) return null; // else autosave dies on DynamoDB's item size limit
  if (title.length > LIMITS.titleChars || description.length > LIMITS.descriptionChars) return null;
  const out: ArticleFields = { title, description, body, categories, tags };
  if (coverImage != null && coverImage !== '') { if (!isStr(coverImage)) return null; out.coverImage = coverImage; }
  if (seriesId != null && seriesId !== '') { if (!isStr(seriesId)) return null; out.seriesId = seriesId; }
  if (seriesPosition != null) {
    if (!Number.isInteger(seriesPosition) || seriesPosition < 1) return null;
    out.seriesPosition = seriesPosition;
  }
  return out;
}

/** A draft without an explicit series position does not count as a change against the published position. */
const differs = (d: Item, p: Item | undefined) => !p || FIELD_KEYS.some((k) =>
  !(k === 'seriesPosition' && d[k] === undefined) && JSON.stringify(d[k]) !== JSON.stringify(p[k]));

export function toAdmin(i: Item, stats?: Stats): AdminArticle {
  return {
    id: i.id, slug: i.slug ?? '', status: i.status, version: i.version, draft: i.draft, published: i.published,
    publishedAt: i.publishedAt, originallyPublishedAt: i.originallyPublishedAt, updatedAt: i.updatedAt, stats,
    hasUnpublishedChanges: i.status === 'published' && differs(i.draft, i.published),
  };
}
const toSeries = (i: Item): Series => ({ id: i.id, slug: i.slug, name: i.name, description: i.description });
const toCategory = (i: Item): Category => ({ slug: i.slug, name: i.name, order: i.order });
const toTag = (i: Item): Tag => ({ slug: i.slug, name: i.name, count: i.count ?? 0 });

export function makeAdminHandler({ ddb, amplify, tableName: TableName, appId, branch, mediaHost, s3, bucket, fetch: doFetch = fetch, enqueue, now = Date.now }: AdminDeps) {
  const iso = () => new Date(now()).toISOString();

  // ---- data helpers ----
  const get = async (Key: Item) => (await ddb.send(new GetCommand({ TableName, Key, ConsistentRead: true }))).Item;
  const getArticle = (id: string) => get(art(id));
  async function queryAll(input: Omit<QueryCommandInput, 'TableName'>): Promise<Item[]> {
    const items: Item[] = [];
    let ExclusiveStartKey: Item | undefined;
    do {
      const r = await ddb.send(new QueryCommand({ TableName, ...input, ExclusiveStartKey }));
      items.push(...(r.Items ?? []));
      ExclusiveStartKey = r.LastEvaluatedKey;
    } while (ExclusiveStartKey);
    return items;
  }
  const gsi = (n: 1 | 2, k: string) => queryAll({
    IndexName: `GSI${n}`, KeyConditionExpression: '#k = :k',
    ExpressionAttributeNames: { '#k': `gsi${n}pk` }, ExpressionAttributeValues: { ':k': k },
  });
  const taxo = (prefix: 'CAT#' | 'TAG#') => queryAll({
    KeyConditionExpression: 'pk = :pk AND begins_with(sk, :sk)',
    ExpressionAttributeValues: { ':pk': 'TAXO', ':sk': prefix }, ConsistentRead: true,
  });
  const allArticles = async (statuses: readonly string[] = STATUSES) =>
    (await Promise.all(statuses.map((s) => gsi(1, `STATUS#${s}`)))).flat();
  async function statsFor(ids: string[]): Promise<Map<string, Stats>> {
    const out = new Map<string, Stats>();
    // ponytail: UnprocessedKeys ignored (display-only counts); retry them if lists ever get large.
    for (let i = 0; i < ids.length; i += 100) {
      const r = await ddb.send(new BatchGetCommand({ RequestItems: { [TableName]: { Keys: ids.slice(i, i + 100).map(statsKey) } } }));
      for (const s of r.Responses?.[TableName] ?? []) {
        out.set(String(s.pk).slice(4), { views: s.views ?? 0, readers: s.readers ?? 0, likes: s.likes ?? 0, comments: s.comments ?? 0 });
      }
    }
    return out;
  }
  const startJob = async () => (await amplify.send(new StartJobCommand({ appId, branchName: branch, jobType: 'RELEASE' }))).jobSummary?.jobId;
  const tagOps = (before: string[], after: string[]) => {
    const b = new Set(before), a = new Set(after);
    const deltas: [string, number][] = [...[...a].filter((t) => !b.has(t)).map((t): [string, number] => [t, 1]),
      ...[...b].filter((t) => !a.has(t)).map((t): [string, number] => [t, -1])];
    return deltas.map(([t, d]) => ({
      Update: {
        TableName, Key: tagKey(t),
        UpdateExpression: 'SET #n = if_not_exists(#n, :n), #s = :n ADD #c :d',
        ExpressionAttributeNames: { '#n': 'name', '#s': 'slug', '#c': 'count' },
        ExpressionAttributeValues: { ':n': t, ':d': d },
      },
    }));
  };
  /** Conditional put on SLUG#; a lock already held by this article (an earlier failed publish) is reused. */
  async function lockSlug(base: string, id: string): Promise<string> {
    for (let n = 1; n <= 50; n++) {
      const slug = n === 1 ? base : `${base}-${n}`;
      try {
        await ddb.send(new PutCommand({
          TableName, Item: { ...slugKey(slug), slug, articleId: id },
          ConditionExpression: 'attribute_not_exists(pk) OR articleId = :id', ExpressionAttributeValues: { ':id': id },
        }));
        return slug;
      } catch (e) { if (!isName(e, 'ConditionalCheckFailedException')) throw e; }
    }
    throw new Error(`no free slug for ${base}`);
  }

  // ---- articles ----
  async function listArticles({ e }: Ctx) {
    const status = e.queryStringParameters?.status;
    if (status && !(STATUSES as readonly string[]).includes(status)) return bad();
    const items = await allArticles(status ? [status] : STATUSES);
    items.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    const stats = items.length ? await statsFor(items.map((i) => i.id)) : new Map();
    return json(200, { items: items.map((i) => toAdmin(i, stats.get(i.id) ?? ZERO)) });
  }

  async function createArticle({ body, sub }: Ctx) {
    const fields = cleanFields(body.fields, true);
    const opa = body.originallyPublishedAt;
    if (!fields || !okDate(opa)) return bad();
    const id = newId(now()), ts = iso();
    const item: Item = {
      ...art(id), id, status: 'draft', authorSub: sub, version: 1, createdAt: ts, updatedAt: ts,
      draft: { ...fields, savedAt: ts }, gsi1pk: 'STATUS#draft', gsi1sk: ts, ...(opa ? { originallyPublishedAt: opa } : {}),
    };
    await ddb.send(new PutCommand({ TableName, Item: item, ConditionExpression: 'attribute_not_exists(pk)' }));
    return json(201, toAdmin(item));
  }

  async function getOne({ id }: Ctx) {
    const item = await getArticle(id);
    return item ? json(200, toAdmin(item), { etag: `"${item.version}"` }) : notFound();
  }

  async function saveDraft({ e, body, id }: Ctx) {
    const ifMatch = e.headers?.['if-match'];
    if (!ifMatch) return err(428, 'invalid');
    const m = /^(?:W\/)?"?(\d+)"?$/.exec(ifMatch.trim());
    const fields = cleanFields(body.fields, false);
    const opa = body.originallyPublishedAt;
    if (!m || !fields || !okDate(opa)) return bad();
    const expected = Number(m[1]);
    const cur = await getArticle(id);
    if (!cur) return notFound();
    if (cur.version !== expected) return conflict({ current: toAdmin(cur) });

    const ts = iso();
    const names: Item = { '#d': 'draft', '#v': 'version', '#u': 'updatedAt' };
    const values: Item = { ':d': { ...fields, savedAt: ts }, ':v': expected + 1, ':old': expected, ':u': ts };
    let expr = 'SET #d = :d, #v = :v, #u = :u';
    if (opa !== undefined) {
      names['#o'] = 'originallyPublishedAt';
      if (opa === null) expr += ' REMOVE #o';
      else { values[':o'] = opa; expr = expr.replace('SET ', 'SET #o = :o, '); }
    }
    try {
      await ddb.send(new UpdateCommand({
        TableName, Key: art(id), UpdateExpression: expr, ConditionExpression: '#v = :old',
        ExpressionAttributeNames: names, ExpressionAttributeValues: values,
      }));
    } catch (x) {
      if (!isName(x, 'ConditionalCheckFailedException')) throw x;
      const latest = await getArticle(id);
      return latest ? conflict({ current: toAdmin(latest) }) : notFound();
    }
    return json(200, { version: expected + 1, savedAt: ts });
  }

  async function deleteArticle({ id }: Ctx) {
    const cur = await getArticle(id);
    if (!cur) return notFound();
    if (cur.publishedAt || cur.published || cur.status !== 'draft') return conflict();
    try {
      await ddb.send(new DeleteCommand({ TableName, Key: art(id), ConditionExpression: 'attribute_not_exists(publishedAt)' }));
    } catch (x) { if (isName(x, 'ConditionalCheckFailedException')) return conflict(); throw x; }
    return noContent();
  }

  // ---- publishing ----
  async function publish({ body, id }: Ctx) {
    const cur = await getArticle(id);
    if (!cur) return notFound();
    const { savedAt: _s, seriesPosition: draftPos, ...fields } = cur.draft as ArticleFields & { savedAt: string };
    const checked = validateForPublish({ ...fields, seriesPosition: draftPos }, mediaHost);
    const errors = checked.ok ? [] : [...checked.errors];
    const [cats, series] = await Promise.all([taxo('CAT#'), fields.seriesId ? get(seriesKey(fields.seriesId)) : undefined]);
    const known = new Set(cats.map((c) => c.slug));
    for (const c of fields.categories) if (!known.has(c)) errors.push(`Unknown category "${c}".`);
    if (fields.seriesId && !series) errors.push('Series not found.');
    if (errors.length) return json(400, { error: 'invalid', errors });

    const slug: string = cur.slug || await lockSlug(slugify(fields.title) || 'article', id);

    // Series position: explicit draft position, else the one it already holds, else last; never a taken one.
    let pos: number | undefined;
    if (fields.seriesId) {
      const taken = new Set((await gsi(2, `SERIES#${fields.seriesId}`)).filter((p) => p.id !== id).map((p) => Number(p.gsi2sk)));
      pos = draftPos ?? (cur.published?.seriesId === fields.seriesId ? cur.published.seriesPosition : undefined);
      if (!pos || taken.has(pos)) pos = Math.max(0, ...taken) + 1;
    }
    // ponytail: two concurrent publishes into one series could pick the same position; single admin, fix with Reorder.

    const ts = iso();
    const pubAt = cur.publishedAt ?? ts;
    const published = { ...fields, ...(pos ? { seriesPosition: pos } : {}), readingMinutes: readingMinutes(fields.body) };
    const values: Item = {
      ':p': published, ':s': 'published', ':u': ts, ':pa': pubAt, ':slug': slug, ':g1': 'STATUS#published',
      ':v': cur.version, ':prev': cur.status,
    };
    // lastPublishedAt moves on every publish (updatedAt also moves on autosave): the export's "Updated" date.
    let expr = 'SET #p = :p, #s = :s, #u = :u, lastPublishedAt = :u, #pa = :pa, #slug = :slug, gsi1pk = :g1, gsi1sk = :pa';
    if (pos) { expr += ', gsi2pk = :g2, gsi2sk = :g2s'; values[':g2'] = `SERIES#${fields.seriesId}`; values[':g2s'] = pad(pos); }
    else expr += ' REMOVE gsi2pk, gsi2sk';
    const before = cur.status === 'published' ? cur.published?.tags ?? [] : [];
    try {
      await ddb.send(new TransactWriteCommand({
        TransactItems: [{
          Update: {
            TableName, Key: art(id), UpdateExpression: expr, ConditionExpression: '#v = :v AND #s = :prev',
            ExpressionAttributeNames: { '#p': 'published', '#s': 'status', '#u': 'updatedAt', '#pa': 'publishedAt', '#slug': 'slug', '#v': 'version' },
            ExpressionAttributeValues: values,
          },
        }, ...tagOps(before, fields.tags)],
      }));
    } catch (x) { if (isName(x, 'TransactionCanceledException')) return conflict(); throw x; }

    const jobId = await startJob();
    if (body.notify === true && !cur.notifiedAt && enqueue) await enqueue(id);
    return json(200, { status: 'published', slug, jobId });
  }

  async function unpublish({ id }: Ctx) {
    const cur = await getArticle(id);
    if (!cur) return notFound();
    if (cur.status === 'draft') return conflict();
    if (cur.status === 'published') {
      const ts = iso();
      try {
        await ddb.send(new TransactWriteCommand({
          TransactItems: [{
            Update: {
              TableName, Key: art(id),
              UpdateExpression: 'SET #s = :s, #u = :u, gsi1pk = :g1, gsi1sk = :u REMOVE gsi2pk, gsi2sk',
              ConditionExpression: '#s = :pub',
              ExpressionAttributeNames: { '#s': 'status', '#u': 'updatedAt' },
              ExpressionAttributeValues: { ':s': 'unlisted', ':u': ts, ':g1': 'STATUS#unlisted', ':pub': 'published' },
            },
          }, ...tagOps(cur.published?.tags ?? [], [])],
        }));
      } catch (x) { if (isName(x, 'TransactionCanceledException')) return conflict(); throw x; }
    }
    // already unlisted: just rebuild (safe retry)
    return json(200, { status: 'unlisted', jobId: await startJob() });
  }

  async function build() {
    const r = await amplify.send(new ListJobsCommand({ appId, branchName: branch, maxResults: 1 }));
    const j = r.jobSummaries?.[0];
    if (!j) return json(200, { status: 'NONE' });
    const map: Record<string, string> = {
      CREATED: 'PENDING', PENDING: 'PENDING', PROVISIONING: 'PENDING', RUNNING: 'RUNNING',
      SUCCEED: 'SUCCEED', FAILED: 'FAILED', CANCELLING: 'FAILED', CANCELLED: 'FAILED',
    };
    return json(200, { status: map[j.status ?? ''] ?? 'RUNNING', jobId: j.jobId, startedAt: j.startTime?.toISOString() });
  }

  // ---- series ----
  async function listSeries() {
    return json(200, { items: (await gsi(1, 'SERIES')).map(toSeries) });
  }

  async function createSeries({ body }: Ctx) {
    const { name, description } = body;
    if (!okName(name, LIMITS.titleChars) || !(description == null || description === '' || okName(description, 1000))) return bad();
    const slugs = new Set((await gsi(1, 'SERIES')).map((s) => s.slug));
    const base = slugify(name) || 'series';
    let slug = base;
    for (let n = 2; slugs.has(slug); n++) slug = `${base}-${n}`;
    const id = newId(now());
    const item: Item = {
      ...seriesKey(id), id, slug, name: name.trim(), ...(description ? { description } : {}),
      gsi1pk: 'SERIES', gsi1sk: name.trim().toLowerCase(),
    };
    await ddb.send(new PutCommand({ TableName, Item: item, ConditionExpression: 'attribute_not_exists(pk)' }));
    return json(201, toSeries(item));
  }

  async function updateSeries({ body, id }: Ctx) {
    const { name, description } = body;
    if (!okName(name, LIMITS.titleChars) || !(description == null || description === '' || okName(description, 1000))) return bad();
    const values: Item = { ':n': name.trim(), ':k': name.trim().toLowerCase() };
    let expr = 'SET #n = :n, gsi1sk = :k';
    if (description) { expr += ', description = :d'; values[':d'] = description; } else expr += ' REMOVE description';
    try {
      const r = await ddb.send(new UpdateCommand({
        TableName, Key: seriesKey(id), UpdateExpression: expr, ConditionExpression: 'attribute_exists(pk)',
        ExpressionAttributeNames: { '#n': 'name' }, ExpressionAttributeValues: values, ReturnValues: 'ALL_NEW',
      }));
      return json(200, toSeries(r.Attributes ?? {}));
    } catch (x) { if (isName(x, 'ConditionalCheckFailedException')) return notFound(); throw x; }
  }

  async function deleteSeries({ id }: Ctx) {
    const inUse = (await gsi(2, `SERIES#${id}`)).length;
    if (inUse) return conflict({ inUse });
    try {
      await ddb.send(new DeleteCommand({ TableName, Key: seriesKey(id), ConditionExpression: 'attribute_exists(pk)' }));
    } catch (x) { if (isName(x, 'ConditionalCheckFailedException')) return notFound(); throw x; }
    return noContent();
  }

  async function reorderSeries({ body, id }: Ctx) {
    const ids = body.articleIds;
    if (!isStrArr(ids) || !ids.length || new Set(ids).size !== ids.length) return bad();
    const parts = new Set((await gsi(2, `SERIES#${id}`)).map((p) => p.id));
    if (parts.size !== ids.length || !ids.every((a) => parts.has(a))) return bad();
    try {
      await ddb.send(new TransactWriteCommand({
        TransactItems: ids.map((aid, i) => ({
          Update: {
            TableName, Key: art(aid),
            UpdateExpression: 'SET #p.#sp = :n, gsi2sk = :sk',
            ConditionExpression: '#p.#sid = :sid AND #s = :pub',
            ExpressionAttributeNames: { '#p': 'published', '#sp': 'seriesPosition', '#sid': 'seriesId', '#s': 'status' },
            ExpressionAttributeValues: { ':n': i + 1, ':sk': pad(i + 1), ':sid': id, ':pub': 'published' },
          },
        })),
      }));
    } catch (x) { if (isName(x, 'TransactionCanceledException')) return conflict(); throw x; }
    return json(200, { articleIds: ids });
  }

  // ---- taxonomy ----
  async function listCategories() {
    let items = await taxo('CAT#');
    if (!items.length) {
      // ponytail: seeds again if every category is deleted; an article needs one, so that should not happen.
      items = SEED_CATEGORIES.map(([slug, name], i) => ({ ...catKey(slug), slug, name, order: i + 1 }));
      await ddb.send(new BatchWriteCommand({ RequestItems: { [TableName]: items.map((Item) => ({ PutRequest: { Item } })) } }));
    }
    return json(200, { items: items.map(toCategory).sort((a, b) => a.order - b.order) });
  }

  async function createCategory({ body }: Ctx) {
    const { name } = body;
    if (!okName(name, 60)) return bad();
    const slug = body.slug ?? slugify(name);
    if (!isStr(slug) || !SLUG_RE.test(slug)) return bad();
    const order = Math.max(0, ...(await taxo('CAT#')).map((c) => Number(c.order) || 0)) + 1;
    const item = { ...catKey(slug), slug, name: name.trim(), order };
    try {
      await ddb.send(new PutCommand({ TableName, Item: item, ConditionExpression: 'attribute_not_exists(pk)' }));
    } catch (x) { if (isName(x, 'ConditionalCheckFailedException')) return conflict(); throw x; }
    return json(201, toCategory(item));
  }

  async function updateCategory({ body, slug }: Ctx) {
    const { name, order } = body;
    if ((name !== undefined && !okName(name, 60)) || (order !== undefined && !Number.isInteger(order)) || (name ?? order) === undefined) return bad();
    const sets: string[] = [], values: Item = {};
    if (name !== undefined) { sets.push('#n = :n'); values[':n'] = name.trim(); }
    if (order !== undefined) { sets.push('#o = :o'); values[':o'] = order; }
    try {
      const r = await ddb.send(new UpdateCommand({
        TableName, Key: catKey(slug), UpdateExpression: `SET ${sets.join(', ')}`, ConditionExpression: 'attribute_exists(pk)',
        ExpressionAttributeNames: { ...(name !== undefined ? { '#n': 'name' } : {}), ...(order !== undefined ? { '#o': 'order' } : {}) },
        ExpressionAttributeValues: values, ReturnValues: 'ALL_NEW',
      }));
      return json(200, toCategory(r.Attributes ?? {}));
    } catch (x) { if (isName(x, 'ConditionalCheckFailedException')) return notFound(); throw x; }
  }

  async function deleteCategory({ slug }: Ctx) {
    // ponytail: reads every article (3 GSI queries); keep per-category counts if the archive grows past a few hundred.
    const inUse = (await allArticles()).filter((a) =>
      a.draft?.categories?.includes(slug) || a.published?.categories?.includes(slug)).length;
    if (inUse) return conflict({ inUse });
    try {
      await ddb.send(new DeleteCommand({ TableName, Key: catKey(slug), ConditionExpression: 'attribute_exists(pk)' }));
    } catch (x) { if (isName(x, 'ConditionalCheckFailedException')) return notFound(); throw x; }
    return noContent();
  }

  async function listTags() {
    return json(200, { items: (await taxo('TAG#')).map(toTag).sort((a, b) => b.count - a.count || a.slug.localeCompare(b.slug)) });
  }

  async function deleteTag({ slug }: Ctx) {
    const tag = await get(tagKey(slug));
    if (!tag) return notFound();
    if ((tag.count ?? 0) > 0) return conflict({ inUse: tag.count });
    try {
      await ddb.send(new DeleteCommand({
        TableName, Key: tagKey(slug), ConditionExpression: 'attribute_not_exists(#c) OR #c < :one',
        ExpressionAttributeNames: { '#c': 'count' }, ExpressionAttributeValues: { ':one': 1 },
      }));
    } catch (x) { if (isName(x, 'ConditionalCheckFailedException')) return conflict(); throw x; }
    return noContent();
  }

  // ---- images ----
  const imageItem = (articleId: string, key: string, bytes: number, contentType: string) => ddb.send(new PutCommand({
    TableName, Item: { pk: `ART#${articleId}`, sk: `IMG#${key}`, s3Key: key, url: `https://${mediaHost}/${key}`, bytes, contentType, uploadedAt: iso() },
  }));

  async function uploadUrl({ body }: Ctx) {
    const { articleId, contentType, bytes } = body;
    const ext = isStr(contentType) ? IMAGE_TYPES[contentType] : undefined;
    if (!isStr(articleId) || !PARAM_RE.test(articleId) || !ext || !Number.isInteger(bytes) || bytes < 1 || bytes > LIMITS.imageBytes) return bad();
    if (!await getArticle(articleId)) return notFound();
    const key = `articles/${articleId}/${newId(now())}.${ext}`;
    const post = await createPresignedPost(s3, {
      Bucket: bucket, Key: key, Expires: 300,
      Fields: { 'Content-Type': contentType },
      Conditions: [['content-length-range', 1, LIMITS.imageBytes], ['eq', '$Content-Type', contentType]],
    });
    await imageItem(articleId, key, bytes, contentType);
    return json(200, { url: post.url, fields: post.fields, publicUrl: `https://${mediaHost}/${key}`, key });
  }

  /** https, and a hostname rather than an IP literal or localhost. null = not allowed. */
  const okImportUrl = (raw: string, base?: string): URL | null => {
    let u: URL;
    try { u = new URL(raw, base); } catch { return null; }
    const h = u.hostname;
    if (u.protocol !== 'https:' || h === 'localhost' || h.endsWith('.localhost') || h.startsWith('[') || /^[\d.]+$/.test(h)) return null;
    // ponytail: no DNS check, so a public name resolving to a private IP passes; Lambda sits outside the VPC, so nothing internal to reach.
    return u;
  };

  /** Follows up to MAX_REDIRECTS hops, re-checking each; returns the image bytes or null. */
  async function fetchImage(start: string): Promise<{ data: Buffer; contentType: string } | null> {
    const signal = AbortSignal.timeout(IMPORT_TIMEOUT_MS);
    let u = okImportUrl(start);
    for (let hop = 0; u && hop <= MAX_REDIRECTS; hop++) {
      const res = await doFetch(u, { redirect: 'manual', signal });
      const loc = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && loc) { await res.body?.cancel(); u = okImportUrl(loc, u.href); continue; }
      const contentType = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
      if (!res.ok || !IMAGE_TYPES[contentType] || !res.body) { await res.body?.cancel(); return null; }
      const chunks: Uint8Array[] = [];
      let total = 0;
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > LIMITS.imageBytes) { await reader.cancel(); return null; }
        chunks.push(value);
      }
      return total ? { data: Buffer.concat(chunks), contentType } : null;
    }
    return null;
  }

  async function importImage({ body }: Ctx) {
    const { articleId, url } = body;
    if (!isStr(articleId) || !PARAM_RE.test(articleId) || !isStr(url) || url.length > 2000 || !okImportUrl(url)) return bad();
    if (!await getArticle(articleId)) return notFound();
    let img: Awaited<ReturnType<typeof fetchImage>>;
    try { img = await fetchImage(url); } catch { return bad(); } // timeout, DNS or TLS failure
    if (!img) return bad();
    const key = `articles/${articleId}/${newId(now())}.${IMAGE_TYPES[img.contentType]}`;
    await s3.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: img.data, ContentType: img.contentType, CacheControl: 'public, max-age=31536000, immutable' }));
    await imageItem(articleId, key, img.data.length, img.contentType);
    return json(200, { publicUrl: `https://${mediaHost}/${key}`, key });
  }

  const routes: Record<AdminRoute, (c: Ctx) => Promise<Res>> = {
    'GET /admin/articles': listArticles,
    'POST /admin/articles': createArticle,
    'GET /admin/articles/{id}': getOne,
    'PUT /admin/articles/{id}': saveDraft,
    'DELETE /admin/articles/{id}': deleteArticle,
    'POST /admin/articles/{id}/publish': publish,
    'POST /admin/articles/{id}/unpublish': unpublish,
    'GET /admin/build': build,
    'GET /admin/series': listSeries,
    'POST /admin/series': createSeries,
    'PUT /admin/series/{id}': updateSeries,
    'DELETE /admin/series/{id}': deleteSeries,
    'PUT /admin/series/{id}/order': reorderSeries,
    'GET /admin/categories': listCategories,
    'POST /admin/categories': createCategory,
    'PUT /admin/categories/{slug}': updateCategory,
    'DELETE /admin/categories/{slug}': deleteCategory,
    'GET /admin/tags': listTags,
    'DELETE /admin/tags/{slug}': deleteTag,
    'POST /admin/images/upload-url': uploadUrl,
    'POST /admin/images/import': importImage,
  };

  return async (e: APIGatewayProxyEventV2): Promise<Res> => {
    try {
      const c = claims(e);
      if (!c) return err(401, 'unauthorized');
      if (!isAdmin(c)) return err(403, 'forbidden');
      const route = routes[routeKey(e) as AdminRoute];
      if (!route) return notFound();

      const raw = e.body ?? '';
      const tooBig = e.isBase64Encoded ? raw.length > Math.ceil(MAX_BODY / 3) * 4 : Buffer.byteLength(raw) > MAX_BODY;
      if (tooBig) return err(413, 'invalid');
      const body = raw ? parseJson<Item>(e, MAX_BODY) : {};
      if (!body || typeof body !== 'object' || Array.isArray(body)) return bad();

      const { id = '', slug = '' } = e.pathParameters ?? {};
      if ((e.pathParameters?.id !== undefined && !PARAM_RE.test(id)) || (e.pathParameters?.slug !== undefined && !PARAM_RE.test(slug))) return bad();
      return await route({ e, body, id, slug, sub: c.sub });
    } catch (x) {
      console.error(x);
      return err(500, 'internal');
    }
  };
}

export const handler = makeAdminHandler({
  ddb: DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } }),
  amplify: new AmplifyClient({}),
  tableName: process.env.TABLE_NAME!,
  appId: process.env.APP_ID!,
  branch: process.env.BRANCH ?? 'main',
  mediaHost: process.env.MEDIA_HOST!,
  s3: new S3Client({}),
  bucket: process.env.MEDIA_BUCKET!,
});
