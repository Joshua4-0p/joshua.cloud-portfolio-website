'use client';
import { useState, type ReactNode } from 'react';

/** "Sign in": loads the sign-in code (oidc-client-ts) only when clicked, so public pages never ship it (ruling R7-5). */
export default function SignInButton({ className, returnTo, children = 'Sign in' }: { className?: string; returnTo?: string; children?: ReactNode }) {
  const [error, setError] = useState('');
  // Offline, or the chunk is gone after a deploy: say so instead of an unhandled rejection.
  const start = () => {
    setError('');
    import('@/lib/auth')
      .then((m) => m.signIn(returnTo ?? location.pathname + location.search))
      .catch(() => setError('Sign-in could not start. Try again.'));
  };
  return (
    <>
      <button type="button" className={className} onClick={start}>{children}</button>
      <span role="status" className={error ? 'ml-2 font-mono text-xs' : 'sr-only'}>{error}</span>
    </>
  );
}
