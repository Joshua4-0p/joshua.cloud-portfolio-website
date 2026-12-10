// Build-time article navigation: related articles and series prev/next. Pure; the export holds published articles only.
import type { PublicArticle, Series } from './types';

const shared = (a: string[], b: string[]) => a.filter((x) => b.includes(x)).length;

/** Score = 2 × shared tags + shared categories; never self or the same series; unrelated (0) dropped; ties → newer. */
export function relatedArticles(a: PublicArticle, all: PublicArticle[], n = 3): PublicArticle[] {
  return all
    .filter((b) => b.id !== a.id && !(a.series && b.series?.id === a.series.id))
    .map((b) => ({ b, score: 2 * shared(a.tags, b.tags) + shared(a.categories, b.categories) }))
    .filter((x) => x.score > 0)
    .sort((x, y) => y.score - x.score || y.b.date.localeCompare(x.b.date))
    .slice(0, n)
    .map((x) => x.b);
}

type Link = { slug: string; title: string };
export interface SeriesNav {
  series: Series;
  parts: (Link & { position: number })[];
  /** 0-based index of `a` in `parts` ("Part index+1 of parts.length"). */
  index: number;
  prev?: Link;
  next?: Link;
}

/** Published parts of `a`'s series, ordered by position (not date); prev/next skip missing positions. */
export function seriesNav(a: PublicArticle, all: PublicArticle[]): SeriesNav | null {
  if (!a.series) return null;
  const { id, slug, name } = a.series;
  const parts = all
    .filter((b) => b.series?.id === id)
    .sort((x, y) => x.series!.position - y.series!.position)
    .map((b) => ({ slug: b.slug, title: b.title, position: b.series!.position }));
  const index = parts.findIndex((p) => p.slug === a.slug);
  const link = (p?: Link) => p && { slug: p.slug, title: p.title };
  return { series: { id, slug, name }, parts, index, prev: link(parts[index - 1]), next: link(parts[index + 1]) };
}
