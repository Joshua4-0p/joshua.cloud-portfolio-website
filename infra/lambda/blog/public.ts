import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { SSMClient, GetParameterCommand } from '@aws-sdk/client-ssm';
import { DynamoDBDocumentClient, GetCommand, QueryCommand, BatchGetCommand, PutCommand, UpdateCommand, type QueryCommandInput } from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import { json, parseJson, routeKey } from './http';
import { art, slugKey, seriesKey, statsKey, userKey, hashVisitor, ID_RE } from './keys';
import { isLive, toPublicProfile, toComment } from './dto';
import { hit } from './ratelimit';
import type { BlogExport, PublicArticle, Series, Category, Tag, Stats } from '../../../web/src/lib/blog/types';

export { toPublicProfile };

export interface PublicDeps {
  ddb: DynamoDBDocumentClient;
  tableName: string;
  /** Visitor-hash salt (SSM SecureString in production). Rejects when unreadable: the view route then fails, never hashing with ''. */
  getSalt: () => Promise<string>;
  now?: () => number;
}

type Item = Record<string, any>;
type Res = APIGatewayProxyResultV2;

const SLUG_RE = /^[a-z0-9-]{1,90}$/; // slugify caps at 80, lockSlug may add "-50"
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VIEW_TTL_S = 1800;
const LIKERS_PAGE = 50;
const THREADS_PAGE = 10;
const VIEWS_PER_IP = 60, VIEW_WINDOW_S = 600; // per salted IP hash (ruling R7-10)
const isLikeSk = (sk: string) => sk.startsWith('LIKE#') && UUID_RE.test(sk.slice(5));
// CMT#<rootCreatedAt>#<rootId> then the path (root … this comment): 2–4 createdAt#id pairs in all
const PAIR = String.raw`#\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z#[0-9A-Z]{26}`;
const CMT_SK_RE = new RegExp(`^CMT${PAIR}(?:${PAIR}){1,3}$`);
const isCmtSk = (sk: string) => CMT_SK_RE.test(sk);

/** A cursor back to its key, or undefined unless it is exactly { pk: ART#<id>, sk } with an sk `skOk` accepts. */
function readCursor(raw: string, id: string, skOk: (sk: string) => boolean): Item | undefined {
  if (!raw || raw.length > 512 || !/^[A-Za-z0-9_-]+$/.test(raw)) return undefined;
  try {
    const k = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    const ok = k && typeof k === 'object' && !Array.isArray(k) && Object.keys(k).length === 2 && k.pk === `ART#${id}`
      && typeof k.sk === 'string' && skOk(k.sk);
    return ok ? { pk: k.pk, sk: k.sk } : undefined;
  } catch {
    return undefined;
  }
}
const writeCursor = (k: Item) => Buffer.from(JSON.stringify({ pk: k.pk, sk: k.sk })).toString('base64url');
const err = (status: number, error: string) => json(status, { error });
const notFound = () => err(404, 'not_found');

function toPublic(i: Item, series: Map<string, Item>): PublicArticle {
  const p = i.published;
  const s = p.seriesId ? series.get(p.seriesId) : undefined;
  return {
    id: i.id, slug: i.slug, title: p.title, description: p.description, body: p.body,
    ...(p.coverImage ? { coverImage: p.coverImage } : {}),
    categories: p.categories ?? [], tags: p.tags ?? [],
    ...(s && p.seriesPosition ? { series: { id: s.id, slug: s.slug, name: s.name, position: p.seriesPosition } } : {}),
    date: i.originallyPublishedAt ?? i.publishedAt,
    // Only an update after the first publish counts; the item's updatedAt also moves on draft autosave.
    ...(i.lastPublishedAt > i.publishedAt ? { updatedAt: i.lastPublishedAt } : {}),
    readingMinutes: p.readingMinutes ?? 1,
  };
}

export function makePublicHandler({ ddb, tableName: TableName, getSalt, now = Date.now }: PublicDeps) {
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

  /** Strongly-consistent BatchGet, 100 keys per call, retrying UnprocessedKeys. */
  async function batchGet(keys: Item[]): Promise<Item[]> {
    const out: Item[] = [];
    for (let i = 0; i < keys.length; i += 100) {
      let Keys: Item[] | undefined = keys.slice(i, i + 100);
      for (let attempt = 0; Keys?.length; attempt++) {
        if (attempt > 5) throw new Error('BatchGet: unprocessed keys after retries');
        if (attempt) await new Promise((r) => setTimeout(r, 50 * 2 ** attempt));
        const r = await ddb.send(new BatchGetCommand({ RequestItems: { [TableName]: { Keys, ConsistentRead: true } } }));
        out.push(...(r.Responses?.[TableName] ?? []));
        Keys = r.UnprocessedKeys?.[TableName]?.Keys as Item[] | undefined;
      }
    }
    return out;
  }

  const get = async (Key: Item) => (await ddb.send(new GetCommand({ TableName, Key, ConsistentRead: true }))).Item;

  /**
   * GSI1 lists candidate ids (eventually consistent); the base items are then re-read with ConsistentRead, so a
   * status or content change is always seen and anything no longer `published` is dropped. A GSI lags by well under a
   * second, while an Amplify build starts this fetch tens of seconds after the publish that triggered it.
   */
  // ponytail: the export is one Lambda response (6 MB payload limit); page it when total article bodies approach ~5 MB.
  async function exportAll(): Promise<Res> {
    const ids = [...new Set((await queryAll({
      IndexName: 'GSI1', KeyConditionExpression: '#k = :k',
      ExpressionAttributeNames: { '#k': 'gsi1pk' }, ExpressionAttributeValues: { ':k': 'STATUS#published' },
      ProjectionExpression: 'id',
    })).map((i) => i.id as string))];
    const [items, taxo] = await Promise.all([
      batchGet(ids.map(art)),
      queryAll({ KeyConditionExpression: 'pk = :pk', ExpressionAttributeValues: { ':pk': 'TAXO' }, ConsistentRead: true }),
    ]);
    const live = items.filter(isLive);
    const seriesIds = [...new Set(live.map((i) => i.published.seriesId).filter(Boolean) as string[])];
    const seriesItems = await batchGet(seriesIds.map(seriesKey));
    const seriesById = new Map(seriesItems.map((s) => [s.id as string, s]));

    const articles = live.map((i) => toPublic(i, seriesById)).sort((a, b) => b.date.localeCompare(a.date));
    const series: Series[] = seriesItems.map((s) => ({ id: s.id, slug: s.slug, name: s.name, ...(s.description ? { description: s.description } : {}) }));
    const categories: Category[] = taxo.filter((t) => String(t.sk).startsWith('CAT#'))
      .map((t) => ({ slug: t.slug, name: t.name, order: t.order })).sort((a, b) => a.order - b.order);
    const tags: Tag[] = taxo.filter((t) => String(t.sk).startsWith('TAG#') && (t.count ?? 0) > 0)
      .map((t) => ({ slug: t.slug, name: t.name, count: t.count })).sort((a, b) => b.count - a.count || a.slug.localeCompare(b.slug));
    const body: BlogExport = { articles, series, categories, tags };
    return json(200, body, { 'cache-control': 'no-store' });
  }

  async function articleStats(e: APIGatewayProxyEventV2): Promise<Res> {
    const slug = e.pathParameters?.slug ?? '';
    if (!SLUG_RE.test(slug)) return err(400, 'invalid');
    const lock = await get(slugKey(slug));
    if (!lock?.articleId) return notFound();
    const a = await get(art(lock.articleId));
    // An orphaned slug lock (the article now has another slug) must not become a second URL.
    if (!isLive(a) || a.slug !== slug) return notFound();
    return json(200, zero(await get(statsKey(a.id))));
  }

  const zero = (s?: Item): Stats => ({ views: s?.views ?? 0, readers: s?.readers ?? 0, likes: s?.likes ?? 0, comments: s?.comments ?? 0 });

  /** Conditional put; false when the condition fails (item already there). */
  async function putOnce(Item: Item, ConditionExpression: string, extra: Item = {}): Promise<boolean> {
    try {
      await ddb.send(new PutCommand({ TableName, Item, ConditionExpression, ...extra }));
      return true;
    } catch (x: any) {
      if (x?.name === 'ConditionalCheckFailedException') return false;
      throw x;
    }
  }
  const add = (id: string, field: 'views' | 'readers') => ddb.send(new UpdateCommand({
    TableName, Key: statsKey(id), UpdateExpression: 'ADD #f :one', ExpressionAttributeNames: { '#f': field }, ExpressionAttributeValues: { ':one': 1 },
  }));

  /**
   * A view counts once per visitor per 30 minutes; a reader counts once ever. DynamoDB TTL deletes lag by up to 48 h,
   * so an expired VIEW item is treated as absent (`#ttl < :now`). Only salted hashes are stored.
   * The visitorId is client-chosen, so a script minting fresh UUIDs could inflate views/readers: each source IP (as a
   * salted hash) gets 60 counted calls per 10 minutes, then 429 (ruling R7-10; the client hides counts on 429).
   * ponytail: an IP-rotating script still gets through; upgrade = a server-signed visitor token.
   * READER# items deliberately have no TTL: lifetime unique readers.
   */
  async function view(e: APIGatewayProxyEventV2): Promise<Res> {
    const id = e.pathParameters?.id ?? '';
    if (!ID_RE.test(id)) return err(400, 'invalid');
    const visitorId = parseJson<{ visitorId?: unknown }>(e, 8 * 1024)?.visitorId;
    if (typeof visitorId !== 'string' || !UUID_RE.test(visitorId)) return err(400, 'invalid');
    // ponytail: liveness reads the whole article item with ConsistentRead (here and in articleStats); a ProjectionExpression
    // does not cut the RRU charge, so each request costs RRUs proportional to item size (~50 RRU for a 200 KB body at the 5 rps
    // throttle). Upgrade = a small `live` flag on the SLUG#/STATS item, read instead of the article.
    const a = await get(art(id));
    if (!isLive(a)) return notFound();
    const salt = await getSalt();
    const ip = e.requestContext?.http?.sourceIp ?? '';
    if (!(await hit(ddb, TableName, 'view', hashVisitor(ip, salt), VIEWS_PER_IP, VIEW_WINDOW_S, now()))) return err(429, 'rate_limited');
    const h = hashVisitor(visitorId.toLowerCase(), salt);
    const nowS = Math.floor(now() / 1000);
    if (await putOnce({ pk: `VIEW#${id}#${h}`, sk: 'V', ttl: nowS + VIEW_TTL_S },
      'attribute_not_exists(pk) OR #ttl < :now', { ExpressionAttributeNames: { '#ttl': 'ttl' }, ExpressionAttributeValues: { ':now': nowS } })) await add(id, 'views');
    if (await putOnce({ pk: `READER#${id}#${h}`, sk: 'R' }, 'attribute_not_exists(pk)')) await add(id, 'readers');
    const { views, readers } = zero(await get(statsKey(id)));
    return json(200, { views, readers });
  }

  /** Zero-filled per requested id: a live article with no activity has no STATS item yet. */
  async function statsBatch(e: APIGatewayProxyEventV2): Promise<Res> {
    const ids = [...new Set((e.queryStringParameters?.ids ?? '').split(','))];
    if (ids.length > 50 || !ids.every((i) => ID_RE.test(i))) return err(400, 'invalid');
    const found = new Map((await batchGet(ids.map(statsKey))).map((s) => [String(s.pk).slice(4), s]));
    return json(200, Object.fromEntries(ids.map((i) => [i, zero(found.get(i))])));
  }

  async function userProfile(e: APIGatewayProxyEventV2): Promise<Res> {
    const sub = e.pathParameters?.sub ?? '';
    if (!UUID_RE.test(sub)) return err(400, 'invalid'); // Cognito subs are UUIDs
    const p = await get(userKey(sub));
    return p ? json(200, toPublicProfile(p)) : notFound();
  }

  /**
   * People who liked a live article, 50 per page, as profile cards (R7-7); a liker whose profile is gone is omitted.
   * The cursor is the base64url LastEvaluatedKey, checked to be a LIKE# key of this article before use.
   */
  async function likers(e: APIGatewayProxyEventV2): Promise<Res> {
    const id = e.pathParameters?.id ?? '';
    if (!ID_RE.test(id)) return err(400, 'invalid');
    const raw = e.queryStringParameters?.cursor;
    let ExclusiveStartKey: Item | undefined;
    if (raw !== undefined) {
      ExclusiveStartKey = readCursor(raw, id, isLikeSk);
      if (!ExclusiveStartKey) return err(400, 'invalid');
    }
    if (!isLive(await get(art(id)))) return notFound();
    const r = await ddb.send(new QueryCommand({
      TableName, KeyConditionExpression: 'pk = :pk AND begins_with(sk, :sk)',
      ExpressionAttributeValues: { ':pk': `ART#${id}`, ':sk': 'LIKE#' }, Limit: LIKERS_PAGE, ExclusiveStartKey,
    }));
    const subs = (r.Items ?? []).map((l) => String(l.sk).slice(5));
    const found = new Map((await batchGet(subs.map(userKey))).map((p) => [p.sub as string, p]));
    const items = subs.flatMap((s) => (found.has(s) ? [toPublicProfile(found.get(s)!)] : []));
    const last = r.LastEvaluatedKey;
    return json(200, { items, ...(last ? { cursor: writeCursor(last) } : {}) });
  }

  /**
   * Comments of a live article (design §7): 10 threads per page, newest thread first, each whole. The sort key embeds
   * the thread path, so a descending Query returns thread after thread, every reply included; reading stops at the
   * first item of an 11th thread and the cursor is the last item kept. Authors come as profile cards (null when gone).
   * ponytail: a page holds whole threads, so one huge thread makes one big page (the 6 MB Lambda response is far away).
   */
  async function comments(e: APIGatewayProxyEventV2): Promise<Res> {
    const id = e.pathParameters?.id ?? '';
    if (!ID_RE.test(id)) return err(400, 'invalid');
    const raw = e.queryStringParameters?.cursor;
    let ExclusiveStartKey: Item | undefined;
    if (raw !== undefined) {
      ExclusiveStartKey = readCursor(raw, id, isCmtSk);
      if (!ExclusiveStartKey) return err(400, 'invalid');
    }
    if (!isLive(await get(art(id)))) return notFound();
    const items: Item[] = [];
    let roots = 0, root: string | undefined, more = false;
    page: do {
      const r = await ddb.send(new QueryCommand({
        TableName, KeyConditionExpression: 'pk = :pk AND begins_with(sk, :sk)', ScanIndexForward: false, Limit: 100,
        ExpressionAttributeValues: { ':pk': `ART#${id}`, ':sk': 'CMT#' }, ExclusiveStartKey, ConsistentRead: true,
      }));
      for (const c of r.Items ?? []) {
        if (c.rootId !== root) {
          if (roots === THREADS_PAGE) { more = true; break page; }
          roots++;
          root = c.rootId;
        }
        items.push(c);
      }
      ExclusiveStartKey = r.LastEvaluatedKey;
    } while (ExclusiveStartKey);
    const subs = [...new Set(items.filter((c) => !c.deleted).map((c) => c.authorSub as string))];
    const found = new Map((await batchGet(subs.map(userKey))).map((p) => [p.sub as string, toPublicProfile(p)]));
    return json(200, {
      items: items.map((c) => toComment(c, found.get(c.authorSub) ?? null)),
      ...(more ? { cursor: writeCursor(items[items.length - 1]) } : {}),
    });
  }

  const routes: Record<string, (e: APIGatewayProxyEventV2) => Promise<Res>> = {
    'GET /blog/export': exportAll,
    'GET /blog/articles/{slug}/stats': articleStats,
    'GET /blog/stats': statsBatch,
    'POST /blog/articles/{id}/view': view,
    'GET /users/{sub}': userProfile,
    'GET /blog/articles/{id}/likes': likers,
    'GET /blog/articles/{id}/comments': comments,
  };

  return async (e: APIGatewayProxyEventV2): Promise<Res> => {
    try {
      const route = routes[routeKey(e)];
      return route ? await route(e) : notFound();
    } catch (x) {
      console.error(x);
      return err(500, 'internal');
    }
  };
}

// Read once per cold start; a failed read is not cached so the next request retries.
let salt: Promise<string> | undefined;
const getSalt = () => salt ??= new SSMClient({}).send(new GetParameterCommand({ Name: '/blog/visitor-salt', WithDecryption: true }))
  .then((r) => r.Parameter?.Value || Promise.reject(new Error('visitor salt is empty')))
  .catch((x) => { salt = undefined; throw x; });

export const handler = makePublicHandler({
  ddb: DynamoDBDocumentClient.from(new DynamoDBClient({})),
  tableName: process.env.TABLE_NAME!,
  getSalt,
});
