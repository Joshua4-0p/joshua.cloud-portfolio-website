import { profile, SITE_URL } from '@/content/site';
import { loadBlog } from '@/lib/blog/data';

// /blog/rss.xml: RSS 2.0 of the 20 newest articles.
export const dynamic = 'force-static';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

export function GET() {
  const { articles, categories } = loadBlog();
  const names = new Map(categories.map((c) => [c.slug, c.name]));
  const newest = [...articles].sort((x, y) => y.date.localeCompare(x.date)).slice(0, 20);
  const items = newest.map((a) => {
    const link = esc(`${SITE_URL}/blog/${a.slug}/`);
    return `<item><title>${esc(a.title)}</title><link>${link}</link><guid isPermaLink="true">${link}</guid>`
      + `<pubDate>${new Date(a.date).toUTCString()}</pubDate><description>${esc(a.description)}</description>`
      + a.categories.map((c) => `<category>${esc(names.get(c) ?? c)}</category>`).join('') + '</item>';
  });
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>
<title>${esc(`Blog — ${profile.name}`)}</title><link>${SITE_URL}/blog/</link>
<description>${esc(`Articles by ${profile.name} on cloud computing, DevOps, serverless and AWS.`)}</description>
<language>en</language><atom:link href="${SITE_URL}/blog/rss.xml" rel="self" type="application/rss+xml"/>
${items.join('\n')}
</channel></rss>
`;
  return new Response(xml, { headers: { 'content-type': 'application/rss+xml; charset=utf-8' } });
}
