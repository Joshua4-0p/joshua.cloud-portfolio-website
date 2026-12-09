'use client';
import { useEffect, useState, type FormEvent } from 'react';
import { blogApi } from '@/lib/blog/api';
import type { Category, Tag } from '@/lib/blog/types';
import { ghost } from './AdminShell';

const field = 'rounded border rule bg-transparent px-3 py-2';
const inUse = (body: unknown) => (body as { inUse?: number } | undefined)?.inUse;

/** Categories: add, rename, delete (refused with a count while articles use one). Tags: list and delete unused ones. */
export default function TaxonomyManager() {
  const [cats, setCats] = useState<Category[] | null>(null);
  const [tags, setTags] = useState<Tag[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [added, setAdded] = useState('');
  const [msg, setMsg] = useState('');

  useEffect(() => {
    let live = true;
    void Promise.all([
      blogApi<{ items: Category[] }>('/admin/categories', { auth: true }),
      blogApi<{ items: Tag[] }>('/admin/tags', { auth: true }),
    ]).then(([c, t]) => {
      if (!live) return;
      if (!c.ok) return setMsg('Could not load the categories.');
      setCats(c.data.items);
      setNames(Object.fromEntries(c.data.items.map((x) => [x.slug, x.name])));
      if (t.ok) setTags(t.data.items);
    });
    return () => { live = false; };
  }, []);

  async function add(e: FormEvent) {
    e.preventDefault();
    if (!added.trim()) return;
    const r = await blogApi<Category>('/admin/categories', { method: 'POST', auth: true, body: JSON.stringify({ name: added.trim() }) });
    if (!r.ok) return setMsg(r.status === 409 ? `A category like “${added.trim()}” already exists.` : `Could not add the category (${r.error}).`);
    setCats((c) => [...(c ?? []), r.data]);
    setNames((n) => ({ ...n, [r.data.slug]: r.data.name }));
    setAdded('');
    setMsg(`Added ${r.data.name}.`);
  }

  async function rename(c: Category) {
    const r = await blogApi<Category>(`/admin/categories/${c.slug}`, { method: 'PUT', auth: true, body: JSON.stringify({ name: names[c.slug] }) });
    if (!r.ok) return setMsg(`Could not rename ${c.name} (${r.error}).`);
    setCats((all) => all!.map((x) => (x.slug === c.slug ? r.data : x)));
    setMsg(`Renamed to ${r.data.name}.`);
  }

  async function removeCat(c: Category) {
    const r = await blogApi(`/admin/categories/${c.slug}`, { method: 'DELETE', auth: true });
    if (!r.ok) return setMsg(inUse(r.body) ? `Can't delete ${c.name}: used by ${inUse(r.body)} articles.` : `Could not delete ${c.name} (${r.error}).`);
    setCats((all) => all!.filter((x) => x.slug !== c.slug));
    setMsg(`Deleted ${c.name}.`);
  }

  async function removeTag(t: Tag) {
    const r = await blogApi(`/admin/tags/${t.slug}`, { method: 'DELETE', auth: true });
    if (!r.ok) return setMsg(inUse(r.body) ? `Can't delete ${t.slug}: used by ${inUse(r.body)} published articles.` : `Could not delete ${t.slug} (${r.error}).`);
    setTags((all) => all.filter((x) => x.slug !== t.slug));
    setMsg(`Deleted tag ${t.slug}.`);
  }

  return (
    <>
      <h1 className="font-display text-[clamp(40px,6vw,72px)]">Categories &amp; tags</h1>
      <p role="status" className="mt-4 min-h-6 text-copper-hi">{msg}</p>

      <h2 className="mt-6 font-mono text-sm tracking-[0.15em] text-ash">CATEGORIES</h2>
      {!cats && !msg && <p className="mt-4 text-bone/70">Loading…</p>}
      <ul aria-label="Categories" className="mt-4 space-y-3">
        {cats?.map((c) => (
          <li key={c.slug} className="flex flex-wrap items-center gap-3">
            <input aria-label={`Name of ${c.name}`} value={names[c.slug] ?? ''} maxLength={60}
              onChange={(e) => setNames((n) => ({ ...n, [c.slug]: e.target.value }))} className={`${field} w-72`} />
            <span className="font-mono text-xs text-ash">{c.slug}</span>
            <button type="button" className={ghost} aria-label={`Rename category ${c.name}`} onClick={() => void rename(c)}>Rename</button>
            <button type="button" className={ghost} aria-label={`Delete category ${c.name}`} onClick={() => void removeCat(c)}>Delete</button>
          </li>
        ))}
      </ul>
      <form onSubmit={(e) => void add(e)} className="mt-6 flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="font-mono text-xs tracking-[0.1em] text-ash">New category</span>
          <input value={added} onChange={(e) => setAdded(e.target.value)} maxLength={60} className={`${field} mt-1 block w-72`} />
        </label>
        <button type="submit" className={ghost}>Add category</button>
      </form>

      <h2 className="mt-12 font-mono text-sm tracking-[0.15em] text-ash">TAGS</h2>
      <p className="mt-2 text-sm text-bone/70">Tags appear here once a published article uses them. New tags are typed in the editor.</p>
      <ul aria-label="Tags" className="mt-4 flex flex-wrap gap-2">
        {tags.map((t) => (
          <li key={t.slug} className="flex items-center gap-2 rounded-full border rule py-1 pl-3 pr-1 font-mono text-sm">
            {t.slug} <span className="text-ash">{t.count}</span>
            <button type="button" aria-label={`Delete tag ${t.slug}`} onClick={() => void removeTag(t)}
              className="grid h-6 w-6 place-items-center rounded-full hover:bg-bone/10"><span aria-hidden>×</span></button>
          </li>
        ))}
      </ul>
    </>
  );
}
