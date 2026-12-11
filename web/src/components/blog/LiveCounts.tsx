'use client';
import { useEffect, useRef, useState } from 'react';
import { blogApi } from '@/lib/blog/api';
import { articleStats, cardStats, subscribeStats } from '@/lib/blog/stats';
import { visitorId } from '@/lib/blog/visitor';
import type { Stats } from '@/lib/blog/types';

const n = (v: number, one: string, many = `${one}s`) => `${v.toLocaleString('en-US')} ${v === 1 ? one : many}`;

/**
 * Live counts. `article` mode (needs `slug`) shares the page's single stats GET and counts the visit once the tab is
 * visible; `card` mode joins the page's batched GET. A 429, a failure or an API that is not configured shows nothing.
 */
export default function LiveCounts({ articleId, slug, mode }: { articleId: string; slug?: string; mode: 'card' | 'article' }) {
  const [stats, setStats] = useState<Stats | null>(null);
  const [fresh, setFresh] = useState<{ views: number; readers: number } | null>(null);
  const posted = useRef<string | null>(null);

  useEffect(() => {
    let live = true;
    const read = () => (mode === 'article' && slug ? articleStats(slug).then((r) => (r.ok ? r.data : null)) : cardStats(articleId))
      .then((s) => { if (live && s) setStats(s); });
    read();
    const off = mode === 'article' ? subscribeStats(read) : undefined; // a like or comment on this page (R7-9)
    return () => { live = false; off?.(); };
  }, [articleId, slug, mode]);

  useEffect(() => {
    if (mode !== 'article' || !process.env.NEXT_PUBLIC_BLOG_API) return;
    let live = true;
    const post = () => {
      if (posted.current === articleId || document.visibilityState !== 'visible') return;
      posted.current = articleId;
      document.removeEventListener('visibilitychange', post);
      blogApi<{ views: number; readers: number }>(`/blog/articles/${encodeURIComponent(articleId)}/view`, {
        method: 'POST', body: JSON.stringify({ visitorId: visitorId() }), timeoutMs: 5000,
      }).then((r) => { if (live && r.ok) setFresh(r.data); });
    };
    post();
    document.addEventListener('visibilitychange', post);
    return () => { live = false; document.removeEventListener('visibilitychange', post); };
  }, [articleId, mode]);

  if (!stats) return null;
  const shown = mode === 'article' && fresh ? { ...stats, ...fresh } : stats; // the view response is newer than the GET, whichever lands first
  const parts = mode === 'article'
    ? [n(shown.views, 'view'), n(shown.readers, 'reader'), n(shown.likes, 'like'), n(shown.comments, 'comment')]
    : [n(shown.views, 'view'), n(shown.likes, 'like'), n(shown.comments, 'comment')];
  return <p className="font-mono text-xs tracking-wider text-ash" data-live-counts>{parts.join(' · ')}</p>;
}
