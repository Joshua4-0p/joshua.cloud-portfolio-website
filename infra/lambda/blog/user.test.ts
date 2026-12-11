import { describe, it, expect, beforeEach } from 'vitest';
import { mockClient } from 'aws-sdk-client-mock';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand, UpdateCommand, DeleteCommand, QueryCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { CognitoIdentityProviderClient, AdminGetUserCommand, AdminDeleteUserCommand } from '@aws-sdk/client-cognito-identity-provider';
import { SNSClient, PublishCommand } from '@aws-sdk/client-sns';
import { makeUserHandler } from './user';

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const cognito = new CognitoIdentityProviderClient({});
const sns = new SNSClient({});
const ddbMock = mockClient(ddb);
const cip = mockClient(cognito);
const snsMock = mockClient(sns);
const T0 = Date.parse('2026-12-11T10:00:00Z');
let clock = T0;
const handler = makeUserHandler({
  ddb, cognito, sns, tableName: 'T', userPoolId: 'us-east-1_P', topicArn: 'arn:aws:sns:us-east-1:1:blog-author-alerts',
  siteUrl: 'https://example.com', now: () => clock,
});

type Item = Record<string, any>;
let table: Map<string, Item>;
const k = (i: Item) => `${i.pk}|${i.sk}`;
const put = (i: Item) => table.set(k(i), i);
const ME = 'u-1', OTHER = 'u-2';

const call = async (routeKey: string, body?: unknown, sub: string | null = ME, pathParameters?: Record<string, string>, groups?: string) => {
  const r: any = await handler({
    routeKey, pathParameters, headers: {}, isBase64Encoded: false, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    requestContext: sub ? { authorizer: { jwt: { claims: { sub, username: `Google_${sub}`, ...(groups ? { 'cognito:groups': groups } : {}) } } } } : {},
  } as any);
  return { status: r.statusCode as number, body: r.body ? JSON.parse(r.body) : undefined };
};
const profile = (sub: string, over: Item = {}) => ({
  pk: `USER#${sub}`, sk: 'PROFILE', sub, name: sub, provider: 'google', email: `${sub}@example.com`, emailPublic: false,
  createdAt: '2026-12-01T00:00:00.000Z', ...over,
});

const condHolds = (u: Item, cur: Item | undefined) => {
  const c = String(u.ConditionExpression ?? '');
  if (c.includes('attribute_exists(pk)') && !cur) return false;
  if (c.includes('attribute_not_exists(#d)') && cur?.deleted) return false;
  if (c.includes('threadReplies < :max') && (cur?.threadReplies ?? 0) >= u.ExpressionAttributeValues[':max']) return false;
  return true;
};
/** Runs once just before the next transaction is evaluated (to change the table between a read and a write). */
let beforeTx: (() => void) | undefined;
function applyUpdate(u: Item): Item {
  const cur = table.get(k(u.Key)) ?? { ...u.Key };
  const names = u.ExpressionAttributeNames ?? {}, vals = u.ExpressionAttributeValues ?? {};
  const n = (x: string) => names[x] ?? x;
  const set = /SET (.*?)(?= REMOVE | ADD |$)/.exec(u.UpdateExpression)?.[1] ?? '';
  for (const a of set.split(', ').filter(Boolean)) { const [f, v] = a.split(' = '); cur[n(f)] = vals[v]; }
  const rm = /REMOVE (.*?)(?= SET | ADD |$)/.exec(u.UpdateExpression)?.[1] ?? '';
  for (const f of rm.split(', ').filter(Boolean)) delete cur[n(f)];
  const add = /ADD (.*?)(?= SET | REMOVE |$)/.exec(u.UpdateExpression)?.[1] ?? '';
  for (const a of add.split(', ').filter(Boolean)) { const [f, v] = a.split(' '); cur[n(f)] = (cur[n(f)] ?? 0) + vals[v]; }
  table.set(k(cur), cur);
  return cur;
}

beforeEach(() => {
  ddbMock.reset(); cip.reset(); snsMock.reset();
  clock = T0;
  beforeTx = undefined;
  table = new Map();
  ddbMock.on(GetCommand).callsFake((i) => ({ Item: table.get(k(i.Key)) }));
  ddbMock.on(PutCommand).callsFake((i) => {
    if (table.has(k(i.Item))) throw Object.assign(new Error('cond'), { name: 'ConditionalCheckFailedException' });
    put(i.Item);
    return {};
  });
  // SET #a = :a … REMOVE #b … ADD n :d, honouring attribute_exists(pk) and attribute_not_exists(#d); RL# counters are created
  ddbMock.on(UpdateCommand).callsFake((i) => {
    if (!condHolds(i, table.get(k(i.Key)))) throw Object.assign(new Error('cond'), { name: 'ConditionalCheckFailedException' });
    return { Attributes: applyUpdate(i) };
  });
  ddbMock.on(DeleteCommand).callsFake((i) => { table.delete(k(i.Key)); return {}; });
  ddbMock.on(QueryCommand).callsFake((i) => ({
    Items: [...table.values()].filter((x) => x.gsi1pk === i.ExpressionAttributeValues[':pk'] && String(x.gsi1sk).startsWith(i.ExpressionAttributeValues[':sk'])),
  }));
  // Honours each item's condition (ConditionCheck = the article is live, Put = attribute_not_exists, Delete =
  // attribute_exists [and no replies], Update = its condition) and cancels with per-item reasons, as DynamoDB does.
  ddbMock.on(TransactWriteCommand).callsFake((i) => {
    const hook = beforeTx;
    beforeTx = undefined;
    hook?.();
    const items = i.TransactItems as Item[];
    const holds = (t: Item) => {
      if (t.ConditionCheck) { const a = table.get(k(t.ConditionCheck.Key)); return a?.status === 'published' && !!a.published && !!a.slug; }
      if (t.Put) return !table.has(k(t.Put.Item));
      if (t.Delete) { const cur = table.get(k(t.Delete.Key)); return !!cur && !(String(t.Delete.ConditionExpression).includes('replies') && cur.replies > 0); }
      if (t.Update) return condHolds(t.Update, table.get(k(t.Update.Key)));
      return true;
    };
    const codes = items.map((t) => (holds(t) ? 'None' : 'ConditionalCheckFailed'));
    if (codes.includes('ConditionalCheckFailed')) {
      throw Object.assign(new Error('cancel'), { name: 'TransactionCanceledException', CancellationReasons: codes.map((Code) => ({ Code })) });
    }
    for (const t of items) {
      if (t.Put) put(t.Put.Item);
      if (t.Delete) table.delete(k(t.Delete.Key));
      if (t.Update) applyUpdate(t.Update);
    }
    return {};
  });
  snsMock.on(PublishCommand).resolves({ MessageId: 'm1' });
  cip.on(AdminGetUserCommand).resolves({
    Username: `Google_${ME}`,
    UserAttributes: [
      { Name: 'sub', Value: ME }, { Name: 'name', Value: 'Ada Lovelace' }, { Name: 'email', Value: 'ada@example.com' }, { Name: 'email_verified', Value: 'true' },
      { Name: 'picture', Value: 'https://lh3.googleusercontent.com/a/x' }, { Name: 'identities', Value: '[{"providerName":"Google"}]' },
    ],
  });
  cip.on(AdminDeleteUserCommand).resolves({});
});

describe('GET /me', () => {
  it('first call creates the profile from the Cognito user (name, email, picture, provider) and says so', async () => {
    const r = await call('GET /me');
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      sub: ME, name: 'Ada Lovelace', picture: 'https://lh3.googleusercontent.com/a/x', email: 'ada@example.com', emailPublic: false, created: true,
    });
    expect(cip.commandCalls(AdminGetUserCommand)[0].args[0].input).toEqual({ UserPoolId: 'us-east-1_P', Username: `Google_${ME}` });
    expect(table.get(`USER#${ME}|PROFILE`)).toMatchObject({ provider: 'google', createdAt: '2026-12-11T10:00:00.000Z', emailPublic: false });
    const again = await call('GET /me');
    expect(again.body.created).toBeUndefined();
    expect(cip.commandCalls(AdminGetUserCommand)).toHaveLength(1);
  });

  it('the name from Cognito goes through the same cleaner', async () => {
    cip.on(AdminGetUserCommand).resolves({ UserAttributes: [{ Name: 'name', Value: ' \u202EAda\u0007 ' }, { Name: 'email', Value: 'a@example.com' }] });
    expect((await call('GET /me')).body.name).toBe('Ada');
  });

  it('an email-code user gets provider email; a non-https picture is dropped', async () => {
    cip.on(AdminGetUserCommand).resolves({ UserAttributes: [{ Name: 'name', Value: 'Bo' }, { Name: 'email', Value: 'bo@example.com' }, { Name: 'email_verified', Value: 'true' }, { Name: 'picture', Value: 'javascript:alert(1)' }] });
    const r = await call('GET /me');
    expect(r.body.picture).toBeUndefined();
    expect(table.get(`USER#${ME}|PROFILE`)!.provider).toBe('email');
  });

  it('an unverified Cognito email is never stored: GET /me shows none', async () => {
    cip.on(AdminGetUserCommand).resolves({ UserAttributes: [{ Name: 'name', Value: 'Bo' }, { Name: 'email', Value: 'x@example.com' }, { Name: 'email_verified', Value: 'false' }] });
    expect((await call('GET /me')).body.email).toBe('');
    expect(table.get(`USER#${ME}|PROFILE`)!.email).toBe('');
  });

  it('a name made only of ZWJ/ZWNJ falls back to Reader', async () => {
    cip.on(AdminGetUserCommand).resolves({ UserAttributes: [{ Name: 'name', Value: '\u200D\u200C' }] });
    expect((await call('GET /me')).body.name).toBe('Reader');
  });

  it('no token, or a token of a deleted Cognito user, is 401 and creates nothing', async () => {
    expect((await call('GET /me', undefined, null)).status).toBe(401);
    cip.on(AdminGetUserCommand).rejects(Object.assign(new Error('x'), { name: 'UserNotFoundException' }));
    expect((await call('GET /me')).status).toBe(401);
    expect(table.size).toBe(0);
  });
});

describe('PUT /me', () => {
  beforeEach(() => { put(profile(ME)); put(profile(OTHER)); });

  it('PUT /me ignores a body sub and only edits the caller', async () => {
    const r = await call('PUT /me', { sub: OTHER, headline: '  Cloud Architect | DevOps  ', emailPublic: true });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ sub: ME, headline: 'Cloud Architect | DevOps', emailPublic: true });
    expect(table.get(`USER#${OTHER}|PROFILE`)).toEqual(profile(OTHER));
    expect(table.get(`USER#${ME}|PROFILE`)!.sub).toBe(ME);
  });

  it('profile fields over 120 chars → 400', async () => {
    expect((await call('PUT /me', { headline: 'x'.repeat(121) })).status).toBe(400);
    expect((await call('PUT /me', { headline: 'x'.repeat(120) })).status).toBe(200);
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(1);
  });

  it('strips control and bidi characters, clears empty optional fields, refuses an empty name and wrong types', async () => {
    await call('PUT /me', { city: 'Buea', country: 'Came\u0000roon\n', headline: '\u202Eevil\u202C x', role: '\u2066a\u2069\u200F' });
    expect(table.get(`USER#${ME}|PROFILE`)).toMatchObject({ city: 'Buea', country: 'Cameroon', headline: 'evil x', role: 'a' });
    // ZWJ/ZWNJ stay: Persian/Indic names and emoji sequences need them
    await call('PUT /me', { name: 'می\u200Cخواهم', headline: '\u{1F469}\u200D\u{1F4BB}' });
    expect(table.get(`USER#${ME}|PROFILE`)).toMatchObject({ name: 'می\u200Cخواهم', headline: '\u{1F469}\u200D\u{1F4BB}' });
    await call('PUT /me', { city: '   ' });
    expect(table.get(`USER#${ME}|PROFILE`)!.city).toBeUndefined();
    for (const b of [{ name: ' ' }, { name: '\u200D\u200C' }, { name: 5 }, { emailPublic: 'yes' }, [], 'nope']) expect((await call('PUT /me', b)).status).toBe(400);
  });

  it('invisible format characters are stripped (U+200B, U+2060, U+FEFF, U+061C, tags); a name of only those is refused', async () => {
    expect((await call('PUT /me', { name: '\u200B\u2060\uFEFF' })).status).toBe(400);
    await call('PUT /me', { headline: 'a\u200Bb\u2060c\uFEFFd\u061Ce\u{E0041}f' });
    expect(table.get(`USER#${ME}|PROFILE`)!.headline).toBe('abcdef');
  });

  it('a body over 8 KB is refused; no profile yet is 404', async () => {
    expect((await call('PUT /me', { name: 'a', pad: 'x'.repeat(9000) })).status).toBe(400);
    table.delete(`USER#${ME}|PROFILE`);
    expect((await call('PUT /me', { name: 'a' })).status).toBe(404);
  });
});

describe('DELETE /me', () => {
  const like = (art: string, sub: string) => ({ pk: `ART#${art}`, sk: `LIKE#${sub}`, gsi1pk: `USER#${sub}`, gsi1sk: `LIKE#2026-12-0${art.length}`, sub, articleId: art });

  it('DELETE /me removes likes and decrements counts', async () => {
    put(profile(ME)); put(profile(OTHER));
    put(like('a', ME)); put(like('bb', ME)); put(like('a', OTHER));
    put({ pk: 'ART#a', sk: 'STATS', likes: 2 }); put({ pk: 'ART#bb', sk: 'STATS', likes: 1 });
    put({ pk: 'ART#a', sk: 'CMT#1#c1#1#c1', gsi1pk: `USER#${ME}`, gsi1sk: 'CMT#2026', authorSub: ME });

    const r = await call('DELETE /me');
    expect(r.status).toBe(204);
    expect(table.has(`ART#a|LIKE#${ME}`)).toBe(false);
    expect(table.has(`ART#bb|LIKE#${ME}`)).toBe(false);
    expect(table.has(`ART#a|LIKE#${OTHER}`)).toBe(true);
    expect(table.get('ART#a|STATS')!.likes).toBe(1);
    expect(table.get('ART#bb|STATS')!.likes).toBe(0);
    expect(table.has(`USER#${ME}|PROFILE`)).toBe(false);
    expect(table.has(`USER#${OTHER}|PROFILE`)).toBe(true);
    expect(table.has('ART#a|CMT#1#c1#1#c1')).toBe(true); // comments stay; the author resolves to "Deleted user"
    expect(cip.commandCalls(AdminDeleteUserCommand)[0].args[0].input).toEqual({ UserPoolId: 'us-east-1_P', Username: `Google_${ME}` });
    // each like and its count change in one transaction
    for (const c of ddbMock.commandCalls(TransactWriteCommand)) expect(c.args[0].input.TransactItems).toHaveLength(2);
  });

  it('is idempotent: a retry after a partial run (stale GSI, Cognito user gone) still answers 204', async () => {
    put({ ...like('a', ME) }); // GSI still lists it …
    ddbMock.on(QueryCommand).resolves({ Items: [like('a', ME), like('gone', ME)] }); // … and one already deleted
    put({ pk: 'ART#a', sk: 'STATS', likes: 1 });
    cip.on(AdminDeleteUserCommand).rejects(Object.assign(new Error('x'), { name: 'UserNotFoundException' }));
    expect((await call('DELETE /me')).status).toBe(204);
    expect(table.get('ART#a|STATS')!.likes).toBe(0);
    expect(table.has('ART#gone|STATS')).toBe(false); // never decremented for a like that no longer exists
  });

  it('a transaction conflict (not a missing like) fails the request before the profile or Cognito user is touched', async () => {
    put(profile(ME)); put(like('a', ME)); put({ pk: 'ART#a', sk: 'STATS', likes: 1 });
    ddbMock.on(TransactWriteCommand).rejects(Object.assign(new Error('cancel'), {
      name: 'TransactionCanceledException', CancellationReasons: [{ Code: 'None' }, { Code: 'TransactionConflict' }],
    }));
    expect((await call('DELETE /me')).status).toBe(500);
    expect(table.has(`USER#${ME}|PROFILE`)).toBe(true);
    expect(table.has(`ART#a|LIKE#${ME}`)).toBe(true);
    expect(cip.commandCalls(AdminDeleteUserCommand)).toHaveLength(0);
  });

  it('Cognito user is deleted last', async () => {
    put(profile(ME));
    cip.on(AdminDeleteUserCommand).callsFake(() => { expect(table.has(`USER#${ME}|PROFILE`)).toBe(false); return {}; });
    expect((await call('DELETE /me')).status).toBe(204);
  });
});

describe('likes', () => {
  const ART = 'a1';
  const at = { id: ART };
  const live = (over: Item = {}) => ({ pk: `ART#${ART}`, sk: 'META', id: ART, slug: 'a-one', status: 'published', published: { title: 'A' }, ...over });
  beforeEach(() => { put(live()); put(profile(ME)); });

  it('liking twice keeps likes at 1', async () => {
    const first = await call('PUT /blog/articles/{id}/like', undefined, ME, at);
    expect(first).toEqual({ status: 200, body: { liked: true, likes: 1 } });
    const again = await call('PUT /blog/articles/{id}/like', undefined, ME, at);
    expect(again).toEqual({ status: 200, body: { liked: true, likes: 1 } });
    expect(table.get(`ART#${ART}|STATS`)!.likes).toBe(1);
    // R7-8 schema, the one DELETE /me cleans up
    expect(table.get(`ART#${ART}|LIKE#${ME}`)).toEqual({
      pk: `ART#${ART}`, sk: `LIKE#${ME}`, gsi1pk: `USER#${ME}`, gsi1sk: 'LIKE#2026-12-11T10:00:00.000Z', sub: ME, articleId: ART, createdAt: '2026-12-11T10:00:00.000Z',
    });
    // the article's liveness, the like and its count in one transaction
    const tx = ddbMock.commandCalls(TransactWriteCommand)[0].args[0].input.TransactItems!;
    expect(tx).toHaveLength(3);
    expect(tx[0].ConditionCheck).toMatchObject({ Key: { pk: `ART#${ART}`, sk: 'META' }, ExpressionAttributeValues: { ':pub': 'published' } });
    expect(tx[1].Put!.ConditionExpression).toBe('attribute_not_exists(pk)');
  });

  it('a like needs a profile (403, nothing written); unlike does not', async () => {
    table.delete(`USER#${ME}|PROFILE`);
    expect(await call('PUT /blog/articles/{id}/like', undefined, ME, at)).toEqual({ status: 403, body: { error: 'forbidden' } });
    expect(table.has(`ART#${ART}|LIKE#${ME}`)).toBe(false);
    expect((await call('DELETE /blog/articles/{id}/like', undefined, ME, at)).status).toBe(200);
  });

  it('unlike when not liked is a no-op', async () => {
    put({ pk: `ART#${ART}`, sk: 'STATS', likes: 4 });
    expect(await call('DELETE /blog/articles/{id}/like', undefined, ME, at)).toEqual({ status: 200, body: { liked: false, likes: 4 } });
    expect(table.get(`ART#${ART}|STATS`)!.likes).toBe(4);
    await call('PUT /blog/articles/{id}/like', undefined, ME, at);
    expect(await call('DELETE /blog/articles/{id}/like', undefined, ME, at)).toEqual({ status: 200, body: { liked: false, likes: 4 } });
    expect(table.has(`ART#${ART}|LIKE#${ME}`)).toBe(false);
  });

  it('like on an unpublished article → 404', async () => {
    put(live({ status: 'unlisted' }));
    expect((await call('PUT /blog/articles/{id}/like', undefined, ME, at)).status).toBe(404);
    expect((await call('DELETE /blog/articles/{id}/like', undefined, ME, at)).status).toBe(404);
    expect((await call('PUT /blog/articles/{id}/like', undefined, ME, { id: 'nope' })).status).toBe(404);
    expect(table.has(`ART#${ART}|LIKE#${ME}`)).toBe(false);
    expect(table.has(`ART#${ART}|STATS`)).toBe(false);
  });

  it('GET …/like says whether I liked it, with the count', async () => {
    put({ pk: `ART#${ART}`, sk: 'STATS', likes: 2 });
    expect((await call('GET /blog/articles/{id}/like', undefined, ME, at)).body).toEqual({ liked: false, likes: 2 });
    await call('PUT /blog/articles/{id}/like', undefined, ME, at);
    expect((await call('GET /blog/articles/{id}/like', undefined, ME, at)).body).toEqual({ liked: true, likes: 3 });
    expect((await call('GET /blog/articles/{id}/like', undefined, OTHER, at)).body).toEqual({ liked: false, likes: 3 });
  });

  it('any other cancellation (a conflict with a view count) is a 500, not a silent success', async () => {
    ddbMock.on(TransactWriteCommand).rejects(Object.assign(new Error('cancel'), {
      name: 'TransactionCanceledException', CancellationReasons: [{ Code: 'None' }, { Code: 'None' }, { Code: 'TransactionConflict' }],
    }));
    expect((await call('PUT /blog/articles/{id}/like', undefined, ME, at)).status).toBe(500);
  });

  it('a TransactionConflict (a view updating STATS) is retried once; a second conflict is a 500', async () => {
    const conflict = Object.assign(new Error('cancel'), {
      name: 'TransactionCanceledException', CancellationReasons: [{ Code: 'None' }, { Code: 'None' }, { Code: 'TransactionConflict' }],
    });
    let n = 0;
    ddbMock.on(TransactWriteCommand).callsFake((i) => {
      if (n++ === 0) throw conflict;
      for (const t of i.TransactItems as Item[]) { if (t.Put) put(t.Put.Item); if (t.Update) applyUpdate(t.Update); }
      return {};
    });
    expect(await call('PUT /blog/articles/{id}/like', undefined, ME, at)).toEqual({ status: 200, body: { liked: true, likes: 1 } });
    expect(n).toBe(2);
    ddbMock.on(TransactWriteCommand).rejects(conflict);
    expect((await call('DELETE /blog/articles/{id}/like', undefined, ME, at)).status).toBe(500);
    expect(ddbMock.commandCalls(TransactWriteCommand)).toHaveLength(4);
  });

  it('GET …/like on an article that is not live → 404', async () => {
    put(live({ status: 'unlisted' }));
    expect((await call('GET /blog/articles/{id}/like', undefined, ME, at)).status).toBe(404);
    expect((await call('GET /blog/articles/{id}/like', undefined, ME, { id: 'nope' })).status).toBe(404);
  });

  it('a malformed id is 400; no token is 401', async () => {
    expect((await call('PUT /blog/articles/{id}/like', undefined, ME, { id: 'ART#x' })).status).toBe(400);
    expect((await call('PUT /blog/articles/{id}/like', undefined, null, at)).status).toBe(401);
  });

  it('DELETE /me removes a like made here and gives the count back', async () => {
    await call('PUT /blog/articles/{id}/like', undefined, ME, at);
    expect((await call('DELETE /me')).status).toBe(204);
    expect(table.has(`ART#${ART}|LIKE#${ME}`)).toBe(false);
    expect(table.get(`ART#${ART}|STATS`)!.likes).toBe(0);
  });
});

describe('comments', () => {
  const ART = 'a1';
  const at = { id: ART };
  const live = (over: Item = {}) => ({ pk: `ART#${ART}`, sk: 'META', id: ART, slug: 'a-one', status: 'published', published: { title: 'A' }, ...over });
  const post = (body: unknown, sub = ME) => call('POST /blog/articles/{id}/comments', body, sub, at);
  const ids = (cid: string) => ({ articleId: ART, commentId: cid });
  const patch = (cid: string, body: unknown, sub = ME, groups?: string) => call('PATCH /comments/{articleId}/{commentId}', body, sub, ids(cid), groups);
  const del = (cid: string, sub = ME, groups?: string) => call('DELETE /comments/{articleId}/{commentId}', undefined, sub, ids(cid), groups);
  const stored = () => [...table.values()].filter((x) => String(x.sk).startsWith('CMT#'));
  const byId = (cid: string) => stored().find((x) => x.id === cid);
  const count = () => table.get(`ART#${ART}|STATS`)?.comments ?? 0;
  const writes = () => ddbMock.commandCalls(TransactWriteCommand).length + ddbMock.commandCalls(UpdateCommand)
    .filter((c) => !String(c.args[0].input.Key!.pk).startsWith('RL#')).length;
  /** A comment, then `clock` moves on so each one has its own createdAt. */
  const add = async (body: string, parentId?: string, sub = ME) => {
    const r = await post({ body, ...(parentId ? { parentId } : {}) }, sub);
    clock += 1000;
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body;
  };
  beforeEach(() => { put(live()); put(profile(ME, { name: 'Ada', headline: 'Builder' })); put(profile(OTHER, { name: 'Bo' })); });

  it('a new comment is 201 with its CommentDTO; comment, pointer, liveness and STATS +1 in one transaction', async () => {
    const r = await post({ body: 'Hello **world**' });
    expect(r.status).toBe(201);
    const iso = new Date(T0).toISOString();
    expect(r.body).toEqual({
      id: expect.stringMatching(/^[0-9A-Z]{26}$/), articleId: ART, rootId: r.body.id, depth: 1, body: 'Hello **world**',
      author: { sub: ME, name: 'Ada', headline: 'Builder' }, createdAt: iso,
    });
    expect(byId(r.body.id)).toMatchObject({
      sk: `CMT#${iso}#${r.body.id}#${iso}#${r.body.id}`, authorSub: ME, gsi1pk: `USER#${ME}`, gsi1sk: `CMT#${iso}`,
    });
    expect(table.get(`ART#${ART}|CID#${r.body.id}`)).toMatchObject({ cmtSk: byId(r.body.id)!.sk });
    expect(count()).toBe(1);
    const tx = ddbMock.commandCalls(TransactWriteCommand)[0].args[0].input.TransactItems!;
    expect(tx[0].ConditionCheck).toMatchObject({ Key: { pk: `ART#${ART}`, sk: 'META' } });
  });

  it('the body: control and format characters stripped, newlines kept, trimmed, 1–2,000 chars, ≤ 8 KB', async () => {
    const r = await post({ body: '  line one\r\n‮line​ two\u0007\n\n\tcode  ' });
    expect(r.body.body).toBe('line one\nline two\n\n\tcode');
    for (const b of [{ body: '' }, { body: ' \n​ ' }, { body: '\u200D\u200C' }, { body: 'x'.repeat(2001) }, { body: 5 }, {}, [], 'nope',
      { body: 'x', parentId: 'ART#x' }, { body: 'x', pad: 'y'.repeat(9000) }]) {
      expect((await post(b)).status, JSON.stringify(b).slice(0, 40)).toBe(400);
    }
    expect((await post({ body: 'x'.repeat(2000) })).status).toBe(201);
    expect(stored()).toHaveLength(2);
  });

  it('new comment publishes an author alert', async () => {
    const r = await post({ body: `Great read! ${'z'.repeat(300)}` });
    const msg = snsMock.commandCalls(PublishCommand)[0].args[0].input;
    expect(msg.TopicArn).toBe('arn:aws:sns:us-east-1:1:blog-author-alerts');
    expect(msg.Message).toBe(`New comment on "A" by Ada: ${`Great read! ${'z'.repeat(300)}`.slice(0, 200)} — https://example.com/blog/a-one/#comment-${r.body.id}`);
  });

  it('an alert that fails to publish does not fail the comment', async () => {
    snsMock.on(PublishCommand).rejects(new Error('sns down'));
    expect((await post({ body: 'still here' })).status).toBe(201);
    expect(stored()).toHaveLength(1);
  });

  it('reply to a depth-3 comment is stored at depth 3 under the same parent', async () => {
    const root = await add('root');
    const two = await add('two', root.id, OTHER);
    const three = await add('three', two.id);
    expect([two.depth, two.parentId, two.rootId]).toEqual([2, root.id, root.id]);
    expect([three.depth, three.parentId, three.rootId]).toEqual([3, two.id, root.id]);
    const four = await add('@Ada more', three.id, OTHER);
    expect([four.depth, four.parentId, four.rootId]).toEqual([3, two.id, root.id]);
    expect(byId(four.id)!.sk).toBe(`${byId(two.id)!.sk}#${four.createdAt}#${four.id}`);
    expect(byId(two.id)!.replies).toBe(2);
    expect(count()).toBe(4);
    // replies alert too
    expect(snsMock.commandCalls(PublishCommand)).toHaveLength(4);
  });

  it('parent from another article → 400; a missing parent → 400; nothing written', async () => {
    put({ ...live(), pk: 'ART#b2', id: 'b2', slug: 'b-two' });
    const other = await call('POST /blog/articles/{id}/comments', { body: 'there' }, ME, { id: 'b2' });
    expect(other.status).toBe(201);
    const before = stored().length;
    expect((await post({ body: 'reply', parentId: other.body.id })).status).toBe(400);
    expect((await post({ body: 'reply', parentId: '01JZZZZZZZZZZZZZZZZZZZZZZZ' })).status).toBe(400);
    expect(stored()).toHaveLength(before);
    expect(count()).toBe(0);
  });

  it('a reply to a [deleted] placeholder → 400, nothing written', async () => {
    const root = await add('root');
    await add('kid', root.id, OTHER);
    expect(await del(root.id)).toEqual({ status: 200, body: { deleted: true } });
    const before = stored().length;
    expect((await post({ body: 'reply', parentId: root.id })).status).toBe(400);
    expect(stored()).toHaveLength(before);
  });

  it('a comment on an article that is not live → 404; a caller with no profile yet → 403', async () => {
    put(live({ status: 'unlisted' }));
    expect((await post({ body: 'x' })).status).toBe(404);
    put(live());
    table.delete(`USER#${ME}|PROFILE`);
    expect((await post({ body: 'x' })).status).toBe(403);
    expect(stored()).toHaveLength(0);
  });

  it('6th comment within a minute → 429', async () => {
    for (let i = 0; i < 5; i++) expect((await post({ body: '' })).status).toBe(400); // invalid attempts do not count
    for (let i = 0; i < 5; i++) expect((await post({ body: `c${i}` })).status).toBe(201);
    expect(await post({ body: 'c5' })).toEqual({ status: 429, body: { error: 'rate_limited' } });
    expect((await post({ body: 'other user' }, OTHER)).status).toBe(201);
    clock += 60_000;
    expect((await post({ body: 'next minute' })).status).toBe(201);
    expect(stored()).toHaveLength(7);
    expect(table.get(`RL#cmt-min#${ME}|${Math.floor(T0 / 60_000) * 60}`)).toMatchObject({ n: 6, ttl: expect.any(Number) });
  });

  it('the 51st comment in a day → 429, even in a fresh minute', async () => {
    for (let i = 0; i < 50; i++) { expect((await post({ body: `c${i}` })).status).toBe(201); clock += 13_000; }
    clock += 60_000;
    expect((await post({ body: 'c50' })).status).toBe(429);
  });

  it('cannot edit or delete another user\'s comment', async () => {
    const mine = await add('mine');
    const before = writes();
    expect(await patch(mine.id, { body: 'hacked' }, OTHER)).toEqual({ status: 403, body: { error: 'forbidden' } });
    expect(await del(mine.id, OTHER)).toEqual({ status: 403, body: { error: 'forbidden' } });
    expect(writes()).toBe(before);
    expect(byId(mine.id)!.body).toBe('mine');
    expect(count()).toBe(1);
  });

  it('admin can delete any comment (but not edit it)', async () => {
    const mine = await add('mine');
    expect((await patch(mine.id, { body: 'admin edit' }, OTHER, '[admin]')).status).toBe(403);
    expect(await del(mine.id, OTHER, '[admin]')).toEqual({ status: 200, body: { deleted: false } });
    expect(byId(mine.id)).toBeUndefined();
    expect(count()).toBe(0);
  });

  it('edit own: new body and updatedAt; a deleted or unknown comment cannot be edited', async () => {
    const mine = await add('first');
    clock = T0 + 3_600_000;
    const r = await patch(mine.id, { body: ' second\u0000 ' });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ id: mine.id, body: 'second', createdAt: mine.createdAt, updatedAt: new Date(clock).toISOString(), author: { name: 'Ada' } });
    expect((await patch(mine.id, { body: '' })).status).toBe(400);
    const reply = await add('reply', mine.id, OTHER);
    expect(await del(mine.id)).toEqual({ status: 200, body: { deleted: true } }); // has a reply: kept as [deleted]
    expect((await patch(mine.id, { body: 'back' })).status).toBe(404);
    expect((await patch('01JZZZZZZZZZZZZZZZZZZZZZZZ', { body: 'x' })).status).toBe(404);
    expect(byId(reply.id)!.body).toBe('reply');
  });

  it('deleting a comment with replies keeps a [deleted] placeholder', async () => {
    const root = await add('root');
    const reply = await add('reply', root.id, OTHER);
    expect(count()).toBe(2);
    expect(await del(root.id)).toEqual({ status: 200, body: { deleted: true } });
    expect(byId(root.id)).toMatchObject({ deleted: true, body: '' });
    expect(byId(reply.id)).toBeDefined();
    expect(count()).toBe(1);
    expect((await del(root.id)).status).toBe(404); // already deleted
    // the reply has none: removed outright, with its pointer, and the parent's reply count goes down
    expect(await del(reply.id, OTHER)).toEqual({ status: 200, body: { deleted: false } });
    expect(byId(reply.id)).toBeUndefined();
    expect(table.has(`ART#${ART}|CID#${reply.id}`)).toBe(false);
    expect(byId(root.id)!.replies).toBe(0);
    expect(count()).toBe(0);
  });

  it('the refused 6th post does not use up the daily allowance (minute counter first)', async () => {
    for (let i = 0; i < 5; i++) expect((await post({ body: `c${i}` })).status).toBe(201);
    expect((await post({ body: 'c5' })).status).toBe(429);
    expect(table.get(`RL#cmt-day#${ME}|${Math.floor(T0 / 86_400_000) * 86_400}`)!.n).toBe(5);
  });

  it('a thread holds at most 50 replies (all levels): the 51st → 409 conflict, no write', async () => {
    const root = await add('root');
    const two = await add('two', root.id, OTHER);
    const three = await add('three', two.id);
    expect(byId(root.id)!.threadReplies).toBe(2);
    byId(root.id)!.threadReplies = 50;
    const before = stored().length;
    for (const parentId of [root.id, two.id, three.id]) {
      expect(await post({ body: 'one too many', parentId }, OTHER)).toEqual({ status: 409, body: { error: 'conflict' } });
    }
    expect(stored()).toHaveLength(before);
    expect(count()).toBe(3);
    expect(byId(two.id)!.replies).toBe(1);
    // a removed reply frees its place
    byId(root.id)!.threadReplies = 2;
    expect((await del(three.id)).status).toBe(200);
    expect(byId(root.id)!.threadReplies).toBe(1);
    expect((await del(two.id, OTHER)).status).toBe(200);
    expect(byId(root.id)).toMatchObject({ threadReplies: 0, replies: 0 });
  });

  it('editing a comment on an article that is no longer live → 404; deleting it still works', async () => {
    const mine = await add('mine');
    put(live({ status: 'unlisted' }));
    expect((await patch(mine.id, { body: 'late edit' })).status).toBe(404);
    expect(byId(mine.id)!.body).toBe('mine');
    expect((await del(mine.id)).status).toBe(200);
  });

  it('a reply that arrives between the read and the delete: read again, keep a [deleted] placeholder', async () => {
    const root = await add('root');
    beforeTx = () => { byId(root.id)!.replies = 1; }; // as if a reply was committed just now
    expect(await del(root.id)).toEqual({ status: 200, body: { deleted: true } });
    expect(byId(root.id)).toMatchObject({ deleted: true, body: '' });
    expect(ddbMock.commandCalls(TransactWriteCommand).length).toBe(3); // the post, the refused delete, the soft delete
  });

  it('a parent deleted between the read and the write → 400, nothing written', async () => {
    const root = await add('root');
    beforeTx = () => { table.delete(`ART#${ART}|${byId(root.id)!.sk}`); };
    expect((await post({ body: 'too late', parentId: root.id }, OTHER)).status).toBe(400);
    expect(stored()).toHaveLength(0);
    expect(count()).toBe(1);
  });

  it('a malformed id is 400; no token is 401', async () => {
    expect((await del('a#b')).status).toBe(400);
    expect((await call('PATCH /comments/{articleId}/{commentId}', { body: 'x' }, ME, { articleId: 'A B', commentId: 'x' })).status).toBe(400);
    expect((await post({ body: 'x' }, null as any)).status).toBe(401);
  });

  it('a TransactionConflict on a comment write is retried once', async () => {
    let n = 0;
    ddbMock.on(TransactWriteCommand).callsFake((i) => {
      if (n++ === 0) throw Object.assign(new Error('cancel'), { name: 'TransactionCanceledException', CancellationReasons: [{ Code: 'None' }, { Code: 'None' }, { Code: 'None' }, { Code: 'TransactionConflict' }] });
      for (const t of i.TransactItems as Item[]) { if (t.Put) put(t.Put.Item); if (t.Update) applyUpdate(t.Update); }
      return {};
    });
    expect((await post({ body: 'busy article' })).status).toBe(201);
    expect(n).toBe(2);
    expect(count()).toBe(1);
  });
});
