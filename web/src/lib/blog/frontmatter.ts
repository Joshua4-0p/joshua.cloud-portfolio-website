// `.md` upload: YAML front matter + Markdown → article fields. A parser, not AI; nothing here publishes.
import { parse } from 'yaml';
import { countWords, FENCE, imageKinds, LIMITS } from './rules';
import type { ArticleFields } from './types';

export interface ParsedMarkdown {
  /** `categories` are the names as written; the upload matches them to existing categories. */
  fields: Partial<ArticleFields> & { seriesName?: string };
  originallyPublishedAt?: string;
  warnings: string[];
  webImages: string[];
  localImages: string[];
}

const WEB = /^https?:\/\//i;
const DASHES = /^---[ \t]*$/; // only an unindented `---` opens or closes front matter
const H1 = /^ {0,3}#[ \t]+(.*)$/;
/** yaml's duplicate-key check is quadratic: bigger front matter is skipped, not parsed. */
export const MAX_FRONT_MATTER = 16_384;
const normTag = (t: string) => t.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 30);
/** An inline code span (left alone) or a liquid tag, bounded to one line of 500 chars. */
const LIQUID = /`[^`\n]*`|\{%([^\n]{0,500}?)%\}/g;

/** "Title ##" → "Title": a closing # run counts only after a space (CommonMark). Plain loop, no backtracking. */
function headingText(raw: string): string {
  const t = raw.trimEnd();
  let e = t.length;
  while (e > 0 && t[e - 1] === '#') e--;
  return (e === 0 || t[e - 1] === ' ' || t[e - 1] === '\t' ? t.slice(0, e) : t).trim();
}

export function parseMarkdownFile(text: string): ParsedMarkdown {
  const warnings: string[] = [];
  let lines = text.replace(/^﻿/, '').split(/\r?\n/);
  let data: unknown;
  const end = DASHES.test(lines[0]) ? lines.findIndex((l, i) => i > 0 && DASHES.test(l)) : -1;
  if (end > 0) {
    const raw = lines.slice(1, end).join('\n');
    let drop = true; // too big or unreadable: still front matter, dropped with a warning
    const gone = ` The text between the first two "---" lines ("${raw.trim().slice(0, 60)}…") was removed from the body.`;
    if (raw.length > MAX_FRONT_MATTER) warnings.push('The front matter is too large and was ignored.' + gone);
    else {
      // No aliases at all (alias bombs throw).
      try {
        data = parse(raw, { maxAliasCount: 0 });
        // Not a mapping (e.g. text between two `---` rules, or only `# headings`, which YAML reads as comments): it was body all along. Only a truly empty block is dropped.
        drop = data === null ? !raw.trim() : typeof data === 'object' && !Array.isArray(data);
      } catch { warnings.push('The front matter could not be read and was ignored.' + gone); }
    }
    if (drop) lines = lines.slice(end + 1);
    else data = undefined;
  }

  // Own-property reads of string (or string-list) values only: `__proto__` and non-string values reach nothing.
  const fm = data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
  const get = (k: string, ok: (v: unknown) => boolean) => {
    const v = Object.hasOwn(fm, k) ? fm[k] : undefined;
    if (v == null) return undefined;
    if (ok(v)) return v;
    warnings.push(`Front matter "${k}" is not text and was ignored.`);
  };
  const str = (k: string) => ((get(k, (v) => typeof v === 'string') as string | undefined) ?? '').trim();
  const list = (k: string) => {
    const v = get(k, (v) => typeof v === 'string' || Array.isArray(v));
    const arr = typeof v === 'string' ? v.split(',') : ((v as unknown[] | undefined) ?? []);
    const items = arr.filter((x): x is string => typeof x === 'string');
    if (items.length < arr.length) warnings.push(`Front matter "${k}" had items that are not text; they were ignored.`);
    return items.map((s) => s.trim()).filter(Boolean);
  };

  // Body: the first H1 becomes the title when there is none; liquid tags become links. Code fences are left alone.
  let title = str('title');
  const out: string[] = [], liquid: string[] = [];
  let fence = '';
  for (const line of lines) {
    const f = FENCE.exec(line)?.[1];
    if (f) { if (!fence) fence = f; else if (f[0] === fence[0] && f.length >= fence.length) fence = ''; }
    if (f || fence) { out.push(line); continue; }
    const h1 = title ? '' : headingText(H1.exec(line)?.[1] ?? '');
    if (h1) { title = h1; continue; }
    out.push(line.replace(LIQUID, (tag, inner?: string) => {
      if (inner === undefined) return tag; // inline code
      liquid.push(tag);
      const url = /https?:\/\/[^\s"'<>()[\]]+/.exec(inner)?.[0];
      return url ? `<${url}>` : tag;
    }));
  }
  const body = out.join('\n').replace(/^(?:[ \t]*\n)+/, '');
  if (liquid.length) warnings.push(`Liquid tags are not supported; those with a URL became links: ${liquid.join(' ')}`);

  if (title.length > LIMITS.titleChars) {
    title = title.slice(0, LIMITS.titleChars);
    warnings.push(`The title was cut to ${LIMITS.titleChars} characters.`);
  }
  let description = str('description');
  if (!description) warnings.push('No description: write one in the editor before publishing.');
  else if (countWords(description) > LIMITS.descriptionWords) {
    description = description.split(/\s+/).slice(0, LIMITS.descriptionWords).join(' ');
    warnings.push(`The description was cut to ${LIMITS.descriptionWords} words.`);
  }
  if (description.length > LIMITS.descriptionChars) {
    description = description.slice(0, LIMITS.descriptionChars);
    warnings.push(`The description was cut to ${LIMITS.descriptionChars} characters.`);
  }

  const rawTags = list('tags');
  const altered = rawTags.filter((t) => normTag(t) && normTag(t) !== t.toLowerCase());
  if (altered.length) warnings.push(`Tags changed to fit the rules: ${altered.map((t) => `${t} → ${normTag(t)}`).join(', ')}.`);
  const tags = [...new Set(rawTags.map(normTag).filter(Boolean))];
  const dropped = [...rawTags.filter((t) => !normTag(t)), ...tags.splice(LIMITS.tags)];
  if (dropped.length) warnings.push(`Tags dropped (at most ${LIMITS.tags}; letters, digits and hyphens): ${dropped.join(', ')}.`);

  const cover = str('cover_image');
  if (cover && !WEB.test(cover)) warnings.push('The cover image is not a web address and was ignored: upload one in the editor.');
  const seriesName = str('series').slice(0, LIMITS.titleChars);

  const date = str('date');
  const day = date.slice(0, 10);
  const valid = /^\d{4}-\d{2}-\d{2}([T ]|$)/.test(date) && !Number.isNaN(Date.parse(day)) && new Date(day).toISOString().startsWith(day);
  if (date && !valid) warnings.push(`The date "${date}" was not understood and was ignored.`);

  return {
    fields: {
      title, description, body, tags, categories: list('categories'),
      ...(cover && WEB.test(cover) ? { coverImage: cover } : {}), ...(seriesName ? { seriesName } : {}),
    },
    ...(valid ? { originallyPublishedAt: day } : {}),
    warnings,
    ...imageKinds(body),
  };
}
