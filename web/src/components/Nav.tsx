'use client';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';
import Emblem from './Emblem';
import SignInButton from './blog/SignInButton';
import SignInPanel from './blog/SignInPanel';
import { Avatar } from './blog/ProfileCard';
import { SIGN_IN_EVENT, parseSessionHint, readSessionEntry, subscribeSession } from '@/lib/session-hint';

export const NAV_LINKS = [
  { label: 'ABOUT', href: '#about' },
  { label: 'SUPERPOWERS', href: '#superpowers' },
  { label: 'WORK', href: '#work' },
  { label: 'DRUM', href: '#drum' },
  { label: 'BLOG', href: '/blog/' },
  { label: 'CONTACT', href: '#contact' },
];

/**
 * Signed out: "Sign in". Signed in: the avatar, linking to /account/. Read synchronously from the stored session
 * (ruling R7-5: no sign-in library on public pages). The server render is signed out; the slot has a fixed size so
 * swapping to the avatar after hydration shifts nothing.
 */
function AccountItem({ menu = false }: { menu?: boolean }) {
  const hint = parseSessionHint(useSyncExternalStore(subscribeSession, readSessionEntry, () => null));
  if (menu) {
    const cls = 'flex items-center gap-3 font-mono text-sm tracking-wider text-bone transition-colors hover:text-copper-hi';
    return hint
      ? <a href="/account/" className={cls}><Avatar name={hint.name} picture={hint.picture} className="h-8 w-8 text-xs" />YOUR ACCOUNT</a>
      : <SignInButton className={cls}><span aria-hidden="true">[ </span>SIGN IN<span aria-hidden="true"> ]</span></SignInButton>;
  }
  return hint
    ? <a href="/account/" className="flex w-full justify-center rounded-full hover:opacity-85"><Avatar name={hint.name} picture={hint.picture} className="h-6 w-6 text-[10px]" /><span className="sr-only">Your account</span></a>
    : <SignInButton className="w-full whitespace-nowrap text-bone/85 transition-colors hover:text-copper-hi"><span aria-hidden="true">[ </span>SIGN IN<span aria-hidden="true"> ]</span></SignInButton>;
}

export default function Nav() {
  const [collapsed, setCollapsed] = useState(false);
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  // Off the home page every in-page anchor points back to the home page's sections.
  const base = usePathname() === '/' ? '' : '/';
  const to = (href: string) => (href[0] === '#' ? base + href : href);

  useEffect(() => {
    const onScroll = () => setCollapsed(window.scrollY > 120);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // The sign-in panel opens on top: the phone menu (and its Tab/Esc handler) goes away.
  useEffect(() => {
    const close = () => setOpen(false);
    addEventListener(SIGN_IN_EVENT, close);
    return () => removeEventListener(SIGN_IN_EVENT, close);
  }, []);

  useEffect(() => {
    if (!open) return;
    const root = dialog.current!;
    root.querySelector<HTMLElement>('a')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setOpen(false); button.current?.focus(); return; }
      if (e.key !== 'Tab') return;
      const items = [...root.querySelectorAll<HTMLElement>('a, button')];
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-full focus:bg-bone focus:px-4 focus:py-2 focus:text-ink">
        Skip to content
      </a>
      <header className="absolute inset-x-0 top-0 z-40">
        <nav aria-label="Primary" className="mx-auto flex max-w-[1600px] items-center justify-between px-5 py-5 md:px-10 md:py-7">
          <a href={`${base}#hero`} className="flex items-center gap-2.5 text-bone" data-nav-link>
            <Emblem className="h-9 w-9 text-copper" />
            <span className="font-mono text-sm tracking-[0.2em]">JOSUE</span>
          </a>
          <ul className="hidden items-center gap-4 font-mono text-[13px] tracking-wider md:flex lg:gap-10">
            {NAV_LINKS.map((l) => (
              <li key={l.href}>
                <a href={to(l.href)} data-nav-link className="group text-bone/85 transition-colors hover:text-copper-hi">
                  <span aria-hidden="true">[ </span>{l.label}<span aria-hidden="true"> ]</span>
                </a>
              </li>
            ))}
            {/* From lg only: at md the six links already fill the row (the menu has it there). */}
            <li className="hidden w-[12ch] items-center lg:flex"><AccountItem /></li>
          </ul>
        </nav>
      </header>

      <button
        ref={button}
        type="button"
        aria-label="Open menu"
        aria-expanded={open}
        aria-controls="site-menu"
        onClick={() => setOpen(true)}
        className={`fixed right-4 top-4 z-50 grid h-14 w-14 place-items-center rounded-full bg-bone text-ink shadow-lg transition-all duration-300 md:right-8 md:top-6 md:h-16 md:w-16 ${
          collapsed ? 'md:visible md:scale-100 md:opacity-100' : 'md:invisible md:scale-0 md:opacity-0'
        }`}
      >
        <span aria-hidden="true" className="flex w-6 flex-col gap-1.5">
          <span className="h-px w-full bg-current" />
          <span className="h-px w-full bg-current" />
        </span>
      </button>

      {open && (
        <div
          ref={dialog}
          id="site-menu"
          role="dialog"
          aria-modal="true"
          aria-label="Menu"
          data-lenis-prevent
          className="fixed inset-0 z-[60] flex flex-col overflow-y-auto overscroll-contain bg-ink px-6 pb-10 pt-24 md:px-16"
        >
          <button
            type="button"
            aria-label="Close menu"
            onClick={() => { setOpen(false); button.current?.focus(); }}
            className="absolute right-4 top-4 grid h-14 w-14 place-items-center rounded-full bg-copper text-ink md:right-8 md:top-6 md:h-16 md:w-16"
          >
            <span aria-hidden="true" className="text-2xl leading-none">✕</span>
          </button>
          <p className="mb-6 font-mono text-xs tracking-[0.25em] text-ash">NAVIGATION</p>
          <ul className="flex flex-col gap-1">
            {NAV_LINKS.map((l, i) => (
              <li key={l.href} className="border-b rule">
                <a
                  href={to(l.href)}
                  data-nav-link
                  onClick={() => setOpen(false)}
                  className="flex items-baseline gap-4 py-3 text-bone transition-colors hover:text-copper-hi"
                >
                  <span className="font-mono text-xs text-copper" aria-hidden="true">0{i + 1}</span>
                  <span className="font-display text-[clamp(44px,12vw,120px)]">{l.label}</span>
                </a>
              </li>
            ))}
          </ul>
          <div className="mt-8"><AccountItem menu /></div>
        </div>
      )}
      <SignInPanel />
    </>
  );
}
