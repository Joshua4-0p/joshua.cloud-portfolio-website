// `.md` upload: YAML front matter + Markdown → article fields. A parser, not AI; nothing here publishes.
import { parse } from 'yaml';
import { countWords, imageUrls, LIMITS } from './rules';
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
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const H1 = /^ {0,3}#[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/;
const normTag = (t: string) => t.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 30);

/** Image URLs in a body: web addresses, and local paths (no scheme) that need an upload. */
export function imageKinds(md: string): { webImages: string[]; localImages: string[] } {
  const all = [...new Set(imageUrls(md))];
  return { webImages: all.filter((u) => WEB.test(u)), localImages: all.filter((u) => !/^[a-z][a-z0-9+.-]*:/i.test(u)) };
}

export function parseMarkdownFile(text: string): ParsedMarkdown {
  const warnings: string[] = [];
  let lines = text.replace(/^﻿/, '').split(/\r?\n/);
  let data: unknown;
  const end = lines[0].trim() === '---' ? lines.findIndex((l, i) => i > 0 && l.trim() === '---') : -1;
  if (end > 0) {
    // No aliases at all (alias bombs throw); any parse error drops the whole block.
    try { data = parse(lines.slice(1, end).join('\n'), { maxAliasCount: 0 }); }
    catch { warnings.push('The front matter could not be read and was ignored.'); }
    lines = lines.slice(end + 1);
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
    const items = typeof v === 'string' ? v.split(',') : ((v as unknown[] | undefined) ?? []).filter((x): x is string => typeof x === 'string');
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
    const h1 = title ? null : H1.exec(line);
    if (h1) { title = h1[1].trim(); continue; }
    out.push(line.replace(/\{%(.*?)%\}/g, (tag, inner: string) => {
      liquid.push(tag);
      const url = /https?:\/\/[^\s"'<>()[\]]+/.exec(inner)?.[0];
      return url ? `[${url}](${url})` : tag;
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

  const rawTags = list('tags');
  const tags = [...new Set(rawTags.map(normTag).filter(Boolean))];
  const dropped = [...rawTags.filter((t) => !normTag(t)), ...tags.splice(LIMITS.tags)];
  if (dropped.length) warnings.push(`Tags dropped (at most ${LIMITS.tags}; letters, digits and hyphens): ${dropped.join(', ')}.`);

  const cover = str('cover_image');
  if (cover && !WEB.test(cover)) warnings.push('The cover image is not a web address and was ignored: upload one in the editor.');
  const seriesName = str('series').slice(0, LIMITS.titleChars);

  const date = str('date');
  const day = date.slice(0, 10);
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(day)) && new Date(day).toISOString().startsWith(day);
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
