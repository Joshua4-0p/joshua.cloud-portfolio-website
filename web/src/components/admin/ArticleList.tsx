'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { blogApi } from '@/lib/blog/api';
import type { AdminArticle, Category, Series } from '@/lib/blog/types';
import BuildStatus from './BuildStatus';
import MarkdownUpload from './MarkdownUpload';
import { button } from './AdminShell';

type Status = AdminArticle['status'];
const TABS: [Status, string][] = [['draft', 'Drafts'], ['published', 'Published'], ['unlisted', 'Unpublished']];
const BADGE: Record<Status, string> = { draft: 'Draft', published: 'Published', unlisted: 'Unpublished' };
type Data = { articles: AdminArticle[]; series: Map<string, string>; categories: Map<string, string> };

const day = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
export const badge = (a: Pick<AdminArticle, 'status' | 'hasUnpublishedChanges'>) => (a.status === 'published' && a.hasUnpublishedChanges ? 'Published · unpublished changes' : BADGE[a.status]);

async function fetchList(): Promise<Data | null> {
  const [a, s, c] = await Promise.all([
    blogApi<{ items: AdminArticle[] }>('/admin/articles', { auth: true }),
    blogApi<{ items: Series[] }>('/admin/series', { auth: true }),
    blogApi<{ items: Category[] }>('/admin/categories', { auth: true }),
  ]);
  if (!a.ok) return null;
  return {
    articles: a.data.items,
    // Names are a nicety: without them the list still shows ids/slugs.
    series: new Map(s.ok ? s.data.items.map((x) => [x.id, x.name]) : []),
    categories: new Map(c.ok ? c.data.items.map((x) => [x.slug, x.name]) : []),
  };
}

export default function ArticleList() {
  const [tab, setTab] = useState<Status>('draft');
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let live = true;
    void fetchList().then((d) => { if (live) { if (d) setData(d); else setError(true); } });
    return () => { live = false; };
  }, []);

  const rows = data?.articles.filter((a) => a.status === tab) ?? [];
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-display text-[clamp(40px,6vw,72px)]">Articles</h1>
        <div className="flex flex-wrap items-center gap-3">
          <BuildStatus />
          {/* The editor creates the article on its first edit, so an abandoned "New article" leaves nothing behind. */}
          <Link href="/edit/?new=1" className={button}>New article</Link>
          <MarkdownUpload />
        </div>
      </div>

      <div role="group" aria-label="Filter by status" className="mt-8 flex flex-wrap gap-2 font-mono text-sm">
        {TABS.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}
            className={`rounded-full border px-4 py-2 ${tab === id ? 'border-copper bg-copper/15 text-copper-hi' : 'rule hover:border-copper'}`}>
            {label}{data && ` (${data.articles.filter((a) => a.status === id).length})`}
          </button>
        ))}
      </div>

      {error && (
        <p role="alert" className="mt-8 text-copper-hi">
          Could not load articles. <button type="button" className="underline" onClick={() => { setError(false); void fetchList().then((d) => (d ? setData(d) : setError(true))); }}>Retry</button>
        </p>
      )}
      {!data && !error && <p className="mt-8 text-bone/70" aria-live="polite">Loading articles…</p>}
      {data && !rows.length && <p className="mt-8 border-t rule py-8 text-bone/70">No {TABS.find(([id]) => id === tab)![1].toLowerCase()} yet.</p>}
      {data && rows.length > 0 && (
        <div role="region" aria-label="Article list" tabIndex={0} className="mt-8 overflow-x-auto">
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead className="font-mono text-xs tracking-[0.1em] text-ash">
              <tr className="border-b rule">
                {['Title', 'Category', 'Series / part', 'Date', 'Views', 'Readers', 'Likes', 'Comments'].map((h, i) => (
                  <th key={h} scope="col" className={`py-3 pr-4 font-normal ${i > 3 ? 'text-right' : ''}`}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => {
                const f = a.draft;
                const st = a.stats ?? { views: 0, readers: 0, likes: 0, comments: 0 };
                return (
                  <tr key={a.id} className="border-b rule align-top">
                    <td className="py-4 pr-4">
                      <a href={`/edit/?id=${encodeURIComponent(a.id)}`} className="font-medium hover:text-copper-hi">{f.title || 'Untitled'}</a>
                      <span className="mt-1 block w-fit rounded-full border border-copper/50 px-2 py-0.5 font-mono text-[11px] text-copper-hi">{badge(a)}</span>
                    </td>
                    <td className="py-4 pr-4">{f.categories.map((c) => data.categories.get(c) ?? c).join(', ') || '—'}</td>
                    <td className="py-4 pr-4">
                      {f.seriesId ? `${data.series.get(f.seriesId) ?? f.seriesId}${f.seriesPosition ? ` · Part ${f.seriesPosition}` : ''}` : '—'}
                    </td>
                    <td className="py-4 pr-4 font-mono text-xs">{day(a.status === 'draft' ? f.savedAt : a.publishedAt ?? a.updatedAt)}</td>
                    {[st.views, st.readers, st.likes, st.comments].map((n, i) => <td key={i} className="py-4 pr-4 text-right font-mono">{n}</td>)}
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="font-mono">
              <tr className="border-t-2 border-copper/50">
                <th scope="row" colSpan={4} className="py-4 pr-4 text-left font-normal text-ash">Total ({rows.length} {rows.length === 1 ? 'article' : 'articles'})</th>
                {(['views', 'readers', 'likes', 'comments'] as const).map((k) => (
                  <td key={k} className="py-4 pr-4 text-right text-copper-hi">{rows.reduce((n, a) => n + (a.stats?.[k] ?? 0), 0)}</td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </>
  );
}
