import type { Metadata } from 'next';
import Link from 'next/link';
import { profile } from '@/content/site';
import { EMPTY_SLUG, formatDate, loadBlog } from '@/lib/blog/data';

// Series overviews. `output: 'export'` needs at least one param, hence the placeholder.
export const dynamicParams = false;
export function generateStaticParams() {
  const slugs = loadBlog().series.map((s) => ({ slug: s.slug }));
  return slugs.length ? slugs : [{ slug: EMPTY_SLUG }];
}

const findSeries = (slug: string) => loadBlog().series.find((s) => s.slug === slug);

export async function generateMetadata({ params }: PageProps<'/blog/series/[slug]'>): Promise<Metadata> {
  const { slug } = await params;
  const s = findSeries(slug);
  if (!s) return { title: 'Nothing here yet', robots: { index: false }, openGraph: null, twitter: null }; // the placeholder: no canonical, no OG
  const url = `/blog/series/${slug}/`;
  const title = `${s.name} — Series — ${profile.shortName}`;
  const description = s.description ?? `A series of articles by ${profile.name}.`;
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { type: 'website', url, title, description, siteName: 'Joshua.Cloud', images: [{ url: '/og.png', width: 1200, height: 630 }] },
    twitter: { card: 'summary_large_image', title, description, images: ['/og.png'] },
  };
}

export default async function SeriesPage({ params }: PageProps<'/blog/series/[slug]'>) {
  const { slug } = await params;
  const s = findSeries(slug);
  if (!s) {
    return (
      <div className="py-24 text-center">
        <h1 className="font-display text-[clamp(48px,9vw,120px)]">Nothing here yet</h1>
        <Link href="/blog/" className="mt-10 inline-block rounded-full bg-copper px-6 py-3 font-medium text-ink hover:bg-copper-hi">Back to the blog</Link>
      </div>
    );
  }
  // Published parts only (the export has nothing else), in series order, not date order.
  const parts = loadBlog().articles.filter((a) => a.series?.id === s.id).sort((x, y) => x.series!.position - y.series!.position);
  return (
    <>
      <p className="font-mono text-xs tracking-[0.25em] text-copper-hi"><Link href="/blog/" className="hover:text-bone">BLOG</Link> / SERIES</p>
      <h1 data-reveal className="font-display mt-4 text-[clamp(56px,10vw,150px)] leading-none">{s.name}</h1>
      {s.description && <p className="mt-6 max-w-2xl text-lg text-bone/80">{s.description}</p>}
      <p className="mt-6 font-mono text-xs tracking-wider text-ash">{parts.length} {parts.length === 1 ? 'PART' : 'PARTS'}</p>
      <ol className="mt-12 border-t rule">
        {parts.map((a, i) => (
          <li key={a.id} className="group relative grid gap-x-8 gap-y-2 border-b rule py-8 md:grid-cols-[8rem_1fr]">
            <p className="font-mono text-xs tracking-[0.2em] text-copper-hi">PART {String(i + 1).padStart(2, '0')}</p>
            <div>
              <h2 className="text-2xl font-bold leading-tight">
                <Link href={`/blog/${a.slug}/`} className="after:absolute after:inset-0 group-hover:text-copper-hi">{a.title}</Link>
              </h2>
              <p className="mt-3 max-w-[70ch] text-bone/80">{a.description}</p>
              <p className="mt-3 font-mono text-xs tracking-wider text-ash">
                <time dateTime={a.date}>{formatDate(a.date)}</time> · {a.readingMinutes} min read
              </p>
            </div>
          </li>
        ))}
      </ol>
    </>
  );
}
