'use client';
import { useEffect, useState } from 'react';
import { blogApi } from '@/lib/blog/api';
import type { AdminArticle, Series } from '@/lib/blog/types';
import { ghost } from './AdminShell';

type Part = { id: string; title: string };
const small = 'rounded border rule px-3 py-1.5 text-sm hover:border-copper aria-disabled:opacity-40';

/** Series list: rename, delete (refused while published parts use it) and reorder the published parts. */
export default function SeriesManager() {
  const [series, setSeries] = useState<Series[] | null>(null);
  const [parts, setParts] = useState<Record<string, Part[]>>({});
  const [names, setNames] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState('');

  useEffect(() => {
    let live = true;
    void Promise.all([
      blogApi<{ items: Series[] }>('/admin/series', { auth: true }),
      blogApi<{ items: AdminArticle[] }>('/admin/articles?status=published', { auth: true }),
    ]).then(([s, a]) => {
      if (!live) return;
      if (!s.ok || !a.ok) return setMsg('Could not load the series.');
      const by: Record<string, (Part & { pos: number })[]> = {};
      for (const x of a.data.items) {
        const p = x.published;
        if (x.status === 'published' && p?.seriesId) (by[p.seriesId] ??= []).push({ id: x.id, title: p.title, pos: p.seriesPosition ?? 0 });
      }
      setParts(Object.fromEntries(Object.entries(by).map(([k, v]) => [k, v.sort((x, y) => x.pos - y.pos)])));
      setSeries(s.data.items);
      setNames(Object.fromEntries(s.data.items.map((x) => [x.id, x.name])));
    });
    return () => { live = false; };
  }, []);

  async function rename(s: Series) {
    const r = await blogApi<Series>(`/admin/series/${s.id}`, { method: 'PUT', auth: true, body: JSON.stringify({ name: names[s.id], description: s.description }) });
    if (!r.ok) return setMsg(`Could not rename ${s.name} (${r.error}).`);
    setSeries((all) => all!.map((x) => (x.id === s.id ? r.data : x)));
    setMsg(`Renamed to ${r.data.name}.`);
  }

  async function remove(s: Series) {
    const r = await blogApi(`/admin/series/${s.id}`, { method: 'DELETE', auth: true });
    if (!r.ok) {
      const n = (r.body as { inUse?: number } | undefined)?.inUse;
      return setMsg(n ? `Can't delete ${s.name}: ${n} published articles are in it. Move them out first.` : `Could not delete ${s.name} (${r.error}).`);
    }
    setSeries((all) => all!.filter((x) => x.id !== s.id));
    setMsg(`Deleted ${s.name}.`);
  }

  async function move(s: Series, i: number, d: -1 | 1) {
    const list = [...(parts[s.id] ?? [])];
    if (i + d < 0 || i + d >= list.length) return;
    [list[i], list[i + d]] = [list[i + d], list[i]];
    const r = await blogApi(`/admin/series/${s.id}/order`, { method: 'PUT', auth: true, body: JSON.stringify({ articleIds: list.map((p) => p.id) }) });
    if (!r.ok) return setMsg(`Could not reorder ${s.name} (${r.error}).`);
    setParts((all) => ({ ...all, [s.id]: list }));
    setMsg(`Moved ${list[i + d].title} to part ${i + d + 1}. The site rebuilds at the next publish.`);
  }

  return (
    <>
      <h1 className="font-display text-[clamp(40px,6vw,72px)]">Series</h1>
      <p role="status" className="mt-4 min-h-6 text-copper-hi">{msg}</p>
      {!series && !msg && <p className="mt-4 text-bone/70">Loading series…</p>}
      {series?.length === 0 && <p className="mt-4 text-bone/70">No series yet. Create one from the editor.</p>}
      <ul className="mt-6 space-y-8">
        {series?.map((s) => {
          const list = parts[s.id] ?? [];
          return (
            <li key={s.id} className="border-t rule pt-6">
              <div className="flex flex-wrap items-end gap-3">
                <label className="block">
                  <span className="font-mono text-xs tracking-[0.1em] text-ash">Name</span>
                  <input value={names[s.id] ?? ''} onChange={(e) => setNames((n) => ({ ...n, [s.id]: e.target.value }))} maxLength={150}
                    className="mt-1 block w-72 rounded border rule bg-transparent px-3 py-2" />
                </label>
                <button type="button" className={ghost} onClick={() => void rename(s)}>Rename</button>
                <button type="button" className={ghost} aria-label={`Delete series ${s.name}`} onClick={() => void remove(s)}>Delete</button>
              </div>
              {list.length ? (
                <ol aria-label={`Parts of ${s.name}`} className="mt-4 space-y-2">
                  {list.map((p, i) => (
                    <li key={p.id} className="flex items-center gap-3">
                      <span className="w-14 font-mono text-xs text-ash">Part {i + 1}</span>
                      <span className="flex-1">{p.title}</span>
                      <button type="button" className={small} aria-label={`Move ${p.title} up`} aria-disabled={i === 0} onClick={() => void move(s, i, -1)}><span aria-hidden>↑</span></button>
                      <button type="button" className={small} aria-label={`Move ${p.title} down`} aria-disabled={i === list.length - 1} onClick={() => void move(s, i, 1)}><span aria-hidden>↓</span></button>
                    </li>
                  ))}
                </ol>
              ) : <p className="mt-4 text-sm text-bone/70">No published parts yet.</p>}
            </li>
          );
        })}
      </ul>
    </>
  );
}
