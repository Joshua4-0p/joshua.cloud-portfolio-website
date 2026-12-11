import { describe, it, expect } from 'vitest';
import { parseSessionHint, initials } from './session-hint';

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

  it('initials', () => {
    expect(initials('Ada Lovelace')).toBe('AL');
    expect(initials('  émile ')).toBe('É');
    expect(initials('')).toBe('?');
  });
});
