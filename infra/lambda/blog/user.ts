import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand, UpdateCommand, DeleteCommand, QueryCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { CognitoIdentityProviderClient, AdminGetUserCommand, AdminDeleteUserCommand } from '@aws-sdk/client-cognito-identity-provider';
import { SNSClient, PublishCommand } from '@aws-sdk/client-sns';
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import { json, parseJson, claims, routeKey, isAdmin, type Claims } from './http';
import { art, userKey, statsKey, newId, cmtPtr, ID_RE } from './keys';
import { isLive, toComment, toPublicProfile } from './dto';
import { hit } from './ratelimit';
import { LIMITS } from '../../../web/src/lib/blog/rules';
import type { MyProfile } from '../../../web/src/lib/blog/types';

export interface UserDeps {
  ddb: DynamoDBDocumentClient;
  cognito: CognitoIdentityProviderClient;
  sns: SNSClient;
  tableName: string;
  userPoolId: string;
  /** blog-author-alerts; a new comment or reply is announced there */
  topicArn: string;
  /** the portfolio's URL, for the link in an alert */
  siteUrl: string;
  now?: () => number;
}

type Item = Record<string, any>;
type Res = APIGatewayProxyResultV2;

const MAX_BODY = 8 * 1024;
const TEXT_FIELDS = ['name', 'headline', 'profession', 'role', 'country', 'city'] as const;
const err = (status: number, error: string) => json(status, { error });
const bad = () => err(400, 'invalid');
const isName = (e: unknown, name: string) => (e as Error | undefined)?.name === name;
/**
 * Control and format characters removed (bidi controls such as U+202E, U+200B, U+2060, U+FEFF, U+061C, tag characters),
 * then trimmed. ZWJ/ZWNJ stay: names and emoji need them. `lines` (comment bodies) also keeps newlines and tabs.
 */
const cleanText = (v: string, lines = false) =>
  v.replace(lines ? /(?![\u200C\u200D\n\t])[\p{Cc}\p{Cf}]/gu : /(?![\u200C\u200D])[\p{Cc}\p{Cf}]/gu, '').trim();
const PER_MINUTE = 5, PER_DAY = 50; // comments per user (design §7)
const parentSk = (sk: string) => sk.split('#').slice(0, -2).join('#'); // drop this comment's createdAt#id
const rootSk = (sk: string) => sk.split('#').slice(0, 5).join('#'); // CMT#<rootCreatedAt>#<rootId>#<rootCreatedAt>#<rootId>
/** Replies per thread (all levels), counted on the root, so a comments page holds at most 10 × 51 items (well under the 6 MB Lambda response). */
const MAX_THREAD_REPLIES = 50;
/** At least one visible character (cleanText keeps ZWJ/ZWNJ, which alone would pass a non-empty check). */
const visible = (v: string) => /[^\p{Cf}\p{Z}\p{Cc}]/u.test(v);
const likeKey = (id: string, sub: string) => ({ pk: `ART#${id}`, sk: `LIKE#${sub}` });
const reasons = (x: unknown) => isName(x, 'TransactionCanceledException')
  ? ((x as { CancellationReasons?: { Code?: string }[] }).CancellationReasons ?? []).map((r) => r?.Code) : [];

function toMe(p: Item): MyProfile {
  const out: MyProfile = { sub: p.sub, name: p.name, email: p.email ?? '', emailPublic: p.emailPublic === true };
  for (const f of ['picture', 'headline', 'profession', 'role', 'country', 'city'] as const) if (p[f]) out[f] = p[f];
  return out;
}

/** blog-user: the caller's own profile. `sub` always comes from the JWT, never from the body. */
export function makeUserHandler({ ddb, cognito, sns, tableName: TableName, userPoolId: UserPoolId, topicArn, siteUrl, now = Date.now }: UserDeps) {
  const get = async (Key: Item) => (await ddb.send(new GetCommand({ TableName, Key, ConsistentRead: true }))).Item;
  const getProfile = (sub: string) => get(userKey(sub));

  /** One TransactWriteItems, retried once when it collides with another write (a view's ADD on a busy article's STATS). */
  async function transact(TransactItems: Item[]): Promise<void> {
    try {
      await ddb.send(new TransactWriteCommand({ TransactItems }));
    } catch (x) {
      if (!reasons(x).includes('TransactionConflict')) throw x;
      await ddb.send(new TransactWriteCommand({ TransactItems }));
    }
  }
  const liveCheck = (id: string) => ({ ConditionCheck: {
    TableName, Key: art(id), ConditionExpression: '#s = :pub AND attribute_exists(published) AND attribute_exists(slug)',
    ExpressionAttributeNames: { '#s': 'status' }, ExpressionAttributeValues: { ':pub': 'published' },
  } });
  const addStat = (id: string, field: 'likes' | 'comments', d: number) =>
    ({ Update: { TableName, Key: statsKey(id), UpdateExpression: `ADD ${field} :d`, ExpressionAttributeValues: { ':d': d } } });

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
      name: ((n) => (visible(n) ? n : 'Reader'))(cleanText(cleanText(a.name ?? '').slice(0, LIMITS.profileChars))),
      ...(/^https:\/\//.test(a.picture ?? '') ? { picture: a.picture } : {}),
      provider: /"providerName"\s*:\s*"Google"/i.test(a.identities ?? '') ? 'google' : 'email',
      // only a verified address is stored: an email-sign-in user could set an unverified one via UpdateUserAttributes
      email: a.email_verified === 'true' ? (a.email ?? '') : '', emailPublic: false, createdAt: new Date(now()).toISOString(),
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
      if (clean.length > LIMITS.profileChars || (f === 'name' && !visible(clean))) return bad();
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
    const [a, like, likes] = await Promise.all([get(art(id)), get(likeKey(id, c.sub)), likeCount(id)]);
    if (!isLive(a)) return err(404, 'not_found'); // as the likers list
    return json(200, { liked: !!like, likes });
  }

  /**
   * Like/unlike in one transaction: [0] the article is live, [1] the conditional put/delete of the like (R7-8 schema,
   * the one DELETE /me removes), [2] `ADD likes ±1`. Already in the asked state → [1] fails → the current state, count
   * unchanged. Not live → 404. A conflict with a view's STATS update is retried once; any other cancellation → 500.
   * ponytail: the ConditionCheck is billed on the article item's size (a 200 KB body ≈ 400 WRU per like, ~$0.0005);
   * same upgrade as the view route's read: a small `live` flag on the STATS/SLUG item.
   */
  async function setLike(c: Claims, id: string, on: boolean): Promise<Res> {
    if (on && !(await getProfile(c.sub))) return err(403, 'forbidden'); // as a comment: GET /me creates the profile at sign-in
    const at = new Date(now()).toISOString();
    const write = on
      ? { Put: { TableName, ConditionExpression: 'attribute_not_exists(pk)', Item: {
        ...likeKey(id, c.sub), gsi1pk: `USER#${c.sub}`, gsi1sk: `LIKE#${at}`, sub: c.sub, articleId: id, createdAt: at,
      } } }
      : { Delete: { TableName, Key: likeKey(id, c.sub), ConditionExpression: 'attribute_exists(pk)' } };
    try {
      await transact([liveCheck(id), write, addStat(id, 'likes', on ? 1 : -1)]);
    } catch (x) {
      const r = reasons(x);
      if (r[0] === 'ConditionalCheckFailed') return err(404, 'not_found');
      if (r[1] !== 'ConditionalCheckFailed') throw x;
    }
    return json(200, { liked: on, likes: await likeCount(id) });
  }

  /** A comment body from the request: cleaned, 1–2,000 chars; null when invalid. */
  function commentBody(e: APIGatewayProxyEventV2): { text: string; input: Item } | null {
    const input = parseJson<Item>(e, MAX_BODY);
    if (!input || typeof input !== 'object' || Array.isArray(input) || typeof input.body !== 'string') return null;
    const text = cleanText(input.body, true);
    return visible(text) && text.length <= LIMITS.commentChars ? { text, input } : null;
  }
  /** A comment by id, through its CID# pointer (two reads, never a scan of the article's comments). */
  async function readComment(id: string, cid: string): Promise<Item | undefined> {
    const ptr = await get(cmtPtr(id, cid));
    return ptr ? get({ pk: `ART#${id}`, sk: ptr.cmtSk }) : undefined;
  }

  /**
   * A comment or reply (design §6, §8.6). sk = CMT#<rootCreatedAt>#<rootId>#<path>, path = createdAt#id from the root
   * down to this one, so a Query returns whole threads in tree order. A reply to a level-3 comment becomes its sibling
   * (same parent, level 3; the client adds "@Name "). One transaction: the article is live, the comment, its CID#
   * pointer, STATS `comments + 1`, and for a reply the parent's `replies + 1` (which also proves the parent still
   * exists) and the root's `threadReplies + 1` (at most 50, else 409; one update when the parent is the root).
   * Rate limits count only requests that passed validation; the day counter only once the minute check passed, so
   * refused bursts do not eat the daily allowance. The author alert goes out after the commit and never fails the
   * request.
   */
  async function createComment(c: Claims, id: string, e: APIGatewayProxyEventV2): Promise<Res> {
    const b = commentBody(e);
    const pid = b?.input.parentId;
    if (!b || (pid !== undefined && (typeof pid !== 'string' || !ID_RE.test(pid)))) return bad();
    const [a, me, target] = await Promise.all([get(art(id)), getProfile(c.sub), pid ? readComment(id, pid) : undefined]);
    if (!isLive(a)) return err(404, 'not_found');
    if (pid && (!target || target.deleted)) return bad(); // missing, from another article, or a [deleted] placeholder
    if (!me) return err(403, 'forbidden'); // GET /me creates the profile at sign-in
    const t = now();
    if (!(await hit(ddb, TableName, 'cmt-min', c.sub, PER_MINUTE, 60, t))
      || !(await hit(ddb, TableName, 'cmt-day', c.sub, PER_DAY, 86_400, t))) return err(429, 'rate_limited');
    const at = new Date(t).toISOString(), cid = newId(t);
    const parent = !target ? undefined : target.depth >= LIMITS.commentDepth
      ? { sk: parentSk(target.sk), id: target.parentId as string, depth: target.depth - 1 }
      : { sk: target.sk as string, id: target.id as string, depth: target.depth as number };
    const item: Item = {
      pk: `ART#${id}`, id: cid, articleId: id, body: b.text, authorSub: c.sub, createdAt: at, gsi1pk: `USER#${c.sub}`, gsi1sk: `CMT#${at}`,
      ...(parent
        ? { sk: `${parent.sk}#${at}#${cid}`, parentId: parent.id, rootId: target!.rootId, depth: parent.depth + 1 }
        : { sk: `CMT#${at}#${cid}#${at}#${cid}`, rootId: cid, depth: 1 }),
    };
    try {
      await transact([
        liveCheck(id),
        { Put: { TableName, Item: item, ConditionExpression: 'attribute_not_exists(pk)' } },
        { Put: { TableName, Item: { ...cmtPtr(id, cid), cmtSk: item.sk }, ConditionExpression: 'attribute_not_exists(pk)' } },
        addStat(id, 'comments', 1),
        ...(parent ? replyCounts(item.pk, parent.sk, 1) : []),
      ]);
    } catch (x) {
      const r = reasons(x);
      if (r[0] === 'ConditionalCheckFailed') return err(404, 'not_found');
      if (r[4] !== 'ConditionalCheckFailed' && r[5] !== 'ConditionalCheckFailed') throw x;
      // the parent was deleted meanwhile (400), or the thread is full (409)
      const root = await get({ pk: item.pk, sk: rootSk(parent!.sk) });
      return root && (root.threadReplies ?? 0) >= MAX_THREAD_REPLIES ? err(409, 'conflict') : bad();
    }
    try {
      await sns.send(new PublishCommand({
        TopicArn: topicArn, Subject: 'New blog comment',
        Message: `New comment on "${a.published.title}" by ${me.name}: ${b.text.slice(0, 200)} — ${siteUrl}/blog/${a.slug}/#comment-${cid}`,
      }));
    } catch (x) {
      console.error('author alert not sent', x);
    }
    return json(201, toComment(item, toPublicProfile(me)));
  }

  /**
   * A reply's count updates: the parent's `replies` and the root's `threadReplies` (capped when adding). When the parent
   * is the root they are one update: a transaction may touch an item only once.
   */
  function replyCounts(pk: string, parent: string, d: 1 | -1): Item[] {
    const root = rootSk(parent);
    const cap = d > 0 ? { cond: ' AND (attribute_not_exists(threadReplies) OR threadReplies < :max)', vals: { ':max': MAX_THREAD_REPLIES } } : { cond: '', vals: {} };
    const upd = (sk: string, expr: string, cond: string, vals: Item) => ({ Update: {
      TableName, Key: { pk, sk }, UpdateExpression: expr, ConditionExpression: `attribute_exists(pk)${cond}`, ExpressionAttributeValues: { ':d': d, ...vals },
    } });
    return parent === root
      ? [upd(root, 'ADD replies :d, threadReplies :d', cap.cond, cap.vals)]
      : [upd(parent, 'ADD replies :d', '', {}), upd(root, 'ADD threadReplies :d', cap.cond, cap.vals)];
  }

  /** Edit own comment only (an admin may delete, never edit, someone else's) on a live article; sets updatedAt ("edited"). */
  async function editComment(c: Claims, id: string, cid: string, e: APIGatewayProxyEventV2): Promise<Res> {
    const b = commentBody(e);
    if (!b) return bad();
    const [a, cm] = await Promise.all([get(art(id)), readComment(id, cid)]);
    if (!isLive(a) || !cm || cm.deleted) return err(404, 'not_found');
    if (cm.authorSub !== c.sub) return err(403, 'forbidden');
    try {
      const r = await ddb.send(new UpdateCommand({
        TableName, Key: { pk: cm.pk, sk: cm.sk }, UpdateExpression: 'SET #b = :b, #u = :u',
        ConditionExpression: 'attribute_exists(pk) AND attribute_not_exists(#d) AND authorSub = :s',
        ExpressionAttributeNames: { '#b': 'body', '#u': 'updatedAt', '#d': 'deleted' },
        ExpressionAttributeValues: { ':b': b.text, ':u': new Date(now()).toISOString(), ':s': c.sub }, ReturnValues: 'ALL_NEW',
      }));
      const me = await getProfile(c.sub);
      return json(200, toComment(r.Attributes!, me ? toPublicProfile(me) : null));
    } catch (x) {
      if (isName(x, 'ConditionalCheckFailedException')) return err(404, 'not_found'); // deleted meanwhile
      throw x;
    }
  }

  /**
   * Owner or admin, also on an article that is no longer live. With replies → kept as "[deleted]" (body cleared) so the
   * thread stays readable; without → removed with its pointer, its parent's `replies - 1` and its root's
   * `threadReplies - 1`. STATS `comments - 1` either way. Answers `{ deleted }`: true = the placeholder was kept. A reply
   * that arrives between the read and the write fails the delete's condition: read again once and decide again.
   * ponytail: a "[deleted]" comment whose last reply is later removed stays as an empty placeholder; purge it in the
   * same transaction if those ever pile up.
   */
  async function deleteComment(c: Claims, id: string, cid: string): Promise<Res> {
    for (let attempt = 0; ; attempt++) {
      const cm = await readComment(id, cid);
      if (!cm || cm.deleted) return err(404, 'not_found');
      if (cm.authorSub !== c.sub && !isAdmin(c)) return err(403, 'forbidden');
      const Key = { pk: cm.pk, sk: cm.sk };
      const keep = (cm.replies ?? 0) > 0;
      try {
        await transact(keep
          ? [
            { Update: {
              TableName, Key, UpdateExpression: 'SET #d = :t, #b = :e', ConditionExpression: 'attribute_exists(pk) AND attribute_not_exists(#d)',
              ExpressionAttributeNames: { '#d': 'deleted', '#b': 'body' }, ExpressionAttributeValues: { ':t': true, ':e': '' },
            } },
            addStat(id, 'comments', -1),
          ]
          : [
            { Delete: {
              TableName, Key, ConditionExpression: 'attribute_exists(pk) AND (attribute_not_exists(replies) OR replies <= :z)',
              ExpressionAttributeValues: { ':z': 0 },
            } },
            { Delete: { TableName, Key: cmtPtr(id, cid) } },
            addStat(id, 'comments', -1),
            ...(cm.depth > 1 ? replyCounts(cm.pk, parentSk(cm.sk), -1) : []),
          ]);
        return json(200, { deleted: keep });
      } catch (x) {
        if (attempt || reasons(x)[0] !== 'ConditionalCheckFailed') throw x;
      }
    }
  }

  return async (e: APIGatewayProxyEventV2): Promise<Res> => {
    try {
      const c = claims(e);
      if (!c) return err(401, 'unauthorized');
      const route = routeKey(e);
      if (route === 'POST /blog/articles/{id}/comments') {
        const id = e.pathParameters?.id ?? '';
        return ID_RE.test(id) ? await createComment(c, id, e) : bad();
      }
      if (route.endsWith(' /comments/{articleId}/{commentId}')) {
        const { articleId = '', commentId = '' } = e.pathParameters ?? {};
        if (!ID_RE.test(articleId) || !ID_RE.test(commentId)) return bad();
        if (route.startsWith('PATCH ')) return await editComment(c, articleId, commentId, e);
        if (route.startsWith('DELETE ')) return await deleteComment(c, articleId, commentId);
      }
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
  sns: new SNSClient({}),
  tableName: process.env.TABLE_NAME!,
  userPoolId: process.env.USER_POOL_ID!,
  topicArn: process.env.ALERTS_TOPIC_ARN!,
  siteUrl: process.env.SITE_URL!,
});
