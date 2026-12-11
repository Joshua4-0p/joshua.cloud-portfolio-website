import { describe, it, expect } from 'vitest';
import { parseSessionHint, initials, hintGroups } from './session-hint';

const entry = (o: object) => JSON.stringify({ profile: { sub: 'u1', name: 'Ada Lovelace', picture: 'https://lh3.googleusercontent.com/a' }, ...o });

describe('session hint', () => {
  it('signed in while the access token is valid or a refresh token exists', () => {
    expect(parseSessionHint(entry({ expires_at: 200 }), 100)).toEqual({ sub: 'u1', name: 'Ada Lovelace', picture: 'https://lh3.googleusercontent.com/a' });
    expect(parseSessionHint(entry({ expires_at: 50, refresh_token: 'r' }), 100)?.sub).toBe('u1');
    expect(parseSessionHint(entry({ expires_at: 50 }), 100)).toBeNull();
  });

  it('absent, malformed or profile-less entries are signed out; non-https pictures are dropped', () => {
    for (const raw of [null, '', '{', '{"expires_at":999}']) expect(parseSessionHint(raw, 100)).toBeNull();
    expect(parseSessionHint(JSON.stringify({ expires_at: 200, profile: { sub: 'u', picture: 'javascript:x' } }), 100)).toEqual({ sub: 'u' });
  });

  it('groups come from the stored access token (a hint for showing admin controls; the API decides)', () => {
    const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const token = (claims: object) => `${b64({ alg: 'none' })}.${b64(claims)}.sig`;
    expect(hintGroups(entry({ expires_at: 200, access_token: token({ 'cognito:groups': ['admin'] }) }))).toEqual(['admin']);
    expect(hintGroups(entry({ expires_at: 200, access_token: token({ sub: 'u1' }) }))).toEqual([]);
    for (const raw of [null, '{', entry({ access_token: 'garbage' }), entry({ access_token: token({ 'cognito:groups': 'admin' }) })]) {
      expect(hintGroups(raw)).toEqual([]);
    }
  });

  it('initials', () => {
    expect(initials('Ada Lovelace')).toBe('AL');
    expect(initials('  émile ')).toBe('É');
    expect(initials('')).toBe('?');
  });
});
