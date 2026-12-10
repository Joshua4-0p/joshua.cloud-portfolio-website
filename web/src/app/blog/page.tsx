import type { Metadata } from 'next';
import { profile } from '@/content/site';
import { loadBlog } from '@/lib/blog/data';
import { PAGE, toCard } from '@/lib/blog/listing';
import BlogIndex from '@/components/blog/BlogIndex';

const title = `Blog — ${profile.name}`;
const description = `Articles by ${profile.name} on cloud computing, DevOps, serverless and AWS.`;
export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: '/blog/' },
  openGraph: { type: 'website', url: '/blog/', title, description, siteName: 'Joshua.Cloud', images: [{ url: '/og.png', width: 1200, height: 630 }] },
  twitter: { card: 'summary_large_image', title, description, images: ['/og.png'] },
};

export default function BlogPage() {
  const { articles, categories } = loadBlog();
  return (
    <>
      <p className="font-mono text-xs tracking-[0.25em] text-copper-hi">WRITING</p>
      <h1 data-reveal className="font-display mt-4 text-[clamp(64px,12vw,180px)] leading-none">Blog</h1>
      <p className="mt-6 max-w-2xl text-lg text-bone/80">{description}</p>
      <BlogIndex initial={articles.slice(0, PAGE).map(toCard)} total={articles.length} categories={categories} />
    </>
  );
}
