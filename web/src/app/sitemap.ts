import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/content/site';
import { loadBlog } from '@/lib/blog/data';

// out/sitemap.xml (robots.txt points here). Only real pages: never the __empty__ placeholders.
export const dynamic = 'force-static';

export default function sitemap(): MetadataRoute.Sitemap {
  const { articles, series, categories } = loadBlog();
  const url = (p: string) => `${SITE_URL}${p}`;
  const modified = articles.map((a) => a.updatedAt ?? a.date);
  return [
    { url: url('/') },
    { url: url('/how-it-works/') },
    { url: url('/privacy/') },
    { url: url('/blog/'), ...(modified.length > 0 && { lastModified: modified.sort().at(-1) }) },
    ...articles.map((a) => ({ url: url(`/blog/${a.slug}/`), lastModified: a.updatedAt ?? a.date })),
    ...series.map((s) => ({ url: url(`/blog/series/${s.slug}/`) })),
    ...categories.filter((c) => articles.some((a) => a.categories.includes(c.slug))).map((c) => ({ url: url(`/blog/category/${c.slug}/`) })),
  ];
}
