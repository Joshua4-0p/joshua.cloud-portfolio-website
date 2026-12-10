import type { Metadata } from 'next';
import Link from 'next/link';
import { profile } from '@/content/site';
import { EMPTY_SLUG, loadBlog } from '@/lib/blog/data';
import { PAGE, toCard } from '@/lib/blog/listing';
import BlogIndex from '@/components/blog/BlogIndex';

// Pre-rendered category listings (SEO). `output: 'export'` needs at least one param, hence the placeholder.
export const dynamicParams = false;
export function generateStaticParams() {
  const slugs = loadBlog().categories.map((c) => ({ slug: c.slug }));
  return slugs.length ? slugs : [{ slug: EMPTY_SLUG }];
}

const findCategory = (slug: string) => loadBlog().categories.find((c) => c.slug === slug);

export async function generateMetadata({ params }: PageProps<'/blog/category/[slug]'>): Promise<Metadata> {
  const { slug } = await params;
  const c = findCategory(slug);
  if (!c) return { title: 'Nothing here yet', robots: { index: false }, openGraph: null, twitter: null }; // the placeholder: no canonical, no OG
  const url = `/blog/category/${slug}/`;
  const empty = !loadBlog().articles.some((a) => a.categories.includes(slug)); // thin page: keep out of the index
  const title = `${c.name} — Blog — ${profile.shortName}`;
  const description = `Articles by ${profile.name} on ${c.name}.`;
  return {
    title,
    description,
    alternates: { canonical: url },
    ...(empty && { robots: { index: false } }),
    openGraph: { type: 'website', url, title, description, siteName: 'Joshua.Cloud', images: [{ url: '/og.png', width: 1200, height: 630 }] },
    twitter: { card: 'summary_large_image', title, description, images: ['/og.png'] },
  };
}

export default async function CategoryPage({ params }: PageProps<'/blog/category/[slug]'>) {
  const { slug } = await params;
  const { articles, categories } = loadBlog();
  const c = findCategory(slug);
  if (!c) {
    return (
      <div className="py-24 text-center">
        <h1 className="font-display text-[clamp(48px,9vw,120px)]">Nothing here yet</h1>
        <Link href="/blog/" className="mt-10 inline-block rounded-full bg-copper px-6 py-3 font-medium text-ink hover:bg-copper-hi">Back to the blog</Link>
      </div>
    );
  }
  const list = articles.filter((a) => a.categories.includes(slug));
  return (
    <>
      <p className="font-mono text-xs tracking-[0.25em] text-copper-hi"><Link href="/blog/" className="hover:text-bone">BLOG</Link> / CATEGORY</p>
      <h1 data-reveal className="font-display mt-4 text-[clamp(56px,10vw,150px)] leading-none">{c.name}</h1>
      <BlogIndex initial={list.slice(0, PAGE).map(toCard)} total={list.length} categories={categories} activeCategory={slug} />
    </>
  );
}
