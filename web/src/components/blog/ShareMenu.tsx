'use client';
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';

/**
 * Share: the system share sheet (`navigator.share`) when the browser has one; otherwise a disclosure menu of plain
 * intent links (no third-party scripts) and Copy link. Escape or a click outside closes it and returns focus.
 * Below 1024 px the menu is positioned against the whole engagement bar (its wrapper is static), so it opens from the
 * bar's left edge and stays on screen however wide the counts get.
 */
const noop = () => () => {};
export default function ShareMenu({ url, title }: { url: string; title: string }) {
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState('');
  const button = useRef<HTMLButtonElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const id = useId();
  // With a system share sheet the button is a plain button; it is a disclosure only when the menu can open.
  const native = useSyncExternalStore(noop, () => 'share' in navigator, () => false);
  const disclosure = !native || open;
  const u = encodeURIComponent(url), t = encodeURIComponent(title);
  const links: [string, string][] = [
    ['LinkedIn', `https://www.linkedin.com/sharing/share-offsite/?url=${u}`],
    ['X', `https://x.com/intent/post?url=${u}&text=${t}`],
    ['WhatsApp', `https://wa.me/?text=${encodeURIComponent(`${title} ${url}`)}`],
    ['Facebook', `https://www.facebook.com/sharer/sharer.php?u=${u}`],
  ];

  useEffect(() => {
    if (!open) return;
    const close = (focus: boolean) => { setOpen(false); if (focus) button.current?.focus(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close(true); };
    const click = (e: PointerEvent) => { if (!wrap.current?.contains(e.target as Node)) close(false); };
    document.addEventListener('keydown', key);
    document.addEventListener('pointerdown', click);
    return () => { document.removeEventListener('keydown', key); document.removeEventListener('pointerdown', click); };
  }, [open]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 3000);
    return () => clearTimeout(timer);
  }, [toast]);

  async function share() {
    if (open || !navigator.share) return setOpen(!open);
    try {
      await navigator.share({ title, url });
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') setOpen(true); // cancelled: nothing; anything else: the menu instead
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setToast('Link copied');
      setOpen(false);
      button.current?.focus();
    } catch {
      setToast('Could not copy the link');
    }
  }

  const item = 'block w-full px-4 py-2.5 text-left hover:bg-bone/10 hover:text-copper-hi focus-visible:bg-bone/10';
  return (
    <div ref={wrap} className="lg:relative">
      <button ref={button} type="button" data-share-toggle aria-expanded={disclosure ? open : undefined} aria-controls={disclosure ? id : undefined} onClick={share}
        className="flex min-h-11 items-center gap-2 rounded-full px-3 font-mono text-xs tracking-wider hover:text-copper-hi">
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 3v12M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" />
        </svg>
        <span className="lg:sr-only">Share</span>
      </button>
      {open && (
        <ul id={id} className="absolute bottom-full left-0 z-50 mb-3 w-52 max-w-[calc(100vw-2.5rem)] overflow-hidden rounded-2xl border rule bg-ink py-2 text-sm shadow-lg lg:bottom-auto lg:left-full lg:top-0 lg:mb-0 lg:ml-3">
          <li><button type="button" className={item} onClick={copy}>Copy link</button></li>
          {links.map(([name, href]) => (
            <li key={name}><a className={item} href={href} target="_blank" rel="noopener noreferrer">{name}</a></li>
          ))}
          <li><a className={item} href={`mailto:?subject=${t}&body=${u}`}>Email</a></li>
        </ul>
      )}
      {/* Always in the tree (an empty live region has no size), so the message is announced. */}
      <p role="status" className="absolute bottom-full left-0 mb-3 whitespace-nowrap rounded-full bg-bone px-3 py-1.5 font-mono text-xs text-ink empty:p-0 lg:bottom-auto lg:left-full lg:top-0 lg:mb-0 lg:ml-3">{toast}</p>
    </div>
  );
}
