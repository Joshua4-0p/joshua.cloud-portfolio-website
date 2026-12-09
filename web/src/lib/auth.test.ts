import { describe, it, expect, beforeEach } from 'vitest';
import { currentUser, ISSUER } from './auth';

const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const jwt = (claims: object) => `${b64({ alg: 'none' })}.${b64(claims)}.sig`;

describe('auth', () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_COGNITO_DOMAIN = 'auth.example.com';
    process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID = 'test-client';
    localStorage.clear();
  });

  it('currentUser parses cognito:groups from the access token', async () => {
    const exp = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem(`oidc.user:${ISSUER}:test-client`, JSON.stringify({
      id_token: jwt({ sub: 'u1' }),
      access_token: jwt({ sub: 'u1', 'cognito:groups': ['admin', 'writers'], exp }),
      refresh_token: 'r', token_type: 'Bearer', scope: 'openid email profile',
      profile: { sub: 'u1', email: 'a@example.com', name: 'Ada', picture: 'https://lh3.googleusercontent.com/a' },
      expires_at: exp,
    }));
    expect(await currentUser()).toEqual({
      sub: 'u1', email: 'a@example.com', name: 'Ada', picture: 'https://lh3.googleusercontent.com/a', groups: ['admin', 'writers'],
    });
  });

  it('currentUser is null when signed out', async () => {
    expect(await currentUser()).toBeNull();
  });
});
