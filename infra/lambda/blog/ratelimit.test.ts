import { describe, it, expect, beforeEach } from 'vitest';
import { mockClient } from 'aws-sdk-client-mock';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { hit } from './ratelimit';

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const ddbMock = mockClient(ddb);
let counters: Map<string, number>;

beforeEach(() => {
  ddbMock.reset();
  counters = new Map();
  ddbMock.on(UpdateCommand).callsFake((i) => {
    const k = `${i.Key.pk}|${i.Key.sk}`;
    counters.set(k, (counters.get(k) ?? 0) + i.ExpressionAttributeValues[':one']);
    return { Attributes: { n: counters.get(k) } };
  });
});

const T0 = Date.parse('2026-12-11T10:00:00Z');

describe('hit (fixed-window RL# counter)', () => {
  it('allows up to the limit in one window, refuses the next', async () => {
    for (let i = 0; i < 5; i++) expect(await hit(ddb, 'T', 'cmt-min', 'u1', 5, 60, T0 + i * 1000)).toBe(true);
    expect(await hit(ddb, 'T', 'cmt-min', 'u1', 5, 60, T0 + 59_999)).toBe(false);
    expect(await hit(ddb, 'T', 'cmt-min', 'u2', 5, 60, T0)).toBe(true); // per who
    expect(await hit(ddb, 'T', 'other', 'u1', 5, 60, T0)).toBe(true); // per scope
  });

  it('a new window starts a new count (window boundary)', async () => {
    for (let i = 0; i < 6; i++) await hit(ddb, 'T', 'cmt-min', 'u1', 5, 60, T0 + 59_000);
    expect(await hit(ddb, 'T', 'cmt-min', 'u1', 5, 60, T0 + 60_000)).toBe(true);
    const keys = ddbMock.commandCalls(UpdateCommand).map((c) => c.args[0].input.Key);
    expect(keys[0]).toEqual({ pk: 'RL#cmt-min#u1', sk: String(T0 / 1000) });
    expect(keys.at(-1)).toEqual({ pk: 'RL#cmt-min#u1', sk: String(T0 / 1000 + 60) });
  });

  it('one atomic ADD with a ttl after the window ends', async () => {
    await hit(ddb, 'T', 'view', 'abc', 60, 600, T0 + 123_000);
    const input = ddbMock.commandCalls(UpdateCommand)[0].args[0].input;
    expect(input.TableName).toBe('T');
    expect(input.UpdateExpression).toMatch(/ADD n :one/);
    const start = Math.floor((T0 + 123_000) / 1000 / 600) * 600;
    expect(input.Key).toEqual({ pk: 'RL#view#abc', sk: String(start) });
    expect(input.ExpressionAttributeValues![':ttl']).toBeGreaterThanOrEqual(start + 600);
    expect(input.ExpressionAttributeValues![':ttl']).toBeLessThanOrEqual(start + 600 + 3600);
  });
});
