import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, QueryCommand, BatchGetCommand, type QueryCommandInput } from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import { json, routeKey } from './http';
import { art, slugKey, seriesKey, statsKey } from './keys';
import type { BlogExport, PublicArticle, Series, Category, Tag, Stats } from '../../../web/src/lib/blog/types';

export interface PublicDeps {
  ddb: DynamoDBDocumentClient;
  tableName: string;
  /** Visitor-hash salt; used by views/readers (Task 22). */
  salt: string;
  now?: () => number;
}

type Item = Record<string, any>;
type Res = APIGatewayProxyResultV2;

const SLUG_RE = /^[a-z0-9-]{1,90}$/; // slugify caps at 80, lockSlug may add "-50"
const err = (status: number, error: string) => json(status, { error });
const notFound = () => err(404, 'not_found');
const isLive = (i: Item | undefined): i is Item => i?.status === 'published' && !!i.published && !!i.slug;

function toPublic(i: Item, series: Map<string, Item>): PublicArticle {
  const p = i.published;
  const s = p.seriesId ? series.get(p.seriesId) : undefined;
  return {
    id: i.id, slug: i.slug, title: p.title, description: p.description, body: p.body,
    ...(p.coverImage ? { coverImage: p.coverImage } : {}),
    categories: p.categories ?? [], tags: p.tags ?? [],
    ...(s && p.seriesPosition ? { series: { id: s.id, slug: s.slug, name: s.name, position: p.seriesPosition } } : {}),
    date: i.originallyPublishedAt ?? i.publishedAt,
    // ponytail: no updatedAt — the item's updatedAt also moves on draft autosave; publish needs its own timestamp (Task 24).
    readingMinutes: p.readingMinutes ?? 1,
  };
}

export function makePublicHandler({ ddb, tableName: TableName }: PublicDeps) {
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
    const s = await get(statsKey(a.id));
    const stats: Stats = { views: s?.views ?? 0, readers: s?.readers ?? 0, likes: s?.likes ?? 0, comments: s?.comments ?? 0 };
    return json(200, stats);
  }

  const routes: Record<string, (e: APIGatewayProxyEventV2) => Promise<Res>> = {
    'GET /blog/export': exportAll,
    'GET /blog/articles/{slug}/stats': articleStats,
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

export const handler = makePublicHandler({
  ddb: DynamoDBDocumentClient.from(new DynamoDBClient({})),
  tableName: process.env.TABLE_NAME!,
  salt: process.env.VISITOR_SALT ?? '',
});
