'use client';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ComponentType } from 'react';
import { articleStats, subscribeStats } from '@/lib/blog/stats';

type CommentsProps = { articleId: string; slug: string };
const noop = () => () => {};
const linkedHere = () => location.hash.startsWith('#comment-');

/**
 * The article's comments section (design §8.6). The heading carries the total count (comments + replies) from the
 * page's shared stats. The comments code and its Markdown renderer are not in the page's initial JS (ruling R7-5): they
 * load when the section comes within ~600 px of the screen, or at once when the page was opened on a #comment-<id> link.
 */
export default function CommentsSection({ articleId, slug }: CommentsProps) {
  const [count, setCount] = useState<number | null>(null);
  const [Comments, setComments] = useState<ComponentType<CommentsProps> | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'failed' | 'retrying'>('idle');
  const linked = useSyncExternalStore(noop, linkedHere, () => false); // opened on a #comment-<id> link: loading at once
  const section = useRef<HTMLElement>(null);
  const retried = useRef(false);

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
  const retry = () => {
    if (state === 'retrying') return;
    retried.current = true;
    setState('retrying');
    fetchComments();
  };
  // "Try again" goes away once the comments are in: keep the keyboard focus in the section, not on the page body.
  useEffect(() => { if (Comments && retried.current) section.current?.focus(); }, [Comments]);

  useEffect(() => {
    if (linkedHere()) return fetchComments();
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
    <section ref={section} id="comments" aria-labelledby="comments-title" tabIndex={-1} data-pagefind-ignore
      className="mt-20 scroll-mt-32 border-t rule pt-10 outline-none lg:col-start-2">
      <h2 id="comments-title" className="font-mono text-xs uppercase tracking-[0.25em] text-copper-hi">
        {count === null ? 'Comments' : `${count} ${count === 1 ? 'comment' : 'comments'}`}
      </h2>
      <noscript><p className="mt-6 text-ash">Comments need JavaScript.</p></noscript>
      {Comments
        ? <Comments articleId={articleId} slug={slug} />
        : (
          <div aria-live="polite" className="mt-6">
            {(state === 'loading' || (linked && state === 'idle')) && <p className="text-ash">Loading comments…</p>}
            {(state === 'failed' || state === 'retrying') && (
              <p className="text-copper-hi">
                Comments could not be loaded.{' '}
                {/* aria-disabled, not unmounted or disabled, while it loads: the keyboard focus stays on it */}
                <button type="button" onClick={retry} aria-disabled={state === 'retrying'} className="underline underline-offset-4 hover:text-bone aria-disabled:opacity-60">
                  {state === 'retrying' ? 'Loading…' : 'Try again'}
                </button>
              </p>
            )}
          </div>
        )}
    </section>
  );
}
