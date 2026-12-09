import { describe, it, expect, vi, beforeEach } from 'vitest';

const token = vi.hoisted(() => ({ value: null as string | null }));
vi.mock('../auth', () => ({ getAccessToken: async () => token.value }));
import { blogApi } from './api';

const ok = (body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json', ...headers } });
const sent = (f: ReturnType<typeof vi.fn>) => new Headers((f.mock.calls[0][1] as RequestInit).headers);

describe('blogApi', () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_BLOG_API = 'https://api.example.com/';
    token.value = null;
  });

  it('returns ok:false status 0 on network error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    expect(await blogApi('/x')).toEqual({ ok: false, status: 0, error: 'network' });
  });

  it('sends If-Match when ifMatch is set', async () => {
    const f = vi.fn().mockResolvedValue(ok({ a: 1 }, { etag: '4' }));
    vi.stubGlobal('fetch', f);
    expect(await blogApi('/admin/articles/1', { method: 'PUT', ifMatch: 3, body: '{}' })).toEqual({ ok: true, data: { a: 1 }, etag: '4' });
    expect(f.mock.calls[0][0]).toBe('https://api.example.com/admin/articles/1');
    expect(sent(f).get('if-match')).toBe('3');
    expect(sent(f).get('content-type')).toBe('application/json');
  });

  it('adds Authorization when auth is true and a token exists', async () => {
    const f = vi.fn().mockResolvedValue(ok({}));
    vi.stubGlobal('fetch', f);
    await blogApi('/a', { auth: true });
    expect(sent(f).has('authorization')).toBe(false);
    token.value = 'tok';
    f.mockClear();
    await blogApi('/a', { auth: true });
    expect(sent(f).get('authorization')).toBe('Bearer tok');
  });

  it('maps an error body to ok:false with its code', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"error":"conflict"}', { status: 409 })));
    expect(await blogApi('/a')).toEqual({ ok: false, status: 409, error: 'conflict', body: { error: 'conflict' } });
  });
});
