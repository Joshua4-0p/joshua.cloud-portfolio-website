import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';

export const json = (status: number, body: unknown, headers: Record<string, string> = {}): APIGatewayProxyResultV2 => ({
  statusCode: status,
  headers: { 'content-type': 'application/json', ...headers },
  body: JSON.stringify(body),
});

export function parseJson<T>(event: APIGatewayProxyEventV2, maxBytes: number): T | null {
  const raw = event.body;
  if (!raw) return null;
  const body = event.isBase64Encoded ? Buffer.from(raw, 'base64').toString('utf8') : raw;
  if (Buffer.byteLength(body) > maxBytes) return null;
  try { return JSON.parse(body) as T; } catch { return null; }
}

/** `username` is the Cognito user name (access-token claim `username`; ID tokens say `cognito:username`), for Admin* calls. */
export interface Claims { sub: string; username?: string; email?: string; name?: string; groups: string[] }

export function claims(event: APIGatewayProxyEventV2): Claims | null {
  const c = (event.requestContext as any)?.authorizer?.jwt?.claims;
  if (!c || typeof c.sub !== 'string') return null;
  const g = c['cognito:groups'];
  // API Gateway flattens the array to the string "[a b]"
  const groups = Array.isArray(g) ? g.map(String)
    : typeof g === 'string' ? g.replace(/^\[|\]$/g, '').split(/[\s,]+/).filter(Boolean) : [];
  const username = c.username ?? c['cognito:username'];
  return {
    sub: c.sub,
    username: typeof username === 'string' ? username : undefined,
    email: typeof c.email === 'string' ? c.email : undefined,
    name: typeof c.name === 'string' ? c.name : undefined,
    groups,
  };
}

export const isAdmin = (c: Claims): boolean => c.groups.includes('admin');

export const routeKey = (event: APIGatewayProxyEventV2): string => event.routeKey;
