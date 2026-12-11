'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { blogApi } from '@/lib/blog/api';
import type { PublicProfile } from '@/lib/blog/types';
import ProfileCard, { Avatar } from './ProfileCard';

type Page = { items: PublicProfile[]; cursor?: string };

/**
 * "Liked by" (design §8.3): a button that opens a panel of the people who liked the article, 50 at a time with
 * "Load more". Each name opens its profile card with the profile already in hand (ruling R7-7). The list is read
 * afresh on every open. Escape closes an open card first, then the panel, and returns focus to the button; a click
 * outside closes it. Like the share menu, below 1024 px it is positioned against the whole bar.
 */
export default function LikersList({ articleId }: { articleId: string }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<PublicProfile[]>([]);
  const [cursor, setCursor] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const focusFrom = useRef(-1); // after "Load more"/"Try again", focus moves to the first new name (or the panel)
  const request = useRef(0); // only the latest request may change the list (close and reopen while loading)

  async function load(after?: string, fromButton = false) {
    if (busy && fromButton) return;
    const n = ++request.current;
    setBusy(true);
    const q = after ? `?cursor=${encodeURIComponent(after)}` : '';
    const r = await blogApi<Page>(`/blog/articles/${encodeURIComponent(articleId)}/likes${q}`, { timeoutMs: 5000 });
    if (n !== request.current) return;
    setBusy(false);
    if (!r.ok) return setFailed(true);
    setFailed(false);
    focusFrom.current = fromButton ? (after ? items.length : 0) : -1;
    setItems((old) => (after ? [...old, ...r.data.items] : r.data.items));
    setCursor(r.data.cursor);
  }

  useEffect(() => {
    if (!open) return;
    panel.current?.focus();
    // Registered before any card inside opens, so it runs first: while a card is open, Escape is the card's.
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || panel.current?.querySelector('[aria-expanded="true"]')) return;
      setOpen(false);
      button.current?.focus();
    };
    const click = (e: PointerEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('keydown', key);
    document.addEventListener('pointerdown', click);
    return () => { document.removeEventListener('keydown', key); document.removeEventListener('pointerdown', click); };
  }, [open]);

  useEffect(() => {
    if (focusFrom.current < 0) return;
    // An empty last page (exactly 50, 100… likes) has no new name: the panel keeps the focus the button had.
    (panel.current?.querySelectorAll<HTMLButtonElement>('li button[aria-expanded]')[focusFrom.current] ?? panel.current)?.focus();
    focusFrom.current = -1;
  }, [items]);

  function toggle() {
    if (!open) { setItems([]); setCursor(undefined); setFailed(false); load(); }
    setOpen(!open);
  }

  return (
    <div ref={wrap} className="lg:relative">
      <button ref={button} type="button" aria-expanded={open} aria-controls={id} onClick={toggle} title="Liked by"
        className="flex min-h-11 items-center rounded-full px-3 text-ash hover:text-copper-hi">
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.7a3.5 3.5 0 0 1 0 6.6M18.5 14a6.5 6.5 0 0 1 3 6" />
        </svg>
        <span className="sr-only">Liked by</span>
      </button>
      {open && (
        <div ref={panel} id={id} role="dialog" aria-labelledby={`${id}-title`} tabIndex={-1}
          className="absolute bottom-full left-0 z-50 mb-3 max-h-[60vh] w-80 max-w-[calc(100vw-2.5rem)] overflow-y-auto rounded-2xl border rule bg-ink p-4 text-sm shadow-lg outline-none lg:bottom-auto lg:left-full lg:top-0 lg:mb-0 lg:ml-3">
          <h2 id={`${id}-title`} className="font-mono text-xs uppercase tracking-[0.25em] text-copper-hi">Liked by</h2>
          {items.length > 0 && (
            <ul className="mt-3 space-y-1">
              {items.map((p) => (
                <li key={p.sub}>
                  <ProfileCard sub={p.sub} profile={p}>
                    <span className="flex items-center gap-3 py-1"><Avatar name={p.name} picture={p.picture} className="h-8 w-8 text-xs" /><span className="break-words">{p.name}</span></span>
                  </ProfileCard>
                </li>
              ))}
            </ul>
          )}
          <div aria-live="polite" className="mt-3 empty:mt-0">
            {busy && !failed && !items.length && <p className="text-ash">Loading…</p>}
            {!busy && !failed && !items.length && <p className="text-ash">No likes yet.</p>}
            {failed && <p className="text-copper-hi">The list could not be loaded.</p>}
          </div>
          {(failed || cursor) && (
            // One button for "Load more" and "Try again", kept mounted with aria-disabled while loading: focus never drops
            <button type="button" onClick={() => load(items.length ? cursor : undefined, true)} aria-disabled={busy}
              className="mt-2 rounded-full border rule px-4 py-2 font-mono text-xs hover:text-copper-hi aria-disabled:opacity-60">
              {busy ? 'Loading…' : failed ? 'Try again' : 'Load more'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
