// Cognito sign-in (auth code + PKCE) via oidc-client-ts. Browser only: nothing runs at import time.
// Storage (spec §8.6): oidc-client-ts keeps the whole User (ID/access/refresh tokens) as one localStorage entry so the
// session survives tabs and visits; Cognito refresh-token rotation is on. Tokens are written nowhere else.
import { ErrorResponse, UserManager, WebStorageStateStore, type User } from 'oidc-client-ts';

export const ISSUER = 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_PDZIZtYgE';
const isAdminSite = () => process.env.NEXT_PUBLIC_SITE_TARGET === 'admin';
const clientId = () => process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID ?? '';
const domain = () => `https://${process.env.NEXT_PUBLIC_COGNITO_DOMAIN}`;

let mgr: UserManager | undefined;
function manager(): UserManager {
  if (mgr) return mgr;
  const d = domain();
  mgr = new UserManager({
    authority: ISSUER,
    client_id: clientId(),
    redirect_uri: `${location.origin}${isAdminSite() ? '/' : '/account/'}`,
    post_logout_redirect_uri: `${location.origin}/`,
    response_type: 'code',
    scope: 'openid email profile',
    // Cognito's discovery document has no end_session_endpoint, so the metadata is given in full (no discovery fetch).
    metadata: {
      issuer: ISSUER,
      jwks_uri: `${ISSUER}/.well-known/jwks.json`,
      authorization_endpoint: `${d}/oauth2/authorize`,
      token_endpoint: `${d}/oauth2/token`,
      userinfo_endpoint: `${d}/oauth2/userInfo`,
      revocation_endpoint: `${d}/oauth2/revoke`,
      end_session_endpoint: `${d}/logout`,
    },
    userStore: new WebStorageStateStore({ store: localStorage }),
    automaticSilentRenew: false, // getAccessToken refreshes on demand
    loadUserInfo: false, // the ID token already carries name/email/picture
    // The admin client is Google only: skip the managed login chooser.
    extraQueryParams: isAdminSite() ? { identity_provider: 'Google' } : undefined,
  });
  return mgr;
}

const claims = (jwt: string): Record<string, unknown> => {
  try {
    const p = jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(p), (c) => c.charCodeAt(0))));
  } catch {
    return {};
  }
};
// Only same-origin paths: never redirect off-site after sign-in.
const safePath = (p: unknown) => (typeof p === 'string' && /^\/(?![/\\])/.test(p) ? p : '/');

export async function signIn(returnTo = location.pathname + location.search): Promise<void> {
  await manager().signinRedirect({ state: safePath(returnTo) });
}

/** Revokes the refresh token (best effort), forgets the session, then ends the Cognito session via /logout. */
export async function signOut(): Promise<void> {
  const m = manager();
  try { await m.revokeTokens(['refresh_token']); } catch { /* offline or already revoked: still sign out locally */ }
  await m.removeUser();
  const q = new URLSearchParams({ client_id: clientId(), logout_uri: `${location.origin}/` });
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- Cognito's /logout, an external URL
  location.assign(`${domain()}/logout?${q}`);
}

/** Completes the redirect from Cognito and returns the path the user started from. */
export async function handleCallback(): Promise<string> {
  const user = await manager().signinRedirectCallback();
  return safePath(user.state);
}

let refreshing: Promise<User | null> | null = null;
/** A valid access token, refreshed with the refresh token when it is (nearly) expired; null when signed out. */
export async function getAccessToken(): Promise<string | null> {
  try {
    const m = manager();
    const user = await m.getUser();
    if (!user) return null;
    if ((user.expires_in ?? 0) > 30) return user.access_token;
    if (!user.refresh_token) { await m.removeUser(); return null; }
    // One refresh at a time: with rotation, a second refresh with the same token would be refused.
    refreshing ??= m.signinSilent().finally(() => { refreshing = null; });
    return (await refreshing)?.access_token ?? null;
  } catch (e) {
    // Only an OIDC error from the token endpoint (e.g. invalid_grant) ends the session. Network errors and timeouts
    // keep the stored refresh token so the next call retries (offline autosave must not sign the owner out).
    if (e instanceof ErrorResponse) try { await manager().removeUser(); } catch { /* storage unavailable */ }
    return null;
  }
}

export interface CurrentUser { sub: string; email?: string; name?: string; picture?: string; groups: string[] }
export async function currentUser(): Promise<CurrentUser | null> {
  const token = await getAccessToken();
  if (!token) return null;
  const user = await manager().getUser();
  if (!user) return null;
  const p = user.profile;
  const groups = claims(token)['cognito:groups'];
  return {
    sub: p.sub, email: p.email, name: p.name, picture: p.picture,
    groups: Array.isArray(groups) ? groups.filter((g): g is string => typeof g === 'string') : [],
  };
}

/** Fires on sign-in, refresh and sign-out, in this tab and in others. Returns an unsubscribe function. */
export function onAuthChange(cb: () => void): () => void {
  const m = manager();
  const onStorage = (e: StorageEvent) => { if (e.key?.startsWith('oidc.user:')) cb(); };
  m.events.addUserLoaded(cb);
  m.events.addUserUnloaded(cb);
  addEventListener('storage', onStorage);
  return () => {
    m.events.removeUserLoaded(cb);
    m.events.removeUserUnloaded(cb);
    removeEventListener('storage', onStorage);
  };
}
