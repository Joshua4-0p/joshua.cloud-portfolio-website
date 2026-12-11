'use client';
import { useEffect, useState } from 'react';
import { articleStats, subscribeStats } from '@/lib/blog/stats';
import type { Stats } from '@/lib/blog/types';
import LikeButton from './LikeButton';
import LikersList from './LikersList';
import ShareMenu from './ShareMenu';

const icon = { viewBox: '0 0 24 24', className: 'h-5 w-5', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinejoin: 'round' as const, 'aria-hidden': true };

/**
 * Like, "Liked by", the comment count (a link to #comments) and Share. The article page places it: a sticky side rail at ≥ 1024 px, a bar pinned to
 * the bottom of the article below that (being sticky, it is also what the share menu and the likers panel are
 * positioned against below 1024 px). Counts come from the page's shared stats GET and follow its updates (R7-9).
 */
export default function EngagementBar({ articleId, slug, url, title, className = '' }: { articleId: string; slug: string; url: string; title: string; className?: string }) {
  const [stats, setStats] = useState<Stats | null>(null);
  useEffect(() => {
    let live = true;
    const read = () => articleStats(slug).then((r) => { if (live && r.ok) setStats(r.data); });
    read();
    const off = subscribeStats(read);
    return () => { live = false; off(); };
  }, [slug]);
  const count = 'flex min-h-11 items-center gap-2 px-3 font-mono text-xs tracking-wider text-ash';
  return (
    <div data-engagement-bar data-pagefind-ignore className={`flex w-fit items-center rounded-full border rule bg-ink/95 p-1 backdrop-blur lg:flex-col ${className}`}>
      {stats && (
        <>
          <LikeButton articleId={articleId} slug={slug} likes={stats.likes} />
          <LikersList articleId={articleId} />
          <a href="#comments" className={`${count} rounded-full hover:text-copper-hi`} data-slot="comment">
            <svg {...icon}><path d="M4 5h16v11H9l-5 4z" /></svg>
            <span aria-hidden="true">{stats.comments}</span><span className="sr-only">{stats.comments} {stats.comments === 1 ? 'comment' : 'comments'}, go to comments</span>
          </a>
        </>
      )}
      <ShareMenu url={url} title={title} />
    </div>
  );
}
