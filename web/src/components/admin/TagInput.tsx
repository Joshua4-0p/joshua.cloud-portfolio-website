'use client';
import { useEffect, useId, useState } from 'react';
import { blogApi } from '@/lib/blog/api';
import { LIMITS, TAG_RE } from '@/lib/blog/rules';
import type { Tag } from '@/lib/blog/types';

/** Free-text tags (TAG_RE, max 4) with the existing ones offered through a native <datalist>. Enter or comma adds. */
export default function TagInput({ tags, onChange }: { tags: string[]; onChange: (tags: string[]) => void }) {
  const [known, setKnown] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const id = useId();

  useEffect(() => {
    let live = true;
    void blogApi<{ items: Tag[] }>('/admin/tags', { auth: true }).then((r) => { if (live && r.ok) setKnown(r.data.items.map((t) => t.slug)); });
    return () => { live = false; };
  }, []);

  function add(raw: string[]) {
    const next = [...tags];
    let bad = '';
    for (const t of raw.map((r) => r.trim().toLowerCase()).filter(Boolean)) {
      if (!TAG_RE.test(t)) bad = `Invalid tag "${t}": lowercase letters, digits and hyphens, up to 30.`;
      else if (!next.includes(t) && next.length < LIMITS.tags) next.push(t);
    }
    setError(bad);
    if (next.length !== tags.length) onChange(next);
  }

  const full = tags.length >= LIMITS.tags;
  return (
    <div>
      <label htmlFor={`${id}-in`} className="font-mono text-xs tracking-[0.1em] text-ash">Tags (up to {LIMITS.tags})</label>
      <ul aria-label="Tags" className="mt-2 flex flex-wrap gap-2">
        {tags.map((t) => (
          <li key={t} className="flex items-center gap-1 rounded-full border border-copper/50 py-1 pl-3 pr-1 font-mono text-sm text-copper-hi">
            {t}
            <button type="button" aria-label={`Remove tag ${t}`} onClick={() => onChange(tags.filter((x) => x !== t))}
              className="grid h-6 w-6 place-items-center rounded-full hover:bg-bone/10"><span aria-hidden>×</span></button>
          </li>
        ))}
      </ul>
      <input id={`${id}-in`} list={`${id}-list`} aria-label="Add a tag" value={text} disabled={full}
        placeholder={full ? 'Four tags is the maximum' : 'Type a tag, then Enter'} aria-describedby={error ? `${id}-err` : undefined}
        onChange={(e) => { const parts = e.target.value.split(','); setText(parts.pop()!); if (parts.length) add(parts); }}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add([text]); setText(''); } }}
        className="mt-2 w-full max-w-sm rounded border rule bg-transparent px-3 py-2 font-mono text-sm disabled:opacity-60" />
      <datalist id={`${id}-list`}>{known.filter((t) => !tags.includes(t)).map((t) => <option key={t} value={t} />)}</datalist>
      {error && <p id={`${id}-err`} className="mt-1 text-sm text-copper-hi">{error}</p>}
    </div>
  );
}
