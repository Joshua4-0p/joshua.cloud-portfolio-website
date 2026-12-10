// Blog API client. Base URL: NEXT_PUBLIC_BLOG_API (the admin site sets it to the admin API). Never throws.
// ../auth (oidc-client-ts) is imported only for auth:true calls, so public pages do not ship it.

export type ApiResult<T> = { ok: true; data: T; etag?: string } | { ok: false; status: number; error: string; body?: unknown };
export type ApiInit = RequestInit & { auth?: boolean; ifMatch?: number; timeoutMs?: number };

export async function blogApi<T>(path: string, init: ApiInit = {}): Promise<ApiResult<T>> {
  const { auth, ifMatch, timeoutMs = 15_000, headers, signal, ...rest } = init;
  try {
    const h = new Headers(headers);
    if (ifMatch !== undefined) h.set('if-match', String(ifMatch));
    if (typeof rest.body === 'string' && !h.has('content-type')) h.set('content-type', 'application/json');
    if (auth) {
      const token = await (await import('../auth')).getAccessToken();
      if (token) h.set('authorization', `Bearer ${token}`);
    }
    const timeout = AbortSignal.timeout(timeoutMs);
    const base = (process.env.NEXT_PUBLIC_BLOG_API ?? '').replace(/\/$/, '');
    const res = await fetch(base + path, { ...rest, headers: h, signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
    const text = await res.text();
    let body: unknown = undefined;
    try { body = text ? JSON.parse(text) : undefined; } catch { body = text; }
    if (res.ok) return { ok: true, data: body as T, etag: res.headers.get('etag') ?? undefined };
    const code = (body as { error?: unknown } | undefined)?.error;
    return { ok: false, status: res.status, error: typeof code === 'string' ? code : `http_${res.status}`, body };
  } catch {
    return { ok: false, status: 0, error: 'network' };
  }
}

/** Authenticated JSON POST that throws on failure: the request function behind `uploadImage`. */
export async function adminPost(path: string, body: unknown): Promise<unknown> {
  const r = await blogApi(path, { method: 'POST', auth: true, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`Request failed (${r.error}).`);
  return r.data;
}
