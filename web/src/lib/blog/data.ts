// Build-time blog data (server only: reads .blog/blog.json, written by scripts/fetch-blog.mjs before every build).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { BlogExport, PublicArticle } from './types';

/** Placeholder param when a dynamic route has nothing to list (`output: 'export'` fails on zero params). */
export const EMPTY_SLUG = '__empty__';

let cache: BlogExport | undefined;
export function loadBlog(): BlogExport {
  return (cache ??= JSON.parse(readFileSync(path.join(process.cwd(), '.blog', 'blog.json'), 'utf8')) as BlogExport);
}

export const getArticle = (slug: string): PublicArticle | undefined => loadBlog().articles.find((a) => a.slug === slug);

export const formatDate = (iso: string): string =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
