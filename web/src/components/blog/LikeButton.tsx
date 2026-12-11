'use client';
import { useEffect, useRef, useState } from 'react';
import { blogApi } from '@/lib/blog/api';
import { updateArticleStats } from '@/lib/blog/stats';
import { parseSessionHint, readSessionEntry } from '@/lib/session-hint';

type LikeState = { liked: boolean; likes: number };
const signedIn = () => !!parseSessionHint(readSessionEntry());
// The sign-in code (oidc-client-ts) loads only here, on click (ruling R7-5); back to this article afterwards.
const signIn = async () => (await import('@/lib/auth')).signIn(location.pathname + location.search);

/**
 * Like (design §8.3): an optimistic toggle that rolls back when the API refuses. `aria-pressed` carries the state and
 * the accessible name carries the count. Signed out → sign-in. Only with a stored session does it ask whether I
 * already liked it (GET …/like, ruling R7-6). Every answer updates the page's shared counts (R7-9).
 */
export default function LikeButton({ articleId, slug, likes }: { articleId: string; slug: string; likes: number }) {
  const [mine, setMine] = useState<LikeState | null>(null); // null until GET …/like or a click says otherwise
  const [error, setError] = useState('');
  const busy = useRef(false);
  const clicked = useRef(false);
  const path = `/blog/articles/${encodeURIComponent(articleId)}/like`;

  const settle = (s: LikeState) => { setMine(s); updateArticleStats(slug, { likes: s.likes }); };

  useEffect(() => {
    if (!signedIn()) return;
    let live = true;
    blogApi<LikeState>(path, { auth: true, timeoutMs: 5000 }).then((r) => {
      if (!live || !r.ok || clicked.current) return; // a click already under way knows better
      setMine(r.data);
      updateArticleStats(slug, { likes: r.data.likes });
    });
    return () => { live = false; };
  }, [path, slug]);

  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(() => setError(''), 4000);
    return () => clearTimeout(timer);
  }, [error]);

  const shown = mine ?? { liked: false, likes };
  // Offline, or the chunk is gone after a deploy: say so instead of an unhandled rejection.
  const startSignIn = () => signIn().catch(() => setError('Sign-in could not start. Try again.'));

  async function toggle() {
    if (busy.current) return;
    if (!signedIn()) return startSignIn();
    busy.current = clicked.current = true;
    const before = shown;
    setMine({ liked: !before.liked, likes: Math.max(0, before.likes + (before.liked ? -1 : 1)) });
    setError('');
    const r = await blogApi<LikeState>(path, { method: before.liked ? 'DELETE' : 'PUT', auth: true, timeoutMs: 8000 });
    busy.current = false;
    if (r.ok) return settle(r.data);
    setMine(before);
    if (r.status === 401) return startSignIn(); // the stored session could not be refreshed
    setError(r.status === 404 ? 'This article is no longer available'
      : r.status === 403 ? 'Open your account page once to finish setting up your profile, then try again.'
        : 'Your like was not saved. Try again.');
  }

  return (
    <div className="lg:relative">
      <button type="button" data-slot="like" aria-pressed={shown.liked} onClick={toggle}
        className={`flex min-h-11 items-center gap-2 rounded-full px-3 font-mono text-xs tracking-wider hover:text-copper-hi ${shown.liked ? 'text-copper-hi' : 'text-ash'}`}>
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill={shown.liked ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
          <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" />
        </svg>
        <span aria-hidden="true">{shown.likes}</span>
        <span className="sr-only">Like, {shown.likes} {shown.likes === 1 ? 'like' : 'likes'}</span>
      </button>
      {/* Always in the tree (an empty live region has no size), so a refused like is announced. */}
      <p role="status" className="absolute bottom-full left-0 mb-3 whitespace-nowrap rounded-full bg-bone px-3 py-1.5 font-mono text-xs text-ink empty:p-0 lg:bottom-auto lg:left-full lg:top-0 lg:mb-0 lg:ml-3">{error}</p>
    </div>
  );
}
