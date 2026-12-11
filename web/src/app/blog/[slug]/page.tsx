import type { Metadata } from 'next';
import Link from 'next/link';
import { profile, SITE_URL } from '@/content/site';
import { EMPTY_SLUG, formatDate, getArticle, loadBlog } from '@/lib/blog/data';
import { toCard } from '@/lib/blog/listing';
import { renderArticle } from '@/lib/blog/markdown';
import { relatedArticles, seriesNav } from '@/lib/blog/related';
import ArticleBody from '@/components/blog/ArticleBody';
import ArticleCard from '@/components/blog/ArticleCard';
import LiveCounts from '@/components/blog/LiveCounts';
import ArticleGone from '@/components/blog/ArticleGone';
import SeriesBox from '@/components/blog/SeriesBox';
import EngagementBar from '@/components/blog/EngagementBar';
import CommentsSection from '@/components/blog/CommentsSection';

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
      publishedTime: a.date, ...(a.updatedAt && { modifiedTime: a.updatedAt }), authors: [profile.name], tags: a.tags,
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
  const { articles, categories } = loadBlog();
  const names = new Map(categories.map((c) => [c.slug, c.name]));
  const nav = seriesNav(a, articles);
  const related = relatedArticles(a, articles);
  const canonical = `${SITE_URL}/blog/${a.slug}/`;
  const jsonLd = {
    '@context': 'https://schema.org', '@type': 'BlogPosting', headline: a.title, description: a.description,
    datePublished: a.date, dateModified: a.updatedAt ?? a.date,
    author: { '@type': 'Person', name: profile.name, url: SITE_URL },
    image: new URL(a.coverImage ?? '/og.png', SITE_URL).href, mainEntityOfPage: canonical,
  };
  // Pagefind indexes article pages only (data-pagefind-body; scripts/postbuild.mjs): the title, description, tags and body.
  // Chrome (series label and box, byline, date, counts, category chips) is data-pagefind-ignore, which still keeps its
  // meta and filter values; the engagement bar and related cards sit outside the indexed <article>.
  return (
    <div className="mx-auto w-full max-w-[70ch] lg:grid lg:max-w-none lg:grid-cols-[3.5rem_minmax(0,70ch)] lg:justify-center lg:gap-x-12">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
      <article data-pagefind-body className="min-w-0 lg:col-start-2">
        <header>
          {nav && (
            <p data-pagefind-ignore className="font-mono text-xs tracking-[0.2em] text-copper-hi">
              <Link href={`/blog/series/${nav.series.slug}/`} className="hover:text-bone">{nav.series.name.toUpperCase()}</Link> · PART {nav.index + 1}
            </p>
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
              <time dateTime={a.date} data-pagefind-meta={`date:${a.date}`}>{formatDate(a.date)}</time>
              {a.updatedAt && <> · Updated <time dateTime={a.updatedAt}>{formatDate(a.updatedAt)}</time></>}
              {' '}· {a.readingMinutes} min read
            </p>
            <LiveCounts articleId={a.id} slug={a.slug} mode="article" />
          </div>
          <ul className="mt-5 flex flex-wrap gap-2 font-mono text-xs" aria-label="Categories and tags">
            {a.categories.map((c) => (
              <li key={c} data-pagefind-ignore data-pagefind-filter={`category:${c}`}>
                {names.has(c)
                  ? <Link href={`/blog/category/${c}/`} className="inline-block rounded-full border border-copper/60 px-3 py-1 text-copper-hi hover:border-copper-hi hover:text-bone">{names.get(c)}</Link>
                  : <span data-orphan-category className="inline-block rounded-full border border-copper/60 px-3 py-1 text-copper-hi">{c}</span>}
              </li>
            ))}
            {a.tags.map((t) => <li key={t} className="px-1 py-1 text-ash">#{t}</li>)}
          </ul>
          {nav && <SeriesBox nav={nav} className="mt-8" />}
        </header>
        {a.coverImage && <img src={a.coverImage} alt="" width={1280} height={800} className="mt-10 aspect-[16/10] h-auto w-full rounded-2xl bg-ink object-contain" />}
        <div className="mt-12">
          <ArticleGone slug={a.slug}><ArticleBody html={renderArticle(a.body)} /></ArticleGone>
        </div>
        {nav && <SeriesBox nav={nav} className="mt-16" />}
      </article>
      <CommentsSection articleId={a.id} slug={a.slug} />
      {related.length > 0 && (
        <section data-related data-pagefind-ignore aria-labelledby="related-title" className="mt-20 border-t rule pt-10 lg:col-start-2">
          <h2 id="related-title" className="font-mono text-xs tracking-[0.25em] text-copper-hi">RELATED</h2>
          <div className="mt-8 grid gap-10 sm:grid-cols-2">
            {related.map((r) => <ArticleCard key={r.id} card={toCard(r)} categoryNames={names} heading="h3" />)}
          </div>
        </section>
      )}
      {/* Last in the DOM so that below 1024 px it sticks to the bottom of the screen while the article is on screen and
          stops above the footer; at ≥ 1024 px it moves to the side column and sticks under the nav. */}
      <EngagementBar articleId={a.id} slug={a.slug} url={canonical} title={a.title}
        className="sticky bottom-4 z-30 mt-10 lg:col-start-1 lg:row-span-3 lg:row-start-1 lg:top-32 lg:mt-0 lg:self-start" />
    </div>
  );
}
