'use client';
import type { ReactNode } from 'react';
import { openSignIn } from '@/lib/session-hint';

/** "Sign in": opens the sign-in panel (which loads the sign-in code only on "Continue with Google", ruling R7-5). */
export default function SignInButton({ className, returnTo, children = 'Sign in' }: { className?: string; returnTo?: string; children?: ReactNode }) {
  return <button type="button" className={className} onClick={() => openSignIn(returnTo)}>{children}</button>;
}
