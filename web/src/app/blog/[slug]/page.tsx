import type { Metadata } from 'next';
import Link from 'next/link';
import { profile } from '@/content/site';
import { EMPTY_SLUG, formatDate, getArticle, loadBlog } from '@/lib/blog/data';
import { renderArticle } from '@/lib/blog/markdown';
import ArticleBody from '@/components/blog/ArticleBody';
import LiveCounts from '@/components/blog/LiveCounts';
import ArticleGone from '@/components/blog/ArticleGone';

// Static export: only the slugs in .blog/blog.json exist; `output: 'export'` needs at least one param.
export const dynamicParams = false;
export function generateStaticParams() {
  const slugs = loadBlog().articles.map((a) => ({ slug: a.slug }));
  return slugs.length ? slugs : [{ slug: EMPTY_SLUG }];
}

export async function generateMetadata({ params }: PageProps<'/blog/[slug]'>): Promise<Metadata> {
  const { slug } = await params;
  const a = getArticle(slug);
  const url = `/blog/${slug}/`;
  if (!a) return { title: 'Nothing here yet', robots: { index: false }, openGraph: null, twitter: null }; // the placeholder: no canonical, no OG
  const title = `${a.title} — ${profile.shortName}`;
  const image = a.coverImage ?? '/og.png';
  return {
    title,
    description: a.description,
    alternates: { canonical: url },
    openGraph: {
      type: 'article', url, title, description: a.description, siteName: 'Joshua.Cloud', images: [image],
      publishedTime: a.date, authors: [profile.name], tags: a.tags,
    },
    twitter: { card: 'summary_large_image', title, description: a.description, images: [image] },
  };
}

export default async function ArticlePage({ params }: PageProps<'/blog/[slug]'>) {
  const { slug } = await params;
  const a = getArticle(slug);
  if (!a) {
    return (
      <div className="py-24 text-center">
        <h1 className="font-display text-[clamp(48px,9vw,120px)]">Nothing here yet</h1>
        <Link href="/blog/" className="mt-10 inline-block rounded-full bg-copper px-6 py-3 font-medium text-ink hover:bg-copper-hi">Back to the blog</Link>
      </div>
    );
  }
  const names = new Map(loadBlog().categories.map((c) => [c.slug, c.name]));
  // Pagefind indexes article pages only (data-pagefind-body; scripts/postbuild.mjs): the title, description, tags and body.
  // Chrome (series label, byline, date, counts, category chips) is data-pagefind-ignore, which still keeps its meta and filter values.
  return (
    <article data-pagefind-body className="mx-auto max-w-[70ch]">
      <header>
        {a.series && (
          <p data-pagefind-ignore className="font-mono text-xs tracking-[0.2em] text-copper-hi">{a.series.name.toUpperCase()} · PART {a.series.position}</p>
        )}
        <h1 data-reveal data-pagefind-meta="title" className="font-display mt-4 text-[clamp(44px,7vw,96px)] leading-[0.95]">{a.title}</h1>
        <p data-pagefind-meta="description" className="mt-6 text-xl leading-relaxed text-bone/80">{a.description}</p>
        <div data-pagefind-ignore className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-4 border-y rule py-5">
          <div className="flex items-center gap-3">
            <img src="/images/portrait-chip-320.webp" alt="" width={44} height={44} className="h-11 w-11 rounded-full object-cover" />
            <div>
              <p className="font-medium">{profile.name}</p>
              <p className="font-mono text-xs text-ash">{profile.titlesPrimary.join(' · ')}</p>
            </div>
          </div>
          <p className="font-mono text-xs tracking-wider text-ash">
            <time dateTime={a.date} data-pagefind-meta={`date:${a.date}`}>{formatDate(a.date)}</time> · {a.readingMinutes} min read
          </p>
          <LiveCounts articleId={a.id} slug={a.slug} mode="article" />
        </div>
        <ul className="mt-5 flex flex-wrap gap-2 font-mono text-xs" aria-label="Categories and tags">
          {a.categories.map((c) => (
            <li key={c} data-pagefind-ignore data-pagefind-filter={`category:${c}`} className="rounded-full border border-copper/60 px-3 py-1 text-copper-hi">{names.get(c) ?? c}</li>
          ))}
          {a.tags.map((t) => <li key={t} className="px-1 py-1 text-ash">#{t}</li>)}
        </ul>
      </header>
      {a.coverImage && <img src={a.coverImage} alt="" className="mt-10 w-full rounded-2xl" />}
      <div className="mt-12">
        <ArticleGone slug={a.slug}><ArticleBody html={renderArticle(a.body)} /></ArticleGone>
      </div>
    </article>
  );
}
