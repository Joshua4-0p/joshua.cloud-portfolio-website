// Published article titles, descriptions and /blog/<slug>/ paths (.blog/blog.json, written by fetch-blog.mjs) reach
// root-level files such as out/sitemap.xml and the home page. They are the owner's writing, not site copy, so both
// scanners cut them out before matching. JS is never cut: admin code can only leak through it.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const escapeHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
const json = (s) => JSON.stringify(s).slice(1, -1);
// The inline RSC flight in HTML (`self.__next_f.push([1,"…"])`) is JSON inside a JS string, with & < > as \u00XX.
const flight = (s) => json(json(s)).replace(/[&<>]/g, (c) => `\\u00${c.charCodeAt(0).toString(16)}`);

/** (file, text) → text without the published article strings (raw, HTML-escaped, JSON-escaped and inline-flight forms). */
export function articleStripper(root) {
  const f = path.join(root, '.blog', 'blog.json');
  const articles = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')).articles ?? [] : [];
  const strings = [...new Set(articles.flatMap((a) => [a.title, a.description, a.slug && `/blog/${a.slug}/`]).filter(Boolean)
    .flatMap((s) => [s, escapeHtml(s), json(s), flight(s)]))]
    .sort((a, b) => b.length - a.length); // longest first: a title inside its own description must not split it
  return (file, text) => (/\.(m?js|map)$/i.test(file) ? text : strings.reduce((t, s) => t.replaceAll(s, ' '), text));
}
