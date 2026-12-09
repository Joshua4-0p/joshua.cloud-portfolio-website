'use client';
import { useEffect, useRef, useState } from 'react';
import { blogApi } from '@/lib/blog/api';
import type { parseMarkdownFile } from '@/lib/blog/frontmatter';
import { LIMITS } from '@/lib/blog/rules';
import type { AdminArticle, ArticleFields, Category, Series } from '@/lib/blog/types';
import { ghost } from './AdminShell';

const MAX_FILE = 1_000_000;
interface Result { name: string; id?: string; title?: string; error?: string; warnings: string[] }
const editUrl = (id: string) => `/edit/?id=${encodeURIComponent(id)}`;

/** One file → one draft (POST /admin/articles with the fields). Never publishes. */
async function importFile(file: File, series: Series[], categories: Category[], parse: typeof parseMarkdownFile): Promise<Result> {
  const name = file.name;
  if (!/\.(md|markdown)$/i.test(name)) return { name, error: 'Not a Markdown file (.md).', warnings: [] };
  if (file.size > MAX_FILE) return { name, error: 'The file is over 1 MB.', warnings: [] };
  const p = parse(await file.text());
  const { seriesName, categories: names = [], ...rest } = p.fields;
  if (new TextEncoder().encode(rest.body ?? '').length > LIMITS.bodyBytes)
    return { name, error: `The article body is over ${LIMITS.bodyBytes / 1000} KB; split it into parts.`, warnings: [] };
  const warnings = [...p.warnings];

  // Categories are matched by name or slug, never created; the owner picks the rest in the editor.
  const cats: string[] = [];
  for (const n of names) {
    const hit = categories.find((c) => c.slug === n.toLowerCase() || c.name.toLowerCase() === n.toLowerCase());
    if (!hit) warnings.push(`Unknown category "${n}": pick categories in the editor.`);
    else if (!cats.includes(hit.slug)) cats.push(hit.slug);
  }
  if (cats.length > LIMITS.categoriesMax) warnings.push(`Only the first ${LIMITS.categoriesMax} categories were kept.`);

  // A series is matched by name, or created before the article.
  let seriesId: string | undefined;
  if (seriesName) {
    let s = series.find((x) => x.name.toLowerCase() === seriesName.toLowerCase());
    if (!s) {
      const r = await blogApi<Series>('/admin/series', { method: 'POST', auth: true, body: JSON.stringify({ name: seriesName }) });
      if (r.ok) series.push((s = r.data));
      else warnings.push(`Could not create the series "${seriesName}" (${r.error}): choose it in the editor.`);
    }
    seriesId = s?.id;
  }

  const fields: ArticleFields = {
    title: '', description: '', body: '', tags: [], ...rest, categories: cats.slice(0, LIMITS.categoriesMax), ...(seriesId ? { seriesId } : {}),
  };
  const r = await blogApi<AdminArticle>('/admin/articles', {
    method: 'POST', auth: true, body: JSON.stringify({ fields, originallyPublishedAt: p.originallyPublishedAt ?? null }),
  });
  return r.ok ? { name, id: r.data.id, title: fields.title || 'Untitled', warnings } : { name, error: `Could not create the draft (${r.error}).`, warnings };
}

/** "Upload Markdown": several .md files → drafts, then the first draft opens (or the per-file report, if any). */
export default function MarkdownUpload() {
  const input = useRef<HTMLInputElement>(null);
  const report = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(0); // files being uploaded
  const [results, setResults] = useState<Result[] | null>(null);

  useEffect(() => {
    if (results) (report.current?.querySelector('a') ?? report.current)?.focus();
  }, [results]);

  async function run(files: File[]) {
    if (!files.length) return;
    setBusy(files.length);
    setResults(null);
    const out: Result[] = [];
    try {
      // The parser (and yaml) loads only when an upload starts: the list and edit pages share this module's chunk.
      const [{ parseMarkdownFile }, s, c] = await Promise.all([
        import('@/lib/blog/frontmatter'),
        blogApi<{ items: Series[] }>('/admin/series', { auth: true }),
        blogApi<{ items: Category[] }>('/admin/categories', { auth: true }),
      ]);
      // Without both lists, matching would create duplicate series and drop every category: import nothing.
      if (!s.ok || !c.ok) {
        return setResults([{ name: 'Nothing imported', error: `Could not load the series and categories (${!s.ok ? s.error : !c.ok ? c.error : ''}). Try again.`, warnings: [] }]);
      }
      for (const f of files) { // in order: a new series is created once
        try { out.push(await importFile(f, s.data.items, c.data.items, parseMarkdownFile)); }
        catch (e) { out.push({ name: f.name, error: `Could not import it (${(e as Error).message}).`, warnings: [] }); } // e.g. an unreadable file
      }
      // Nothing to report: open the first draft straight away.
      if (out[0].id && out.every((r) => r.id && !r.warnings.length)) return location.assign(editUrl(out[0].id));
      setResults(out);
    } catch (e) { // e.g. the parser's chunk failed to load
      setResults([...out, { name: 'Upload stopped', error: (e as Error).message, warnings: [] }]);
    } finally {
      setBusy(0);
    }
  }

  return (
    <>
      <button type="button" className={`${ghost} disabled:opacity-60`} disabled={busy > 0} onClick={() => input.current?.click()}>
        {busy ? 'Uploading…' : 'Upload Markdown'}
      </button>
      <input ref={input} type="file" accept=".md,.markdown,text/markdown" multiple hidden
        onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; void run(files); }} />
      <div ref={report} role="status" tabIndex={-1} className="w-full empty:hidden">
        {busy > 0 && <p className="text-sm text-bone/70">Uploading {busy} {busy === 1 ? 'file' : 'files'}…</p>}
        {results && (
          <ul className="space-y-3 rounded border rule p-4 text-sm">
            {results.map((r, i) => (
              <li key={i}>
                <p>
                  <span className="font-mono">{r.name}</span>
                  {r.id
                    ? <> — draft created. <a href={editUrl(r.id)} aria-label={`Open draft: ${r.title}`} className="underline hover:text-copper-hi">Open draft</a></>
                    : <span className="text-copper-hi"> — {r.error}</span>}
                </p>
                {r.warnings.length > 0 && <ul className="mt-1 list-disc pl-5 text-bone/80">{r.warnings.map((w, j) => <li key={j}>{w}</li>)}</ul>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
