// Shared by the web app and the blog Lambdas (bundled by esbuild). Keep dependency-free: type-only imports only.
import type { ArticleFields } from './types';

export const LIMITS = {
  titleChars: 150, descriptionWords: 150, descriptionChars: 2000, bodyBytes: 200_000, tags: 4, categoriesMin: 1, categoriesMax: 3,
  commentChars: 2000, profileChars: 120, imageBytes: 5_000_000, commentDepth: 3,
} as const;
export const TAG_RE = /^[a-z0-9-]{1,30}$/;

export const slugify = (title: string): string =>
  title.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/, '');

export const countWords = (s: string): number => s.trim().split(/\s+/).filter(Boolean).length;
export const readingMinutes = (md: string): number => Math.max(1, Math.round(countWords(md) / 230));

/** A code fence line: up to 3 spaces, then 3+ backticks or tildes. Closed by the same character, at least as long. */
export const FENCE = /^ {0,3}(`{3,}|~{3,})/;
/** An inline code span on one line: a backtick run closed by a run of exactly the same length. */
const CODE_SPAN = /(?<!`)(`+)(?!`)(.*?[^`])\1(?!`)/g;
const blank = (s: string) => s.replace(/[^\n]/g, ' ');

/** Fenced blocks and inline code spans → spaces of the same length, so offsets into `md` stay valid.
 * ponytail: line-based; a code span split across lines and indented code blocks are not masked. */
export function maskCode(md: string): string {
  let fence = '';
  return md.split('\n').map((line) => {
    const f = FENCE.exec(line)?.[1];
    if (f) { if (!fence) fence = f; else if (f[0] === fence[0] && f.length >= fence.length) fence = ''; }
    return f || fence ? blank(line) : line.replace(CODE_SPAN, blank);
  }).join('\n');
}

// Alt text: escapes, and brackets balanced up to three levels deep (deeper nesting is a ceiling, not a bypass the CSP misses).
const ALT = String.raw`(?:\\.|[^\\\[\]]|\[(?:\\.|[^\\\[\]]|\[(?:\\.|[^\\\[\]])*\])*\])*`;
/** `![alt](url`: group 1 is everything before the URL (with an optional `<`), group 2 the URL. */
const IMAGE_RE = new RegExp(String.raw`(!\[${ALT}\]\(\s*<?)([^)\s>]+)`, 'g');
/** `![alt][ref]`, `![alt][]`, `![alt]`: group 2 the reference, else group 1 the alt is the reference. */
const REF_IMAGE_RE = new RegExp(String.raw`!\[(${ALT})\](?!\()(?:\[([^\]]*)\])?`, 'g');
/** `[ref]: url` (the URL may be on the next line). Label bounded to one line, ≤ 999 chars (CommonMark max): unbounded it went quadratic. */
const REF_DEF_RE = /^ {0,3}\[([^\]\n]{1,999})\]:[ \t]*(?:\r?\n[ \t]*)?<?([^\s>]+)/gm;
const label = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

/** Every image URL in a body outside code, with its offsets: inline images and the definitions image references use. */
export function imageMatches(md: string): { url: string; start: number; end: number }[] {
  const text = maskCode(md);
  const at = (url: string, end: number) => ({ url, start: end - url.length, end });
  const out = [...text.matchAll(IMAGE_RE)].map((m) => at(m[2], m.index + m[0].length));
  const refs = new Set([...text.matchAll(REF_IMAGE_RE)].map((m) => label(m[2] || m[1])));
  for (const m of text.matchAll(REF_DEF_RE)) if (refs.has(label(m[1]))) out.push(at(m[2], m.index + m[0].length));
  return out.sort((a, b) => a.start - b.start);
}
export const imageUrls = (md: string): string[] => imageMatches(md).map((m) => m.url);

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
