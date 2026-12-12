'use client';
import { useEffect, useState } from 'react';
import { currentUser, handleCallback, onAuthChange, signIn, type CurrentUser } from './auth';
import { SESSION_EVENT } from './session-hint';

export type Session = { status: 'loading' } | { status: 'out'; error?: string } | { status: 'in'; user: CurrentUser };

const LINK_RETRY = 'blog.linkRetry';
/**
 * Ruling R7-3: right after the pre-sign-up trigger links a Google identity to an existing account, Cognito fails that
 * one sign-in ("Already found an entry for username"). Sign in again once, automatically; a second failure in a row
 * shows the error (the sessionStorage guard stops a redirect loop).
 */
function retryAfterLink(e: unknown): boolean {
  const x = e as { error_description?: unknown; message?: unknown; state?: unknown } | undefined;
  if (!String(x?.error_description ?? x?.message ?? '').includes('Already found an entry for username')) return false;
  try {
    if (sessionStorage.getItem(LINK_RETRY)) { sessionStorage.removeItem(LINK_RETRY); return false; }
    sessionStorage.setItem(LINK_RETRY, '1');
  } catch { return false; }
  void signIn(typeof x?.state === 'string' ? x.state : '/account/');
  return true;
}

// Once per page load: a code can be exchanged only once (React dev mode runs effects twice).
let callback: Promise<void> | undefined;
function finishSignIn(stayHere?: (to: string) => Promise<boolean>): Promise<void> {
  const q = new URLSearchParams(location.search);
  if (!q.has('state') || !(q.has('code') || q.has('error'))) return Promise.resolve();
  return (callback ??= handleCallback().then(
    async (to) => {
      try { sessionStorage.removeItem(LINK_RETRY); } catch { /* storage unavailable */ }
      if (to !== location.pathname && !(await stayHere?.(to))) return location.replace(to);
      history.replaceState(null, '', location.pathname);
    },
    (e) => {
      history.replaceState(null, '', location.pathname);
      if (retryAfterLink(e)) return new Promise<void>(() => {}); // leaving for Cognito: stay "loading"
      throw e;
    },
  ));
}

/**
 * The signed-in user, after completing a Cognito redirect if this page load is one (then it goes back to the page the
 * sign-in started from, unless `stayHere(to)` resolves true). Follows sign-in/out in other tabs.
 */
export function useSession(stayHere?: (to: string) => Promise<boolean>): Session {
  const [s, setS] = useState<Session>({ status: 'loading' });
  useEffect(() => {
    let live = true;
    const load = async (error?: string) => {
      const user = await currentUser();
      if (live) setS(user ? { status: 'in', user } : { status: 'out', error });
      dispatchEvent(new Event(SESSION_EVENT)); // the nav's avatar reads the session hint
    };
    finishSignIn(stayHere).then(() => load(), () => load('Sign-in did not complete. Please try again.'));
    const off = onAuthChange(() => void load());
    return () => { live = false; off(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- stayHere is read once, by the one callback per page load
  return s;
}
