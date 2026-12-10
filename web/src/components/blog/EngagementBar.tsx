'use client';
import { useEffect, useState } from 'react';
import { articleStats } from '@/lib/blog/stats';
import type { Stats } from '@/lib/blog/types';
import ShareMenu from './ShareMenu';

const icon = { viewBox: '0 0 24 24', className: 'h-5 w-5', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinejoin: 'round' as const, 'aria-hidden': true };

/**
 * Likes, comments and Share. The article page places it: a sticky side rail at ≥ 1024 px, a bar pinned to the bottom
 * of the article below that (being sticky, it is also what the share menu is positioned against below 1024 px).
 * Counts come from the page's shared stats GET; the like and comment slots become buttons in Phase 7.
 */
export default function EngagementBar({ slug, url, title, className = '' }: { slug: string; url: string; title: string; className?: string }) {
  const [stats, setStats] = useState<Stats | null>(null);
  useEffect(() => {
    let live = true;
    articleStats(slug).then((r) => { if (live && r.ok) setStats(r.data); });
    return () => { live = false; };
  }, [slug]);
  const count = 'flex min-h-11 items-center gap-2 px-3 font-mono text-xs tracking-wider text-ash';
  return (
    <div data-engagement-bar data-pagefind-ignore className={`flex w-fit items-center rounded-full border rule bg-ink/95 p-1 backdrop-blur lg:flex-col ${className}`}>
      {stats && (
        <>
          <p className={count} data-slot="like">
            <svg {...icon}><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" /></svg>
            <span aria-hidden="true">{stats.likes}</span><span className="sr-only">{stats.likes} {stats.likes === 1 ? 'like' : 'likes'}</span>
          </p>
          <p className={count} data-slot="comment">
            <svg {...icon}><path d="M4 5h16v11H9l-5 4z" /></svg>
            <span aria-hidden="true">{stats.comments}</span><span className="sr-only">{stats.comments} {stats.comments === 1 ? 'comment' : 'comments'}</span>
          </p>
        </>
      )}
      <ShareMenu url={url} title={title} />
    </div>
  );
}
