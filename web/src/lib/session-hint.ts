// Synchronous "am I signed in?" for public pages (ruling R7-5): reads the localStorage entry oidc-client-ts keeps,
// without loading oidc-client-ts. A hint, not proof: the API still checks the token. Dependency-free on purpose.

export const ISSUER = 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_PDZIZtYgE';
export const sessionKey = () => `oidc.user:${ISSUER}:${process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID ?? ''}`;

export interface SessionHint { sub: string; name?: string; picture?: string }

/** The raw stored entry (a stable string, so it can be a useSyncExternalStore snapshot); null when absent or unreadable. */
export function readSessionEntry(): string | null {
  try { return localStorage.getItem(sessionKey()); } catch { return null; }
}

/** Signed in = an entry whose access token is still valid, or that holds a refresh token to get a new one. */
export function parseSessionHint(raw: string | null, nowS = Date.now() / 1000): SessionHint | null {
  if (!raw) return null;
  try {
    const u = JSON.parse(raw);
    const p = u?.profile;
    if (typeof p?.sub !== 'string' || !(u.expires_at > nowS || u.refresh_token)) return null;
    return {
      sub: p.sub,
      ...(typeof p.name === 'string' && p.name ? { name: p.name } : {}),
      ...(typeof p.picture === 'string' && p.picture.startsWith('https://') ? { picture: p.picture } : {}),
    };
  } catch {
    return null;
  }
}

/** The stored access token's `cognito:groups` (to show the admin's Delete on others' comments; the API decides). */
export function hintGroups(raw: string | null): string[] {
  try {
    const p = String(JSON.parse(raw ?? '').access_token).split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const g = JSON.parse(atob(p))['cognito:groups'];
    return Array.isArray(g) ? g.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Same-tab changes are announced with this event (the `storage` event fires only in other tabs). */
export const SESSION_EVENT = 'blog:session';
export function subscribeSession(cb: () => void): () => void {
  addEventListener('storage', cb);
  addEventListener(SESSION_EVENT, cb);
  return () => { removeEventListener('storage', cb); removeEventListener(SESSION_EVENT, cb); };
}

/** Opens the sign-in panel (mounted once, in Nav); after sign-in the reader returns to `returnTo`, by default right here. */
export const SIGN_IN_EVENT = 'blog:signin';
export function openSignIn(returnTo?: string): void {
  dispatchEvent(new CustomEvent(SIGN_IN_EVENT, { detail: returnTo ?? location.pathname + location.search + location.hash }));
}

/** Initials for an avatar without a picture: "Ada Lovelace" → "AL". */
export const initials = (name = '') =>
  name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((w) => [...w][0]!.toUpperCase()).join('') || '?';
