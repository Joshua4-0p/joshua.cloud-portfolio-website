'use client';
import { signIn, signOut } from '@/lib/auth';
import { useSession } from '@/lib/use-session';

const button = 'rounded-full bg-copper px-6 py-3 font-medium text-ink hover:bg-copper-hi';

export default function AccountPanel() {
  const s = useSession();
  return (
    <section aria-live="polite" aria-busy={s.status === 'loading'} className="mt-12 max-w-xl">
      {s.status === 'loading' && <p className="text-bone/70">Checking your session…</p>}
      {s.status === 'out' && (
        <>
          {s.error && <p role="alert" className="mb-6 text-copper-hi">{s.error}</p>}
          <p className="text-bone/80">Sign in to like articles and join the conversation.</p>
          <button type="button" className={`mt-8 ${button}`} onClick={() => void signIn('/account/')}>Sign in</button>
        </>
      )}
      {s.status === 'in' && (
        <>
          <p className="text-lg">Signed in as <strong>{s.user.name ?? s.user.email ?? 'you'}</strong></p>
          {s.user.email && <p className="mt-2 font-mono text-sm text-ash">{s.user.email}</p>}
          <button type="button" className={`mt-8 ${button}`} onClick={() => void signOut()}>Sign out</button>
        </>
      )}
    </section>
  );
}
