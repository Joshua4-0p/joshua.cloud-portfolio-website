import { UpdateCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

/**
 * Fixed-window rate limit (design §6 "Rate limit", ruling R7-10): one counter item `RL#<scope>#<who>` / `<windowStart>`
 * per window, bumped with an atomic ADD and expired by TTL. True while this hit is within `limit` for the window.
 * ponytail: a fixed window allows up to 2× the limit across a window boundary; a sliding window if that ever matters.
 */
export async function hit(ddb: DynamoDBDocumentClient, TableName: string, scope: string, who: string, limit: number, windowS: number, now: number): Promise<boolean> {
  const start = Math.floor(now / 1000 / windowS) * windowS;
  const r = await ddb.send(new UpdateCommand({
    TableName, Key: { pk: `RL#${scope}#${who}`, sk: String(start) },
    UpdateExpression: 'SET #ttl = :ttl ADD n :one', ExpressionAttributeNames: { '#ttl': 'ttl' },
    ExpressionAttributeValues: { ':one': 1, ':ttl': start + windowS + 60 }, ReturnValues: 'UPDATED_NEW',
  }));
  return (r.Attributes?.n ?? 0) <= limit;
}
