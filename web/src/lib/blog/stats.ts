// Shared, memoised reads of the public stats endpoints: one GET per article page, one batched GET per page of cards.
import { blogApi, type ApiResult } from './api';
import type { Stats } from './types';

const configured = () => !!process.env.NEXT_PUBLIC_BLOG_API;
const noApi = { ok: false, status: 0, error: 'no_api' } as const;

const bySlug = new Map<string, Promise<ApiResult<Stats>>>();
/**
 * One GET /blog/articles/{slug}/stats per article page view, shared by ArticleGone and LiveCounts (concurrent callers
 * share the in-flight promise). Only an ok answer or the API's 404 not_found is remembered; a failure is dropped so
 * a later visit to the same article (client-side navigation) retries.
 */
export function articleStats(slug: string): Promise<ApiResult<Stats>> {
  let p = bySlug.get(slug);
  if (!p) {
    p = configured() ? blogApi<Stats>(`/blog/articles/${encodeURIComponent(slug)}/stats`, { timeoutMs: 3000 }).then((r) => {
      if (!r.ok && !(r.status === 404 && r.error === 'not_found')) bySlug.delete(slug);
      return r;
    }) : Promise.resolve(noApi);
    bySlug.set(slug, p);
  }
  return p;
}

const CHUNK = 50; // the API caps GET /blog/stats at 50 ids
const byId = new Map<string, Promise<Stats | null>>();
const queue: { id: string; done: (s: Stats | null) => void }[] = [];

async function flush() {
  const batch = queue.splice(0);
  for (let i = 0; i < batch.length; i += CHUNK) {
    const part = batch.slice(i, i + CHUNK);
    const r = await blogApi<Record<string, Stats>>(`/blog/stats?ids=${part.map((q) => q.id).join(',')}`, { timeoutMs: 3000 });
    for (const q of part) q.done(r.ok ? r.data?.[q.id] ?? null : null); // 429, failure or an omitted id: no counts
  }
}

/** Counts for one card; ids requested in the same tick share a single GET /blog/stats (chunked at 50). Null = no counts (not remembered, so a later mount retries). */
export function cardStats(id: string): Promise<Stats | null> {
  let p = byId.get(id);
  if (!p) {
    p = configured() ? new Promise<Stats | null>((done) => {
      if (!queue.length) setTimeout(flush, 0);
      queue.push({ id, done });
    }) : Promise.resolve(null);
    byId.set(id, p);
    p.then((s) => { if (!s) byId.delete(id); });
  }
  return p;
}
