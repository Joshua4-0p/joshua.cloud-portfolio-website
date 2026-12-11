import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand, UpdateCommand, DeleteCommand, QueryCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { CognitoIdentityProviderClient, AdminGetUserCommand, AdminDeleteUserCommand } from '@aws-sdk/client-cognito-identity-provider';
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import { json, parseJson, claims, routeKey, type Claims } from './http';
import { art, userKey, statsKey } from './keys';
import { LIMITS } from '../../../web/src/lib/blog/rules';
import type { MyProfile } from '../../../web/src/lib/blog/types';

export interface UserDeps {
  ddb: DynamoDBDocumentClient;
  cognito: CognitoIdentityProviderClient;
  tableName: string;
  userPoolId: string;
  now?: () => number;
}

type Item = Record<string, any>;
type Res = APIGatewayProxyResultV2;

const MAX_BODY = 8 * 1024;
const TEXT_FIELDS = ['name', 'headline', 'profession', 'role', 'country', 'city'] as const;
const err = (status: number, error: string) => json(status, { error });
const bad = () => err(400, 'invalid');
const isName = (e: unknown, name: string) => (e as Error | undefined)?.name === name;
/** Control characters and bidi controls (U+202E etc.) removed, then trimmed. ZWJ/ZWNJ stay: names and emoji need them. */
const cleanText = (v: string) => v.replace(/[\p{Cc}\u200E\u200F\u202A-\u202E\u2066-\u2069]/gu, '').trim();
const ID_RE = /^[A-Za-z0-9-]{1,40}$/; // as in public.ts
const likeKey = (id: string, sub: string) => ({ pk: `ART#${id}`, sk: `LIKE#${sub}` });
const reasons = (x: unknown) => isName(x, 'TransactionCanceledException')
  ? ((x as { CancellationReasons?: { Code?: string }[] }).CancellationReasons ?? []).map((r) => r?.Code) : [];

function toMe(p: Item): MyProfile {
  const out: MyProfile = { sub: p.sub, name: p.name, email: p.email ?? '', emailPublic: p.emailPublic === true };
  for (const f of ['picture', 'headline', 'profession', 'role', 'country', 'city'] as const) if (p[f]) out[f] = p[f];
  return out;
}

/** blog-user: the caller's own profile. `sub` always comes from the JWT, never from the body. */
export function makeUserHandler({ ddb, cognito, tableName: TableName, userPoolId: UserPoolId, now = Date.now }: UserDeps) {
  const getProfile = async (sub: string) => (await ddb.send(new GetCommand({ TableName, Key: userKey(sub), ConsistentRead: true }))).Item;

  /** Access tokens carry no name/email/picture (ruling R7-2): the first call reads them from the Cognito user. */
  async function getMe(c: Claims): Promise<Res> {
    const existing = await getProfile(c.sub);
    if (existing) return json(200, toMe(existing));
    if (!c.username) return err(401, 'unauthorized');
    const u = await cognito.send(new AdminGetUserCommand({ UserPoolId, Username: c.username })).catch((x) => {
      if (isName(x, 'UserNotFoundException')) return null; // deleted, with an access token that has not expired yet
      throw x;
    });
    if (!u) return err(401, 'unauthorized');
    const a = Object.fromEntries((u.UserAttributes ?? []).map((x) => [x.Name, x.Value ?? '']));
    const item: Item = {
      ...userKey(c.sub), sub: c.sub,
      name: cleanText(cleanText(a.name ?? '').slice(0, LIMITS.profileChars)) || 'Reader',
      ...(/^https:\/\//.test(a.picture ?? '') ? { picture: a.picture } : {}),
      provider: /"providerName"\s*:\s*"Google"/i.test(a.identities ?? '') ? 'google' : 'email',
      email: a.email ?? '', emailPublic: false, createdAt: new Date(now()).toISOString(),
    };
    try {
      await ddb.send(new PutCommand({ TableName, Item: item, ConditionExpression: 'attribute_not_exists(pk)' }));
    } catch (x) {
      if (!isName(x, 'ConditionalCheckFailedException')) throw x;
      return json(200, toMe((await getProfile(c.sub))!)); // a parallel first call won the race
    }
    return json(200, { ...toMe(item), created: true });
  }

  async function putMe(c: Claims, e: APIGatewayProxyEventV2): Promise<Res> {
    const body = parseJson<Item>(e, MAX_BODY);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return bad();
    const set: Item = {}, remove: string[] = [];
    for (const f of TEXT_FIELDS) {
      const v = body[f];
      if (v === undefined) continue;
      if (typeof v !== 'string') return bad();
      const clean = cleanText(v);
      if (clean.length > LIMITS.profileChars || (f === 'name' && !clean)) return bad();
      if (clean) set[f] = clean; else remove.push(f);
    }
    if (body.emailPublic !== undefined) {
      if (typeof body.emailPublic !== 'boolean') return bad();
      set.emailPublic = body.emailPublic;
    }
    const keys = [...Object.keys(set), ...remove];
    if (!keys.length) {
      const p = await getProfile(c.sub);
      return p ? json(200, toMe(p)) : err(404, 'not_found');
    }
    const n = (f: string) => `#${f}`;
    const expr = [
      Object.keys(set).length ? `SET ${Object.keys(set).map((f) => `${n(f)} = :${f}`).join(', ')}` : '',
      remove.length ? `REMOVE ${remove.map(n).join(', ')}` : '',
    ].filter(Boolean).join(' ');
    try {
      const r = await ddb.send(new UpdateCommand({
        TableName, Key: userKey(c.sub), UpdateExpression: expr, ConditionExpression: 'attribute_exists(pk)',
        ExpressionAttributeNames: Object.fromEntries(keys.map((f) => [n(f), f])),
        ...(Object.keys(set).length ? { ExpressionAttributeValues: Object.fromEntries(Object.entries(set).map(([f, v]) => [`:${f}`, v])) } : {}),
        ReturnValues: 'ALL_NEW',
      }));
      return json(200, toMe(r.Attributes!));
    } catch (x) {
      if (isName(x, 'ConditionalCheckFailedException')) return err(404, 'not_found'); // GET /me creates it first
      throw x;
    }
  }

  /**
   * Data first, the Cognito user last, so a failure part-way can simply be retried. Each like is removed with its
   * count decrement in one transaction; a like already gone (a stale GSI entry on retry) fails its condition and is
   * skipped. Any other cancellation (a conflict with a view's STATS update, throttling) fails the request before the
   * profile or the Cognito user is touched, so the retry is still possible. Comments stay: with no profile their author
   * shows as "Deleted user".
   * ponytail: one transaction per like, sequential, inside the 10 s Lambda; a heavy liker may time out part-way and need
   * a retry, which finishes the job. The GSI query is eventually consistent, so a like made seconds before can be missed;
   * upgrade = a batched/queued cleanup job.
   */
  async function deleteMe(c: Claims): Promise<Res> {
    if (!c.username) return err(401, 'unauthorized');
    const likes: Item[] = [];
    let ExclusiveStartKey: Item | undefined;
    do {
      const r = await ddb.send(new QueryCommand({
        TableName, IndexName: 'GSI1', KeyConditionExpression: 'gsi1pk = :pk AND begins_with(gsi1sk, :sk)',
        ExpressionAttributeValues: { ':pk': `USER#${c.sub}`, ':sk': 'LIKE#' }, ExclusiveStartKey,
      }));
      likes.push(...(r.Items ?? []));
      ExclusiveStartKey = r.LastEvaluatedKey;
    } while (ExclusiveStartKey);
    for (const l of likes) {
      try {
        await ddb.send(new TransactWriteCommand({ TransactItems: [
          { Delete: { TableName, Key: { pk: l.pk, sk: l.sk }, ConditionExpression: 'attribute_exists(pk)' } },
          { Update: { TableName, Key: statsKey(String(l.pk).slice(4)), UpdateExpression: 'ADD likes :d', ExpressionAttributeValues: { ':d': -1 } } },
        ] }));
      } catch (x) {
        if (reasons(x)[0] !== 'ConditionalCheckFailed') throw x; // only "this like is already gone" is skipped
      }
    }
    await ddb.send(new DeleteCommand({ TableName, Key: userKey(c.sub) }));
    try {
      await cognito.send(new AdminDeleteUserCommand({ UserPoolId, Username: c.username }));
    } catch (x) {
      if (!isName(x, 'UserNotFoundException')) throw x;
    }
    return { statusCode: 204 };
  }

  const likeCount = async (id: string): Promise<number> =>
    (await ddb.send(new GetCommand({ TableName, Key: statsKey(id), ConsistentRead: true }))).Item?.likes ?? 0;

  async function getLike(c: Claims, id: string): Promise<Res> {
    const [like, likes] = await Promise.all([
      ddb.send(new GetCommand({ TableName, Key: likeKey(id, c.sub), ConsistentRead: true })), likeCount(id),
    ]);
    return json(200, { liked: !!like.Item, likes });
  }

  /**
   * Like/unlike in one transaction: [0] the article is live, [1] the conditional put/delete of the like (R7-8 schema,
   * the one DELETE /me removes), [2] `ADD likes ±1`. Already in the asked state → [1] fails → the current state, count
   * unchanged. Not live → 404. Any other cancellation (a conflict with a view's STATS update, throttling) → 500.
   * ponytail: the ConditionCheck is billed on the article item's size (a 200 KB body ≈ 400 WRU per like, ~$0.0005);
   * same upgrade as the view route's read: a small `live` flag on the STATS/SLUG item.
   */
  async function setLike(c: Claims, id: string, on: boolean): Promise<Res> {
    const at = new Date(now()).toISOString();
    const write = on
      ? { Put: { TableName, ConditionExpression: 'attribute_not_exists(pk)', Item: {
        ...likeKey(id, c.sub), gsi1pk: `USER#${c.sub}`, gsi1sk: `LIKE#${at}`, sub: c.sub, articleId: id, createdAt: at,
      } } }
      : { Delete: { TableName, Key: likeKey(id, c.sub), ConditionExpression: 'attribute_exists(pk)' } };
    try {
      await ddb.send(new TransactWriteCommand({ TransactItems: [
        { ConditionCheck: {
          TableName, Key: art(id), ConditionExpression: '#s = :pub AND attribute_exists(published) AND attribute_exists(slug)',
          ExpressionAttributeNames: { '#s': 'status' }, ExpressionAttributeValues: { ':pub': 'published' },
        } },
        write,
        { Update: { TableName, Key: statsKey(id), UpdateExpression: 'ADD likes :d', ExpressionAttributeValues: { ':d': on ? 1 : -1 } } },
      ] }));
    } catch (x) {
      const r = reasons(x);
      if (r[0] === 'ConditionalCheckFailed') return err(404, 'not_found');
      if (r[1] !== 'ConditionalCheckFailed') throw x;
    }
    return json(200, { liked: on, likes: await likeCount(id) });
  }

  return async (e: APIGatewayProxyEventV2): Promise<Res> => {
    try {
      const c = claims(e);
      if (!c) return err(401, 'unauthorized');
      const route = routeKey(e);
      if (route.endsWith(' /blog/articles/{id}/like')) {
        const id = e.pathParameters?.id ?? '';
        if (!ID_RE.test(id)) return bad();
        if (route === 'GET /blog/articles/{id}/like') return await getLike(c, id);
        if (route === 'PUT /blog/articles/{id}/like') return await setLike(c, id, true);
        if (route === 'DELETE /blog/articles/{id}/like') return await setLike(c, id, false);
      }
      switch (route) {
        case 'GET /me': return await getMe(c);
        case 'PUT /me': return await putMe(c, e);
        case 'DELETE /me': return await deleteMe(c);
        default: return err(404, 'not_found');
      }
    } catch (x) {
      console.error(x);
      return err(500, 'internal');
    }
  };
}

export const handler = makeUserHandler({
  ddb: DynamoDBDocumentClient.from(new DynamoDBClient({})),
  cognito: new CognitoIdentityProviderClient({}),
  tableName: process.env.TABLE_NAME!,
  userPoolId: process.env.USER_POOL_ID!,
});
