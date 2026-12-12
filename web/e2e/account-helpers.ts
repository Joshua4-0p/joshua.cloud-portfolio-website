import type { Page, Route } from '@playwright/test';
import { jwt } from './admin-helpers';

// Shared by the account and likes specs (Tasks 26–27). Fake hosts from scripts/build-e2e.mjs: Cognito at auth.example.com, client
// e2e-site-client, the blog API at blog.example.execute-api…; all mocked here, nothing real is reached.
export const API = /blog\.example\.execute-api\.us-east-1\.amazonaws\.com/;
export const AUTH = /^https:\/\/auth\.example\.com\//;
export const ISSUER = 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_PDZIZtYgE';
export const KEY = `oidc.user:${ISSUER}:e2e-site-client`;
export const SUB = '0b5f7c2e-1111-4a2b-9c3d-123456789abc';
export const ARTICLE = '/blog/hello-cloud/';

/** The session oidc-client-ts would have stored after a sign-in. `access` adds access-token claims (e.g. cognito:groups). */
export async function seedSession(page: Page, profile: Record<string, unknown> = { sub: SUB, name: 'Ada Lovelace' }, access: Record<string, unknown> = {}) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const user = {
    id_token: jwt(profile), access_token: jwt({ sub: profile.sub ?? SUB, username: `Google_${profile.sub ?? SUB}`, exp, ...access }), refresh_token: 'r',
    token_type: 'Bearer', scope: 'openid email profile', expires_at: exp, profile,
  };
  // once per tab, so signing out really signs out
  await page.addInitScript(([k, v]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, v); sessionStorage.setItem('seeded', '1'); } }, [KEY, JSON.stringify(user)]);
}

/** The sign-in panel, and its "Continue with Google" button. */
export const panel = (page: Page) => page.getByRole('dialog', { name: 'SIGN IN' });
export const google = (page: Page) => panel(page).getByRole('button', { name: 'Continue with Google' });

/**
 * Cognito's managed login: /oauth2/authorize answers each sign-in with `next()` (code or error) by redirecting back to
 * the callback; /oauth2/token returns tokens for the code; /logout lands on the home page.
 */
export async function cognito(page: Page, next: () => Record<string, string> = () => ({ code: 'c1' })) {
  const seen = { authorize: 0, logout: 0, idp: [] as (string | null)[] };
  await page.route(AUTH, async (route: Route) => {
    const u = new URL(route.request().url());
    const cors = { 'access-control-allow-origin': '*' };
    if (u.pathname === '/oauth2/authorize') {
      seen.authorize++;
      seen.idp.push(u.searchParams.get('identity_provider'));
      const back = new URLSearchParams({ ...next(), state: u.searchParams.get('state')! });
      return route.fulfill({ status: 302, headers: { location: `${u.searchParams.get('redirect_uri')}?${back}` } });
    }
    if (u.pathname === '/oauth2/token') {
      const exp = Math.floor(Date.now() / 1000) + 3600;
      return route.fulfill({ headers: cors, json: {
        id_token: jwt({ sub: SUB, name: 'Ada Lovelace', email: 'ada@example.com', iss: ISSUER, aud: 'e2e-site-client', exp }),
        access_token: jwt({ sub: SUB, username: `Google_${SUB}`, exp }), refresh_token: 'r', token_type: 'Bearer', expires_in: 3600,
      } });
    }
    if (u.pathname === '/oauth2/revoke') return route.fulfill({ status: 200, headers: cors, body: '' });
    if (u.pathname === '/logout') { seen.logout++; return route.fulfill({ status: 302, headers: { location: u.searchParams.get('logout_uri')! } }); }
    return route.fulfill({ status: 404 });
  });
  return seen;
}
