import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { vi } from 'vitest';
import { writing } from '@/content/site';
import type { BlogExport } from '@/lib/blog/types';

const blog: BlogExport = { articles: [], series: [], categories: [], tags: [] };
vi.mock('@/lib/blog/data', async (orig) => ({ ...(await orig<object>()), loadBlog: () => blog }));
const { default: Community } = await import('./Community');
const html = () => renderToStaticMarkup(createElement(Community));

describe('Community "Writing"', () => {
  it('keeps the dev.to list while nothing is published', () => {
    blog.articles = [];
    const h = html();
    for (const w of writing) expect(h).toContain(`href="${w.href}"`);
    expect(h).toContain('· dev.to');
  });
  it('shows the 3 newest published articles as internal links once there are any', () => {
    const a = (slug: string, date: string) => ({ slug, title: `T ${slug}`, date }) as BlogExport['articles'][number];
    blog.articles = [a('n1', '2026-12-05T09:00:00.000Z'), a('n2', '2026-11-20T09:00:00.000Z'), a('n3', '2026-10-01T09:00:00.000Z'), a('n4', '2026-09-01T09:00:00.000Z')];
    const h = html();
    // next/link drops the trailing slash outside a Next build (trailingSlash comes from next.config); e2e checks the real hrefs.
    expect([...h.matchAll(/href="(\/blog[^"]*?)\/?"/g)].map((m) => m[1])).toEqual(['/blog/n1', '/blog/n2', '/blog/n3', '/blog']);
    expect(h).toContain('5 Dec 2026 · Blog');
    for (const w of writing) expect(h).not.toContain(w.href);
  });
});
