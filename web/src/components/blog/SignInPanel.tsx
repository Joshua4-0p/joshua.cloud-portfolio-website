'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { SIGN_IN_EVENT } from '@/lib/session-hint';

/**
 * The sign-in panel, mounted once in Nav and opened by `openSignIn(returnTo)` from anywhere. A native modal <dialog>:
 * Esc, focus trapping and the inert page come from the platform. "Continue with Google" loads the sign-in code
 * (oidc-client-ts) only on click (ruling R7-5) and goes straight to Google (identity_provider=Google).
 */
// Google refuses OAuth in embedded webviews (disallowed_useragent). Heuristic: a false positive only adds a line of text.
const IN_APP = /LinkedInApp|Instagram|FBAN|FBAV|; wv\)/;

export default function SignInPanel() {
  const ref = useRef<HTMLDialogElement>(null);
  const returnTo = useRef('/');
  const opener = useRef<Element | null>(null);
  const [busy, setBusy] = useState(false);
  const starting = useRef(false); // double-click guard that does not wait for a re-render
  const downOnBackdrop = useRef(false);
  const [error, setError] = useState('');
  const [inApp, setInApp] = useState(false);
  const attempt = useRef(0); // per-attempt token: a stale import (Esc, reopen, click again) must not sign in twice
  const id = useId();

  useEffect(() => {
    const onOpen = (e: Event) => {
      returnTo.current = (e as CustomEvent<string>).detail;
      opener.current = document.activeElement;
      setError('');
      setInApp(IN_APP.test(navigator.userAgent));
      if (!ref.current!.open) ref.current!.showModal();
    };
    // Back from Google's page via the bfcache: not stuck on a disabled button.
    const onShow = (e: PageTransitionEvent) => { if (e.persisted) { starting.current = false; setBusy(false); ref.current?.close(); } };
    addEventListener(SIGN_IN_EVENT, onOpen);
    addEventListener('pageshow', onShow);
    return () => { removeEventListener(SIGN_IN_EVENT, onOpen); removeEventListener('pageshow', onShow); };
  }, []);

  const start = () => {
    if (starting.current) return;
    starting.current = true;
    const mine = ++attempt.current;
    setBusy(true);
    setError('');
    // Offline, or the chunk is gone after a deploy: say so instead of an unhandled rejection.
    // Closed while the chunk loaded: do not redirect after the reader dismissed the panel.
    import('@/lib/auth').then((m) => { if (ref.current?.open && mine === attempt.current) return m.signIn(returnTo.current); }).catch(() => {
      starting.current = false;
      setBusy(false);
      setError('Sign-in could not start. Try again.');
    });
  };
  // The opener may be gone (the phone menu closes when the panel opens): then the menu toggle.
  const onClose = () => {
    attempt.current++;
    starting.current = false;
    setBusy(false);
    const back = opener.current;
    (back instanceof HTMLElement && back.isConnected ? back : document.querySelector<HTMLElement>('[aria-label="Open menu"]'))?.focus();
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      data-lenis-prevent
      onClose={onClose}
      onMouseDown={(e) => { downOnBackdrop.current = e.target === e.currentTarget; }}
      onClick={(e) => { if (downOnBackdrop.current && e.target === e.currentTarget) ref.current?.close(); }} // the backdrop, not a selection drag ending on it
      className="mb-0 mt-auto w-full max-w-none rounded-t-2xl border-t rule bg-ink text-bone transition-transform duration-300 backdrop:bg-ink/80 starting:translate-y-full md:mr-0 md:ml-auto md:mt-0 md:h-full md:max-h-none md:w-[min(28rem,100vw)] md:rounded-none md:border-l md:border-t-0 md:starting:translate-x-full md:starting:translate-y-0"
    >
      <div className="flex min-h-full flex-col px-6 pb-8 pt-5 md:px-10 md:pt-8">
        <button
          type="button"
          aria-label="Close"
          onClick={() => ref.current?.close()}
          className="grid h-11 w-11 place-items-center self-end rounded-full border rule text-bone hover:border-copper hover:text-copper-hi"
        >
          <span aria-hidden="true">✕</span>
        </button>
        <p className="mt-2 font-mono text-xs tracking-[0.25em] text-copper">JOIN THE CONVERSATION</p>
        <h2 id={id} className="mt-4 font-display text-6xl md:text-7xl">SIGN IN</h2>
        <p className="mt-6 text-bone/85">Like articles, comment and reply.</p>
        <p className="mt-1 text-bone/85">No password: use your Google account.</p>
        {inApp && <p className="mt-6 text-sm text-copper-hi">Google sign-in doesn&apos;t work inside this app&apos;s browser. Open this page in Safari or Chrome (use the app&apos;s ⋯ menu → Open in browser), then sign in.</p>}
        <button
          type="button"
          disabled={busy}
          aria-busy={busy}
          onClick={start}
          className="mt-8 flex h-11 w-full items-center justify-center gap-2.5 rounded-full border border-[#8E918F] bg-[#131314] px-4 font-[Roboto,Arial,sans-serif] text-sm font-medium text-[#E3E3E3] hover:bg-[#1f1f20] disabled:opacity-60"
        >
          <svg aria-hidden="true" viewBox="0 0 48 48" width="18" height="18"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>
          Continue with Google
        </button>
        <p role="status" className="mt-3 min-h-5 font-mono text-xs text-copper-hi">{error}</p>
        <p className="mt-auto pt-10 text-sm text-ash">
          We keep your name, photo and the profile details you add.{' '}
          <a href="/privacy/" className="whitespace-nowrap text-bone underline underline-offset-4 hover:text-copper-hi">Privacy →</a>
        </p>
      </div>
    </dialog>
  );
}
