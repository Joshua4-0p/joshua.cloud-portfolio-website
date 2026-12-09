'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { signIn, signOut } from '@/lib/auth';
import { useSession } from '@/lib/use-session';

export interface Section { id: string; label: string; disabled?: boolean }
// Later modules append entries here.
export const SECTIONS: Section[] = [
  { id: 'articles', label: 'Articles' },
  { id: 'series', label: 'Series' },
  { id: 'taxonomy', label: 'Categories & tags' },
  { id: 'subscribers', label: 'Subscribers', disabled: true }, // Task 33
];

export const button = 'rounded-full bg-copper px-5 py-2.5 font-medium text-ink hover:bg-copper-hi';
export const ghost = 'rounded-full border rule px-5 py-2.5 hover:border-copper';

const sectionFromHash = () => {
  const id = location.hash.slice(1);
  return SECTIONS.some((s) => s.id === id && !s.disabled) ? id : 'articles';
};

function Centered({ children }: { children: ReactNode }) {
  return (
    <main id="main" className="grid min-h-[100svh] place-items-center px-5 text-center">
      <div className="max-w-md">
        <h1 className="font-display text-[clamp(48px,8vw,96px)]">Studio</h1>
        {children}
      </div>
    </main>
  );
}

export default function AdminShell({ children }: { children: (section: string) => ReactNode }) {
  const s = useSession();
  const [section, setSection] = useState('articles');
  useEffect(() => {
    const sync = () => setSection(sectionFromHash());
    sync();
    addEventListener('hashchange', sync);
    return () => removeEventListener('hashchange', sync);
  }, []);

  if (s.status === 'loading') return <Centered><p className="mt-6 text-bone/70" aria-live="polite">Checking your session…</p></Centered>;
  if (s.status === 'out')
    return (
      <Centered>
        {s.error && <p role="alert" className="mt-6 text-copper-hi">{s.error}</p>}
        <button type="button" className={`mt-8 ${button}`} onClick={() => void signIn('/')}>Sign in with Google</button>
      </Centered>
    );
  if (!s.user.groups.includes('admin'))
    return (
      <Centered>
        <p className="mt-6 text-lg">Not authorised</p>
        <p className="mt-2 text-bone/70">{s.user.email ?? s.user.name} is not an administrator.</p>
        <button type="button" className={`mt-8 ${ghost}`} onClick={() => void signOut()}>Sign out</button>
      </Centered>
    );

  return (
    <div className="min-h-[100svh] md:grid md:grid-cols-[220px_1fr]">
      <aside className="border-b rule p-5 md:border-b-0 md:border-r">
        <p className="font-display text-3xl">Studio</p>
        <nav aria-label="Sections" className="mt-8">
          <ul className="flex flex-wrap gap-2 font-mono text-sm md:flex-col">
            {SECTIONS.map((x) => (
              <li key={x.id}>
                {x.disabled
                  ? <span aria-disabled="true" className="block px-3 py-2 text-ash">{x.label} <span className="text-xs">(soon)</span></span>
                  : <a href={`#${x.id}`} aria-current={section === x.id ? 'page' : undefined}
                      className={`block rounded px-3 py-2 hover:text-copper-hi ${section === x.id ? 'bg-bone/10 text-copper-hi' : ''}`}>{x.label}</a>}
              </li>
            ))}
          </ul>
        </nav>
      </aside>
      <div className="min-w-0">
        <header className="flex items-center justify-end gap-4 border-b rule px-5 py-3 md:px-10">
          <span className="text-sm text-bone/70">{s.user.name ?? s.user.email}</span>
          <button type="button" className={ghost} onClick={() => void signOut()}>Sign out</button>
        </header>
        <main id="main" className="px-5 py-10 md:px-10">{children(section)}</main>
      </div>
    </div>
  );
}
