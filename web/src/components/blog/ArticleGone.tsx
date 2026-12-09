'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';

/**
 * After an unpublish the old static page stays live until the rebuild lands. Only the API's own
 * `404 {"error":"not_found"}` means the article is no longer published: then the body is covered and made inert
 * (out of the tab order and the accessibility tree) and focus moves to the notice. Any other answer or failure is
 * silent (non-essential call) — e.g. API Gateway's `{"message":"Not Found"}` for an unmatched route.
 */
export default function ArticleGone({ slug, children }: { slug: string; children: ReactNode }) {
  const [gone, setGone] = useState(false);
  const back = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    const base = (process.env.NEXT_PUBLIC_BLOG_API ?? '').replace(/\/$/, '');
    if (!base) return;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 3000);
    fetch(`${base}/blog/articles/${encodeURIComponent(slug)}/stats`, { signal: ctl.signal })
      .then(async (r) => { if (r.status === 404 && (await r.json())?.error === 'not_found') setGone(true); })
      .catch(() => {})
      .finally(() => clearTimeout(timer));
    return () => { clearTimeout(timer); ctl.abort(); };
  }, [slug]);
  useEffect(() => { if (gone) back.current?.focus({ preventScroll: true }); }, [gone]);

  return (
    <div className="relative">
      <div inert={gone}>{children}</div>
      {gone && (
        <div role="alert" className="absolute inset-0 z-10 bg-ink/95 backdrop-blur-sm">
          <div className="sticky top-32 py-16 text-center">
            <p className="font-display text-[clamp(32px,5vw,64px)]">This article is no longer available</p>
            <Link ref={back} href="/blog/" className="mt-8 inline-block rounded-full bg-copper px-6 py-3 font-medium text-ink hover:bg-copper-hi">Back to the blog</Link>
          </div>
        </div>
      )}
    </div>
  );
}
