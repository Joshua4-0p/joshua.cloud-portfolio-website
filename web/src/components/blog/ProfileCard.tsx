'use client';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { blogApi } from '@/lib/blog/api';
import { initials } from '@/lib/session-hint';
import type { PublicProfile } from '@/lib/blog/types';

/** A round avatar: the profile picture (https only) or the name's initials. Decorative: the name is always next to it. */
export function Avatar({ name, picture, className = 'h-10 w-10 text-sm' }: { name?: string; picture?: string; className?: string }) {
  return picture?.startsWith('https://')
    ? <img src={picture} alt="" referrerPolicy="no-referrer" className={`shrink-0 rounded-full bg-bone/10 object-cover ${className}`} />
    : <span aria-hidden="true" className={`grid shrink-0 place-items-center rounded-full bg-copper font-mono text-ink ${className}`}>{initials(name)}</span>;
}

/**
 * Profile card (design §8.6, ruling R7-7): a button-triggered popover with the picture or initials, name, headline,
 * profession/role and country; email only when its owner made it public. Uses `profile` when the caller already has
 * it, otherwise GET /users/{sub} on first open. Escape or a click outside closes it; Escape returns focus.
 */
export default function ProfileCard({ sub, profile, children }: { sub: string; profile?: PublicProfile; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [p, setP] = useState<PublicProfile | 'error' | undefined>(profile);
  const button = useRef<HTMLButtonElement>(null);
  const wrap = useRef<HTMLSpanElement>(null);
  const card = useRef<HTMLSpanElement>(null);
  const id = useId();

  // Inside a scrolling list (the likers panel) a card near the bottom would open out of sight.
  useEffect(() => { if (open) card.current?.scrollIntoView({ block: 'nearest' }); }, [open, p]);

  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); button.current?.focus(); } };
    const click = (e: PointerEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('keydown', key);
    document.addEventListener('pointerdown', click);
    return () => { document.removeEventListener('keydown', key); document.removeEventListener('pointerdown', click); };
  }, [open]);

  async function toggle() {
    setOpen(!open);
    if (open || (p && p !== 'error')) return;
    setP(undefined);
    const r = await blogApi<PublicProfile>(`/users/${encodeURIComponent(sub)}`, { timeoutMs: 5000 });
    setP(r.ok ? r.data : 'error');
  }

  const work = p && p !== 'error' ? [p.profession, p.role].filter(Boolean).join(' · ') : '';
  return (
    <span ref={wrap} className="relative inline-block">
      <button ref={button} type="button" aria-expanded={open} aria-controls={id} onClick={toggle}
        className="rounded-sm text-left underline decoration-copper/60 underline-offset-4 hover:text-copper-hi">
        {children}
      </button>
      {open && (
        <span ref={card} id={id} role="group" aria-label="Profile" aria-live="polite"
          className="absolute left-0 top-full z-50 mt-2 block w-72 max-w-[calc(100vw-2.5rem)] rounded-2xl border rule bg-ink p-5 text-left shadow-lg">
          {p === undefined && <span className="block text-sm text-ash">Loading profile…</span>}
          {p === 'error' && <span className="block text-sm text-copper-hi">This profile could not be loaded.</span>}
          {p && p !== 'error' && (
            <span className="flex gap-4">
              <Avatar name={p.name} picture={p.picture} className="h-12 w-12 text-base" />
              <span className="block min-w-0">
                <span className="block break-words text-lg text-bone">{p.name}</span>
                {p.headline && <span className="mt-1 block break-words text-sm text-bone/80">{p.headline}</span>}
                {work && <span className="mt-2 block break-words font-mono text-xs text-ash">{work}</span>}
                {p.country && <span className="mt-1 block font-mono text-xs text-ash">{p.country}</span>}
                {p.email && <a href={`mailto:${p.email}`} className="mt-2 block break-all font-mono text-xs text-copper-hi underline underline-offset-4">{p.email}</a>}
              </span>
            </span>
          )}
        </span>
      )}
    </span>
  );
}
