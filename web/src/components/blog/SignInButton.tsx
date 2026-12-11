'use client';
import type { ReactNode } from 'react';

/** "Sign in": loads the sign-in code (oidc-client-ts) only when clicked, so public pages never ship it (ruling R7-5). */
export default function SignInButton({ className, returnTo, children = 'Sign in' }: { className?: string; returnTo?: string; children?: ReactNode }) {
  return (
    <button type="button" className={className}
      onClick={async () => (await import('@/lib/auth')).signIn(returnTo ?? location.pathname + location.search)}>
      {children}
    </button>
  );
}
