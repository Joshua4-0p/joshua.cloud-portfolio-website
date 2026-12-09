'use client';
import { useEffect, useState } from 'react';
import { currentUser, handleCallback, onAuthChange, type CurrentUser } from './auth';

export type Session = { status: 'loading' } | { status: 'out'; error?: string } | { status: 'in'; user: CurrentUser };

// Once per page load: a code can be exchanged only once (React dev mode runs effects twice).
let callback: Promise<void> | undefined;
function finishSignIn(): Promise<void> {
  const q = new URLSearchParams(location.search);
  if (!q.has('state') || !(q.has('code') || q.has('error'))) return Promise.resolve();
  return (callback ??= handleCallback().then(
    (to) => { if (to === location.pathname) history.replaceState(null, '', to); else location.replace(to); },
    (e) => { history.replaceState(null, '', location.pathname); throw e; },
  ));
}

/** The signed-in user, after completing a Cognito redirect if this page load is one. Follows sign-in/out in other tabs. */
export function useSession(): Session {
  const [s, setS] = useState<Session>({ status: 'loading' });
  useEffect(() => {
    let live = true;
    const load = async (error?: string) => {
      const user = await currentUser();
      if (live) setS(user ? { status: 'in', user } : { status: 'out', error });
    };
    finishSignIn().then(() => load(), () => load('Sign-in did not complete. Please try again.'));
    const off = onAuthChange(() => void load());
    return () => { live = false; off(); };
  }, []);
  return s;
}
