// Shared by the web app and the blog Lambdas (bundled by esbuild). Keep dependency-free: type-only imports only.
import type { ArticleFields } from './types';

export const LIMITS = {
  titleChars: 150, descriptionWords: 150, bodyBytes: 200_000, tags: 4, categoriesMin: 1, categoriesMax: 3,
  commentChars: 2000, profileChars: 120, imageBytes: 5_000_000, commentDepth: 3,
} as const;
export const TAG_RE = /^[a-z0-9-]{1,30}$/;

export const slugify = (title: string): string =>
  title.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/, '');

export const countWords = (s: string): number => s.trim().split(/\s+/).filter(Boolean).length;
export const readingMinutes = (md: string): number => Math.max(1, Math.round(countWords(md) / 230));

/** A Markdown image: group 1 is `![alt](` (with an optional `<`), group 2 the URL. */
export const IMAGE_RE = /(!\[[^\]]*\]\(\s*<?)([^)\s>]+)/g;
export const imageUrls = (md: string): string[] => [...md.matchAll(IMAGE_RE)].map(m => m[2]);

/** Image URLs in a body: web addresses, and local paths that need an upload (no scheme; `C:\x.png` counts as local). */
export function imageKinds(md: string): { webImages: string[]; localImages: string[] } {
  const all = [...new Set(imageUrls(md))];
  return { webImages: all.filter(u => /^https?:\/\//i.test(u)), localImages: all.filter(u => !/^[a-z][a-z0-9+.-]+:/i.test(u)) };
}

export function isMediaUrl(url: string, mediaHost: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && u.host === mediaHost;
  } catch {
    return false;
  }
}

// Same generic patterns as web/scripts/check-pii.mjs (source of truth: keep in sync). Returns labels, never the match.
// The admin bundle ships these and check-pii scans it: the [x] classes keep the literal words out of the source text
// while matching exactly the same strings.
const PII: [string, RegExp][] = [
  ['phone number', /(?<!\d)(?<!(?:^|[^A-Za-z])\.)(?:(?:\+|00)?237[\s-]?)?6\d{8}(?!\d)/],
  ['dd/mm/yyyy date', /\b\d{2}\/\d{2}\/(19|20)\d{2}\b/],
  ['grade point average', /CG[P]A/i],
  ['birth or WhatsApp detail', /date of bi[r]th|place of bi[r]th|whats[a]pp\s*(?:number|no\b|n°|:|\+|\d)/i],
  ['long ID-like token', /\b[A-Z0-9]{18,}\b/],
];
export const piiHits = (text: string): string[] => PII.filter(([, re]) => re.test(text)).map(([l]) => l);

export function validateForPublish(f: ArticleFields, mediaHost: string): { ok: true } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (!f.title.trim()) errors.push('Title is required.');
  if (f.title.length > LIMITS.titleChars) errors.push(`Title is over ${LIMITS.titleChars} characters.`);
  if (!f.description.trim()) errors.push('Description is required.');
  if (countWords(f.description) > LIMITS.descriptionWords) errors.push(`Description is over ${LIMITS.descriptionWords} words.`);
  if (!f.body.trim()) errors.push('Body is required.');
  if (new TextEncoder().encode(f.body).length > LIMITS.bodyBytes) errors.push(`Body is over ${LIMITS.bodyBytes} bytes.`);
  if (f.categories.length < LIMITS.categoriesMin || f.categories.length > LIMITS.categoriesMax)
    errors.push(`Choose ${LIMITS.categoriesMin} to ${LIMITS.categoriesMax} categories.`);
  if (f.tags.length > LIMITS.tags) errors.push(`At most ${LIMITS.tags} tags.`);
  for (const t of f.tags) if (!TAG_RE.test(t)) errors.push(`Invalid tag "${t}" (lowercase letters, digits, hyphens, up to 30).`);
  const imgs = f.coverImage ? [f.coverImage, ...imageUrls(f.body)] : imageUrls(f.body);
  for (const u of imgs) if (!isMediaUrl(u, mediaHost)) errors.push(`Image not hosted on ${mediaHost}: ${u}`);
  return errors.length ? { ok: false, errors } : { ok: true };
}
