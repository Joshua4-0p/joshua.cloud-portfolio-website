import { describe, it, expect } from 'vitest';
import { claims, isAdmin, parseJson } from './http';

const ev = (c: Record<string, unknown> | null, body?: string): any => ({
  requestContext: c ? { authorizer: { jwt: { claims: c } } } : {}, body, isBase64Encoded: false,
});

describe('http', () => {
  it('claims reads groups from string or array', () => {
    expect(claims(ev({ sub: 'u1', 'cognito:groups': '[admin]' }))!.groups).toEqual(['admin']);
    expect(claims(ev({ sub: 'u1', 'cognito:groups': ['admin', 'x'] }))!.groups).toEqual(['admin', 'x']);
    expect(claims(ev({ sub: 'u1' }))!.groups).toEqual([]);
    expect(claims(ev(null))).toBeNull();
  });
  it('claims reads the access-token username (R7-2)', () => {
    expect(claims(ev({ sub: 'u1', username: 'Google_123' }))!.username).toBe('Google_123');
    expect(claims(ev({ sub: 'u1', 'cognito:username': 'ada' }))!.username).toBe('ada');
  });
  it('parseJson rejects bodies over maxBytes and non-JSON', () => {
    expect(parseJson(ev(null, '{"a":1}'), 100)).toEqual({ a: 1 });
    expect(parseJson(ev(null, '{"a":"' + 'x'.repeat(50) + '"}'), 10)).toBeNull();
    expect(parseJson(ev(null, 'nope'), 100)).toBeNull();
    expect(parseJson(ev(null, undefined), 100)).toBeNull();
  });
  it('isAdmin false without admin group', () => {
    expect(isAdmin({ sub: 'u', groups: [] })).toBe(false);
    expect(isAdmin({ sub: 'u', groups: ['admin'] })).toBe(true);
  });
});
