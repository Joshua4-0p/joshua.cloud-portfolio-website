import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { OidcClient } from 'oidc-client-ts';
import { currentUser, getAccessToken, ISSUER, signIn } from './auth';

const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const jwt = (claims: object) => `${b64({ alg: 'none' })}.${b64(claims)}.sig`;

describe('auth', () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_COGNITO_DOMAIN = 'auth.example.com';
    process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID = 'test-client';
    localStorage.clear();
  });
  afterEach(() => vi.unstubAllGlobals());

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

  it('authorize URL carries identity_provider=Google on the portfolio site', async () => {
    // Keep the built URL, then stop before oidc-client-ts navigates (jsdom has no navigation).
    let url = '';
    const create = OidcClient.prototype.createSigninRequest;
    const spy = vi.spyOn(OidcClient.prototype, 'createSigninRequest').mockImplementation(async function (this: OidcClient, args) {
      url = (await create.call(this, args)).url;
      throw new Error('stop');
    });
    try { await expect(signIn('/x')).rejects.toThrow('stop'); } finally { spy.mockRestore(); }
    const q = new URL(url).searchParams;
    expect(q.get('identity_provider')).toBe('Google');
    expect(q.get('redirect_uri')).toMatch(/\/account\/$/);
  });

  it('safePath: control characters in the return path fall back to /', async () => {
    const states: unknown[] = [];
    const spy = vi.spyOn(OidcClient.prototype, 'createSigninRequest').mockImplementation(async (args) => { states.push(args.state); throw new Error('stop'); });
    try {
      for (const p of ['/\t/evil.example', '/a\nb', '/ok?x=1']) await expect(signIn(p)).rejects.toThrow('stop');
    } finally { spy.mockRestore(); }
    expect(states).toEqual(['/', '/', '/ok?x=1']);
  });

  describe('refresh failure', () => {
    const KEY = `oidc.user:${ISSUER}:test-client`;
    const expired = () => localStorage.setItem(KEY, JSON.stringify({
      id_token: jwt({ sub: 'u1' }), access_token: jwt({ sub: 'u1', exp: 1 }), refresh_token: 'r',
      token_type: 'Bearer', scope: 'openid', profile: { sub: 'u1' }, expires_at: 1,
    }));

    it('keeps the session through a network error so a later call can retry', async () => {
      expired();
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
      expect(await getAccessToken()).toBeNull();
      expect(localStorage.getItem(KEY)).not.toBeNull();
    });

    it('signs out when the token endpoint refuses the refresh token', async () => {
      expired();
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"error":"invalid_grant"}', { status: 400, headers: { 'content-type': 'application/json' } })));
      expect(await getAccessToken()).toBeNull();
      expect(localStorage.getItem(KEY)).toBeNull();
    });
  });
});
