'use client';
import { useEffect, useState } from 'react';
import { blogApi } from '@/lib/blog/api';
import { LIMITS } from '@/lib/blog/rules';
import type { Category } from '@/lib/blog/types';

/** 1–3 checkboxes from the admin-managed list; the rest are disabled once three are ticked. */
export default function CategoryPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [items, setItems] = useState<Category[] | null>(null);
  useEffect(() => {
    let live = true;
    void blogApi<{ items: Category[] }>('/admin/categories', { auth: true }).then((r) => { if (live) setItems(r.ok ? r.data.items : []); });
    return () => { live = false; };
  }, []);
  const full = value.length >= LIMITS.categoriesMax;
  return (
    <fieldset>
      <legend className="font-mono text-xs tracking-[0.1em] text-ash">Categories ({LIMITS.categoriesMin}–{LIMITS.categoriesMax})</legend>
      {!items && <p className="mt-2 text-sm text-bone/70">Loading categories…</p>}
      <div className="mt-2 flex flex-wrap gap-x-6 gap-y-2">
        {items?.map((c) => {
          const on = value.includes(c.slug);
          return (
            <label key={c.slug} className="flex items-center gap-2">
              <input type="checkbox" checked={on} disabled={!on && full} className="accent-copper"
                onChange={() => onChange(on ? value.filter((x) => x !== c.slug) : [...value, c.slug])} />
              {c.name}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
