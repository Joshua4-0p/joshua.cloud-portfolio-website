// Pure helpers for the blog index: cards from articles, URL state (?q=&category=), Pagefind result URLs.
import type { CardData, PublicArticle } from './types';

export const PAGE = 12;

export const formatDate = (iso: string): string =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export const toCard = ({ id, slug, title, description, date, categories, tags, coverImage }: PublicArticle): CardData =>
  ({ id, slug, title, description, date, categories, tags, ...(coverImage && { coverImage }) });

export interface IndexState { q: string; category?: string }

export function readState(search: string): IndexState {
  const p = new URLSearchParams(search);
  return { q: p.get('q') ?? '', category: p.get('category') || undefined };
}

/** `?q=…&category=…` (empty parts dropped), or '' for the default view. */
export function stateQuery({ q, category }: IndexState): string {
  const p = new URLSearchParams();
  if (q.trim()) p.set('q', q);
  if (category) p.set('category', category);
  const s = p.toString();
  return s && `?${s}`;
}

/** `/blog/<slug>/` (Pagefind result URL) → slug; anything else → undefined. */
export const slugFromUrl = (url: string): string | undefined => /^\/blog\/([^/]+)\/(?:index\.html)?$/.exec(url)?.[1];
