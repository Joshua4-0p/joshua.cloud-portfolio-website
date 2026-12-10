// One-off, run locally: node web/scripts/devto-export.mjs <username> [outDir=devto-export]
// Writes each published dev.to article to <outDir>/<slug>.md (front matter + body_markdown) for the admin's
// "Upload Markdown". The output is article content: gitignored, never commit it. Nothing is published anywhere.
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse, stringify } from 'yaml';

const API = 'https://dev.to/api';
const LEADING_FM = /^﻿?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

/** File-name safe: only [a-z0-9-], so no path can leave outDir. */
export const safeSlug = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 100);

/** dev.to article JSON → a .md file. v1-editor bodies carry their own front matter: it is stripped, its `series` kept. */
export function toMarkdownFile(a) {
  let body = a.body_markdown ?? '';
  let series = typeof a.series === 'string' ? a.series : undefined;
  const m = LEADING_FM.exec(body);
  if (m) {
    body = body.slice(m[0].length).replace(/^(?:[ \t]*\r?\n)+/, '');
    try {
      const own = parse(m[1], { maxAliasCount: 0 });
      if (!series && own && Object.hasOwn(own, 'series') && typeof own.series === 'string') series = own.series;
    } catch { /* unreadable: no series */ }
  }
  const tags = (Array.isArray(a.tag_list) ? a.tag_list : String(a.tag_list ?? '').split(',')).map((t) => String(t).trim()).filter(Boolean);
  const fm = {
    title: a.title ?? '', description: a.description ?? '', tags,
    ...(a.cover_image ? { cover_image: a.cover_image } : {}), ...(series ? { series } : {}), date: a.published_at,
  };
  return `---\n${stringify(fm)}---\n\n${body}`;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let last = 0;
/** GET as JSON at most once a second; up to 3 retries on 429 (Retry-After, else 2/4/8 s). */
async function get(url) {
  for (let retry = 0; ; retry++) {
    await sleep(Math.max(0, last + 1000 - Date.now()));
    last = Date.now();
    const res = await fetch(url, { headers: { accept: 'application/vnd.forem.api-v1+json', 'user-agent': 'devto-export' } });
    if (res.status === 429 && retry < 3) { await sleep((Number(res.headers.get('retry-after')) || 2 ** (retry + 1)) * 1000); continue; }
    if (!res.ok) throw new Error(`GET ${url} → ${res.status}`);
    return res.json();
  }
}

async function main(username, outDir = 'devto-export') {
  if (!username) throw new Error('Usage: node web/scripts/devto-export.mjs <username> [outDir=devto-export]');
  await mkdir(outDir, { recursive: true });
  let n = 0;
  for (let page = 1; ; page++) {
    const list = await get(`${API}/articles?username=${encodeURIComponent(username)}&page=${page}&per_page=100`);
    for (const { id } of list) {
      const a = await get(`${API}/articles/${Number(id)}`);
      const file = join(outDir, `${safeSlug(a.slug) || `article-${Number(id)}`}.md`);
      try {
        await writeFile(file, toMarkdownFile(a), { flag: 'wx' }); // never overwrite: a slug collision or an earlier run
        console.log(`wrote ${file}`);
        n++;
      } catch (e) {
        if (e.code !== 'EEXIST') throw e;
        console.warn(`skipped ${file}: it already exists`);
      }
    }
    if (list.length < 100) break;
  }
  console.log(`${n} articles in ${resolve(outDir)}. Upload them in the admin (Upload Markdown), then "Copy to my storage".`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv[2], process.argv[3]).catch((e) => { console.error(e.message); process.exit(1); });
}
