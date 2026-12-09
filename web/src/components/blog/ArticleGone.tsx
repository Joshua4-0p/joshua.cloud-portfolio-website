'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';

/**
 * After an unpublish the old static page stays live until the rebuild lands. A 404 from the stats endpoint means the
 * article is no longer published, so the body is covered. Any other failure is silent (non-essential call).
 */
export default function ArticleGone({ slug }: { slug: string }) {
  const [gone, setGone] = useState(false);
  useEffect(() => {
    const base = (process.env.NEXT_PUBLIC_BLOG_API ?? '').replace(/\/$/, '');
    if (!base) return;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 3000);
    fetch(`${base}/blog/articles/${encodeURIComponent(slug)}/stats`, { signal: ctl.signal })
      .then((r) => { if (r.status === 404) setGone(true); }, () => {})
      .finally(() => clearTimeout(timer));
    return () => { clearTimeout(timer); ctl.abort(); };
  }, [slug]);

  if (!gone) return null;
  return (
    <div role="status" className="absolute inset-0 z-10 bg-ink/95 backdrop-blur-sm">
      <div className="sticky top-32 py-16 text-center">
        <p className="font-display text-[clamp(32px,5vw,64px)]">This article is no longer available</p>
        <Link href="/blog/" className="mt-8 inline-block rounded-full bg-copper px-6 py-3 font-medium text-ink hover:bg-copper-hi">Back to the blog</Link>
      </div>
    </div>
  );
}
