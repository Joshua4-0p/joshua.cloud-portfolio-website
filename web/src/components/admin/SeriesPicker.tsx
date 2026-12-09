'use client';
import { useEffect, useId, useState } from 'react';
import { blogApi } from '@/lib/blog/api';
import type { Series } from '@/lib/blog/types';
import { ghost } from './AdminShell';

type Mode = 'none' | 'existing' | 'new';
const input = 'mt-2 w-full max-w-sm rounded border rule bg-transparent px-3 py-2';

/** Standalone / existing series / new series. A new part goes last when published; the Series manager reorders. */
export default function SeriesPicker({ value, onChange, toast }: {
  value?: string; onChange: (seriesId?: string) => void; toast: (text: string, error?: boolean) => void;
}) {
  const [items, setItems] = useState<Series[]>([]);
  const [mode, setMode] = useState<Mode>(value ? 'existing' : 'none');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const id = useId();

  useEffect(() => {
    let live = true;
    void blogApi<{ items: Series[] }>('/admin/series', { auth: true }).then((r) => { if (live && r.ok) setItems(r.data.items); });
    return () => { live = false; };
  }, []);

  function pick(m: Mode) {
    setMode(m);
    if (m !== 'existing' && value) onChange(undefined);
  }

  async function create() {
    if (!name.trim()) return toast('Give the series a name.', true);
    setBusy(true);
    const r = await blogApi<Series>('/admin/series', {
      method: 'POST', auth: true, body: JSON.stringify(description.trim() ? { name: name.trim(), description: description.trim() } : { name: name.trim() }),
    });
    setBusy(false);
    if (!r.ok) return toast(`Could not create the series (${r.error}).`, true);
    setItems((s) => [...s, r.data]);
    setMode('existing');
    setName('');
    setDescription('');
    onChange(r.data.id);
    toast(`Series “${r.data.name}” created.`);
  }

  return (
    <fieldset>
      <legend className="font-mono text-xs tracking-[0.1em] text-ash">Series</legend>
      <div className="mt-2 flex flex-wrap gap-x-6 gap-y-2">
        {([['none', 'Standalone'], ['existing', 'Existing series'], ['new', 'New series']] as const).map(([m, l]) => (
          <label key={m} className="flex items-center gap-2">
            <input type="radio" name={`${id}-mode`} checked={mode === m} onChange={() => pick(m)} className="accent-copper"
              disabled={m === 'existing' && !items.length && !value} />
            {l}
          </label>
        ))}
      </div>
      {mode === 'existing' && (
        <label className="mt-3 block">
          <span className="sr-only">Series</span>
          <select value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined)} className={`${input} bg-ink`}>
            <option value="">Choose a series…</option>
            {items.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
      )}
      {mode === 'new' && (
        <div className="mt-3">
          <label className="block"><span className="text-sm">Series name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={150} className={input} /></label>
          <label className="mt-3 block"><span className="text-sm">Series description (optional)</span>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} maxLength={1000} className={input} /></label>
          <button type="button" className={`mt-3 ${ghost}`} disabled={busy} onClick={() => void create()}>Create series</button>
        </div>
      )}
    </fieldset>
  );
}
