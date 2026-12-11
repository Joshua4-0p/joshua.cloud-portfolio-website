import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
let fetchMock: ReturnType<typeof vi.fn>;
const urls = () => fetchMock.mock.calls.map((c) => String(c[0]));
const fresh = async () => { vi.resetModules(); return import('./stats'); };

beforeEach(() => {
  process.env.NEXT_PUBLIC_BLOG_API = 'https://api.example.com';
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe('articleStats', () => {
  it('shares one GET per slug between callers', async () => {
    fetchMock.mockResolvedValue(json(200, { views: 3, readers: 2, likes: 1, comments: 0 }));
    const { articleStats } = await fresh();
    const [a, b] = await Promise.all([articleStats('my-post'), articleStats('my-post')]);
    expect(a).toBe(b);
    expect(a).toMatchObject({ ok: true, data: { views: 3 } });
    expect(urls()).toEqual(['https://api.example.com/blog/articles/my-post/stats']);
  });

  it('keeps the API status and error code so callers can tell not_found from other failures', async () => {
    fetchMock.mockResolvedValue(json(404, { error: 'not_found' }));
    const { articleStats } = await fresh();
    expect(await articleStats('gone')).toMatchObject({ ok: false, status: 404, error: 'not_found' });
  });

  it('does not remember a failed read (a revisit retries) but remembers the 404 not_found answer', async () => {
    fetchMock.mockResolvedValueOnce(json(500, {})).mockResolvedValueOnce(json(200, { views: 1, readers: 1, likes: 0, comments: 0 }));
    const { articleStats } = await fresh();
    expect(await articleStats('a')).toMatchObject({ ok: false, status: 500 });
    expect(await articleStats('a')).toMatchObject({ ok: true });
    expect(await articleStats('a')).toMatchObject({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    fetchMock.mockResolvedValue(json(404, { error: 'not_found' }));
    await articleStats('b'); await articleStats('b');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('makes no request when no API is configured', async () => {
    process.env.NEXT_PUBLIC_BLOG_API = '';
    const { articleStats } = await fresh();
    expect(await articleStats('x')).toMatchObject({ ok: false, status: 0 });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('updateArticleStats (R7-9)', () => {
  it('patches the remembered answer and notifies subscribers, without a refetch', async () => {
    fetchMock.mockResolvedValue(json(200, { views: 3, readers: 2, likes: 1, comments: 5 }));
    const { articleStats, updateArticleStats, subscribeStats } = await fresh();
    await articleStats('p');
    const seen: number[] = [];
    const off = subscribeStats(() => { articleStats('p').then((r) => { if (r.ok) seen.push(r.data.likes); }); });
    await updateArticleStats('p', { likes: 2 });
    await new Promise((r) => setTimeout(r, 0));
    expect(seen).toEqual([2]);
    expect(await articleStats('p')).toMatchObject({ ok: true, data: { views: 3, likes: 2, comments: 5 } });
    off();
    await updateArticleStats('p', { comments: 6 });
    await new Promise((r) => setTimeout(r, 0));
    expect(seen).toEqual([2]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('a patch can be computed from the current counts: two comments in a row both count', async () => {
    fetchMock.mockResolvedValue(json(200, { views: 3, readers: 2, likes: 1, comments: 5 }));
    const { articleStats, updateArticleStats } = await fresh();
    await articleStats('p');
    await Promise.all([updateArticleStats('p', (s) => ({ comments: s.comments + 1 })), updateArticleStats('p', (s) => ({ comments: s.comments + 1 }))]);
    await updateArticleStats('p', (s) => ({ comments: Math.max(0, s.comments - 1) }));
    expect(await articleStats('p')).toMatchObject({ ok: true, data: { comments: 6, likes: 1 } });
  });

  it('leaves a slug that was never read, or whose read failed, alone', async () => {
    fetchMock.mockResolvedValue(json(404, { error: 'not_found' }));
    const { articleStats, updateArticleStats } = await fresh();
    await updateArticleStats('never', { likes: 1 });
    await articleStats('gone');
    await updateArticleStats('gone', { likes: 1 });
    expect(await articleStats('gone')).toMatchObject({ ok: false, status: 404 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('cardStats', () => {
  it('collects the ids of one tick into a single GET', async () => {
    fetchMock.mockResolvedValue(json(200, { a: { views: 1, readers: 1, likes: 0, comments: 0 }, b: { views: 2, readers: 1, likes: 0, comments: 0 } }));
    const { cardStats } = await fresh();
    const [a, b, a2] = await Promise.all([cardStats('a'), cardStats('b'), cardStats('a')]);
    expect(a?.views).toBe(1);
    expect(b?.views).toBe(2);
    expect(a2).toBe(a);
    expect(urls()).toEqual(['https://api.example.com/blog/stats?ids=a,b']);
  });

  it('chunks into requests of at most 50 ids', async () => {
    fetchMock.mockImplementation(async (u: string) => {
      const ids = new URL(u).searchParams.get('ids')!.split(',');
      return json(200, Object.fromEntries(ids.map((i) => [i, { views: 0, readers: 0, likes: 0, comments: 0 }])));
    });
    const { cardStats } = await fresh();
    const ids = Array.from({ length: 120 }, (_, i) => `id${i}`);
    await Promise.all(ids.map(cardStats));
    expect(urls()).toHaveLength(3);
    expect(urls().map((u) => new URL(u).searchParams.get('ids')!.split(',').length)).toEqual([50, 50, 20]);
  });

  it('resolves null for every id when the request fails (429 or network) and for ids the API omits', async () => {
    fetchMock.mockResolvedValueOnce(json(429, { message: 'Too Many Requests' }));
    const { cardStats } = await fresh();
    expect(await Promise.all([cardStats('a'), cardStats('b')])).toEqual([null, null]);

    fetchMock.mockResolvedValueOnce(json(200, { c: { views: 1, readers: 1, likes: 0, comments: 0 } }));
    expect(await Promise.all([cardStats('c'), cardStats('d')])).toEqual([expect.objectContaining({ views: 1 }), null]);
  });
});
