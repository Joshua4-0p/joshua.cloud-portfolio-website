'use client';
import { useEffect, useRef, useState } from 'react';
import { blogApi } from '@/lib/blog/api';
import { articleStats, cardStats } from '@/lib/blog/stats';
import { visitorId } from '@/lib/blog/visitor';
import type { Stats } from '@/lib/blog/types';

const n = (v: number, one: string, many = `${one}s`) => `${v.toLocaleString('en-US')} ${v === 1 ? one : many}`;

/**
 * Live counts. `article` mode (needs `slug`) shares the page's single stats GET and counts the visit once the tab is
 * visible; `card` mode joins the page's batched GET. A 429, a failure or an API that is not configured shows nothing.
 */
export default function LiveCounts({ articleId, slug, mode }: { articleId: string; slug?: string; mode: 'card' | 'article' }) {
  const [stats, setStats] = useState<Stats | null>(null);
  const posted = useRef(false);

  useEffect(() => {
    let live = true;
    const load = mode === 'article' && slug ? articleStats(slug).then((r) => (r.ok ? r.data : null)) : cardStats(articleId);
    load.then((s) => { if (live && s) setStats(s); });
    return () => { live = false; };
  }, [articleId, slug, mode]);

  useEffect(() => {
    if (mode !== 'article' || !process.env.NEXT_PUBLIC_BLOG_API) return;
    let live = true;
    const post = () => {
      if (posted.current || document.visibilityState !== 'visible') return;
      posted.current = true;
      document.removeEventListener('visibilitychange', post);
      blogApi<{ views: number; readers: number }>(`/blog/articles/${encodeURIComponent(articleId)}/view`, {
        method: 'POST', body: JSON.stringify({ visitorId: visitorId() }), timeoutMs: 5000,
      }).then((r) => { if (live && r.ok) setStats((s) => (s ? { ...s, views: r.data.views, readers: r.data.readers } : s)); });
    };
    post();
    document.addEventListener('visibilitychange', post);
    return () => { live = false; document.removeEventListener('visibilitychange', post); };
  }, [articleId, mode]);

  if (!stats) return null;
  const parts = mode === 'article'
    ? [n(stats.views, 'view'), n(stats.readers, 'reader'), n(stats.likes, 'like'), n(stats.comments, 'comment')]
    : [n(stats.views, 'view'), n(stats.likes, 'like'), n(stats.comments, 'comment')];
  return <p className="font-mono text-xs tracking-wider text-ash" data-live-counts>{parts.join(' · ')}</p>;
}
