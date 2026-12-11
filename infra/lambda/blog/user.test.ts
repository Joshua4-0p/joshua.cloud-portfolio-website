import { describe, it, expect, beforeEach } from 'vitest';
import { mockClient } from 'aws-sdk-client-mock';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand, UpdateCommand, DeleteCommand, QueryCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { CognitoIdentityProviderClient, AdminGetUserCommand, AdminDeleteUserCommand } from '@aws-sdk/client-cognito-identity-provider';
import { makeUserHandler } from './user';

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const cognito = new CognitoIdentityProviderClient({});
const ddbMock = mockClient(ddb);
const cip = mockClient(cognito);
const handler = makeUserHandler({ ddb, cognito, tableName: 'T', userPoolId: 'us-east-1_P', now: () => Date.parse('2026-12-11T10:00:00Z') });

type Item = Record<string, any>;
let table: Map<string, Item>;
const k = (i: Item) => `${i.pk}|${i.sk}`;
const put = (i: Item) => table.set(k(i), i);
const ME = 'u-1', OTHER = 'u-2';

const call = async (routeKey: string, body?: unknown, sub: string | null = ME, pathParameters?: Record<string, string>) => {
  const r: any = await handler({
    routeKey, pathParameters, headers: {}, isBase64Encoded: false, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    requestContext: sub ? { authorizer: { jwt: { claims: { sub, username: `Google_${sub}` } } } } : {},
  } as any);
  return { status: r.statusCode as number, body: r.body ? JSON.parse(r.body) : undefined };
};
const profile = (sub: string, over: Item = {}) => ({
  pk: `USER#${sub}`, sk: 'PROFILE', sub, name: sub, provider: 'google', email: `${sub}@example.com`, emailPublic: false,
  createdAt: '2026-12-01T00:00:00.000Z', ...over,
});

beforeEach(() => {
  ddbMock.reset(); cip.reset();
  table = new Map();
  ddbMock.on(GetCommand).callsFake((i) => ({ Item: table.get(k(i.Key)) }));
  ddbMock.on(PutCommand).callsFake((i) => {
    if (table.has(k(i.Item))) throw Object.assign(new Error('cond'), { name: 'ConditionalCheckFailedException' });
    put(i.Item);
    return {};
  });
  // SET #a = :a … REMOVE #b …, honouring attribute_exists(pk)
  ddbMock.on(UpdateCommand).callsFake((i) => {
    const cur = table.get(k(i.Key));
    if (!cur) throw Object.assign(new Error('cond'), { name: 'ConditionalCheckFailedException' });
    const names = i.ExpressionAttributeNames ?? {}, vals = i.ExpressionAttributeValues ?? {};
    const set = /SET (.*?)(?: REMOVE |$)/.exec(i.UpdateExpression)?.[1] ?? '', rm = /REMOVE (.*)$/.exec(i.UpdateExpression)?.[1] ?? '';
    for (const a of set.split(', ').filter(Boolean)) { const [n, v] = a.split(' = '); cur[names[n]] = vals[v]; }
    for (const n of rm.split(', ').filter(Boolean)) delete cur[names[n]];
    return { Attributes: cur };
  });
  ddbMock.on(DeleteCommand).callsFake((i) => { table.delete(k(i.Key)); return {}; });
  ddbMock.on(QueryCommand).callsFake((i) => ({
    Items: [...table.values()].filter((x) => x.gsi1pk === i.ExpressionAttributeValues[':pk'] && String(x.gsi1sk).startsWith(i.ExpressionAttributeValues[':sk'])),
  }));
  // Honours each item's condition (ConditionCheck = the article is live, Put = attribute_not_exists, Delete =
  // attribute_exists) and cancels with per-item reasons, as DynamoDB does; Update ADDs :d to likes.
  ddbMock.on(TransactWriteCommand).callsFake((i) => {
    const items = i.TransactItems as Item[];
    const holds = (t: Item) => {
      if (t.ConditionCheck) { const a = table.get(k(t.ConditionCheck.Key)); return a?.status === 'published' && !!a.published && !!a.slug; }
      if (t.Put) return !table.has(k(t.Put.Item));
      if (t.Delete) return table.has(k(t.Delete.Key));
      return true;
    };
    const codes = items.map((t) => (holds(t) ? 'None' : 'ConditionalCheckFailed'));
    if (codes.includes('ConditionalCheckFailed')) {
      throw Object.assign(new Error('cancel'), { name: 'TransactionCanceledException', CancellationReasons: codes.map((Code) => ({ Code })) });
    }
    for (const t of items) {
      if (t.Put) put(t.Put.Item);
      if (t.Delete) table.delete(k(t.Delete.Key));
      if (t.Update) {
        const cur = table.get(k(t.Update.Key)) ?? { ...t.Update.Key };
        cur.likes = (cur.likes ?? 0) + t.Update.ExpressionAttributeValues[':d'];
        table.set(k(cur), cur);
      }
    }
    return {};
  });
  cip.on(AdminGetUserCommand).resolves({
    Username: `Google_${ME}`,
    UserAttributes: [
      { Name: 'sub', Value: ME }, { Name: 'name', Value: 'Ada Lovelace' }, { Name: 'email', Value: 'ada@example.com' },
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
    cip.on(AdminGetUserCommand).resolves({ UserAttributes: [{ Name: 'name', Value: 'Bo' }, { Name: 'email', Value: 'bo@example.com' }, { Name: 'picture', Value: 'javascript:alert(1)' }] });
    const r = await call('GET /me');
    expect(r.body.picture).toBeUndefined();
    expect(table.get(`USER#${ME}|PROFILE`)!.provider).toBe('email');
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
    for (const b of [{ name: ' ' }, { name: 5 }, { emailPublic: 'yes' }, [], 'nope']) expect((await call('PUT /me', b)).status).toBe(400);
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
