import type { Metadata } from 'next';
import { profile } from '@/content/site';
import { loadBlog } from '@/lib/blog/data';
import ArticleCard from '@/components/blog/ArticleCard';

const title = `Blog — ${profile.name}`;
const description = `Articles by ${profile.name} on cloud computing, DevOps, serverless and AWS.`;
export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: '/blog/' },
  openGraph: { type: 'website', url: '/blog/', title, description, siteName: 'Joshua.Cloud', images: [{ url: '/og.png', width: 1200, height: 630 }] },
  twitter: { card: 'summary_large_image', title, description, images: ['/og.png'] },
};

export default function BlogIndex() {
  const { articles, categories } = loadBlog();
  const names = new Map(categories.map((c) => [c.slug, c.name]));
  return (
    <>
      <p className="font-mono text-xs tracking-[0.25em] text-copper-hi">WRITING</p>
      <h1 data-reveal className="font-display mt-4 text-[clamp(64px,12vw,180px)] leading-none">Blog</h1>
      <p className="mt-6 max-w-2xl text-lg text-bone/80">{description}</p>
      <section aria-label="Articles" className="mt-16">
        {articles.length
          ? articles.map((a) => <ArticleCard key={a.id} article={a} categoryNames={names} />)
          : <p className="border-t rule py-8 text-bone/70">No articles yet. The first one is on its way.</p>}
      </section>
    </>
  );
}
