'use client';
import { useCallback, useEffect, useRef, useState, type ComponentType } from 'react';
import { articleStats, subscribeStats } from '@/lib/blog/stats';

type CommentsProps = { articleId: string; slug: string };

/**
 * The article's comments section (design §8.6). The heading carries the total count (comments + replies) from the
 * page's shared stats. The comments code and its Markdown renderer are not in the page's initial JS (ruling R7-5): they
 * load when the section comes within ~600 px of the screen, or at once when the page was opened on a #comment-<id> link.
 */
export default function CommentsSection({ articleId, slug }: CommentsProps) {
  const [count, setCount] = useState<number | null>(null);
  const [Comments, setComments] = useState<ComponentType<CommentsProps> | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'failed'>('idle');
  const section = useRef<HTMLElement>(null);

  useEffect(() => {
    let live = true;
    const read = () => articleStats(slug).then((r) => { if (live && r.ok) setCount(r.data.comments); });
    read();
    const off = subscribeStats(read);
    return () => { live = false; off(); };
  }, [slug]);

  const fetchComments = useCallback(() => {
    import('./Comments').then((m) => setComments(() => m.default), () => setState('failed'));
  }, []);
  const load = () => { setState('loading'); fetchComments(); };

  useEffect(() => {
    if (location.hash.startsWith('#comment-')) return fetchComments();
    const io = new IntersectionObserver((seen) => {
      if (!seen.some((s) => s.isIntersecting)) return;
      io.disconnect();
      setState('loading');
      fetchComments();
    }, { rootMargin: '600px 0px' });
    if (section.current) io.observe(section.current);
    return () => io.disconnect();
  }, [fetchComments]);

  return (
    <section ref={section} id="comments" aria-labelledby="comments-title" data-pagefind-ignore className="mt-20 scroll-mt-32 border-t rule pt-10 lg:col-start-2">
      <h2 id="comments-title" className="font-mono text-xs uppercase tracking-[0.25em] text-copper-hi">
        {count === null ? 'Comments' : `${count} ${count === 1 ? 'comment' : 'comments'}`}
      </h2>
      <noscript><p className="mt-6 text-ash">Comments need JavaScript.</p></noscript>
      {Comments
        ? <Comments articleId={articleId} slug={slug} />
        : (
          <div aria-live="polite" className="mt-6">
            {state === 'loading' && <p className="text-ash">Loading comments…</p>}
            {state === 'failed' && (
              <p className="text-copper-hi">
                Comments could not be loaded.{' '}
                <button type="button" onClick={load} className="underline underline-offset-4 hover:text-bone">Try again</button>
              </p>
            )}
          </div>
        )}
    </section>
  );
}
