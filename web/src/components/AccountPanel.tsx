'use client';
import { useEffect, useRef, useState } from 'react';
import { signIn, signOut } from '@/lib/auth';
import { useSession } from '@/lib/use-session';
import { blogApi, type ApiResult } from '@/lib/blog/api';
import type { MyProfile } from '@/lib/blog/types';
import ProfileForm from './blog/ProfileForm';
import ProfileCard from './blog/ProfileCard';

const button = 'rounded-full bg-copper px-6 py-3 font-medium text-ink hover:bg-copper-hi';
const ghost = 'rounded-full border rule px-6 py-3 font-medium text-bone hover:border-copper hover:text-copper-hi';

// One GET /me per page load. It creates the profile on the first sign-in (from the Cognito user) and says so with
// `created`; that sign-in then stays here to invite the optional fields instead of returning to the page it began on.
let meRequest: Promise<ApiResult<MyProfile>> | undefined;
const loadMe = () => (meRequest ??= blogApi<MyProfile>('/me', { auth: true }));
const firstSignIn = async () => { const r = await loadMe(); return r.ok && !!r.data.created; };

export default function AccountPanel() {
  const s = useSession(firstSignIn);
  return (
    <section aria-busy={s.status === 'loading'} className="mt-12 max-w-3xl">
      {s.status === 'loading' && <p className="text-bone/70">Checking your session…</p>}
      {s.status === 'out' && (
        <>
          {s.error && <p role="alert" className="mb-6 text-copper-hi">{s.error}</p>}
          <p className="text-bone/80">Sign in to like articles and join the conversation.</p>
          <button type="button" className={`mt-8 ${button}`} onClick={() => void signIn('/account/')}>Sign in</button>
        </>
      )}
      {s.status === 'in' && <Profile />}
    </section>
  );
}

function Profile() {
  const [me, setMe] = useState<MyProfile | 'error' | null>(null);
  const [saves, setSaves] = useState(0);
  const [welcome, setWelcome] = useState(false);
  useEffect(() => {
    void loadMe().then((r) => {
      meRequest = undefined; // a later visit (client-side navigation) reads fresh data
      setMe(r.ok ? r.data : 'error');
      if (r.ok && r.data.created) setWelcome(true);
    });
  }, []);

  if (me === null) return <p className="text-bone/70">Loading your profile…</p>;
  return (
    <>
      {me === 'error'
        ? <p role="alert" className="text-copper-hi">Your profile could not be loaded. Please reload the page.</p>
        : (
          <>
            {welcome && (
              <p className="rounded-2xl border border-copper/50 p-5 text-bone/90">
                Welcome! Your name and picture come from your sign-in. If you like, add a headline, profession, current
                position, country or city so readers know who is behind your likes and comments. All optional, all editable later.
              </p>
            )}
            <ProfileForm me={me} onSaved={(p) => { setMe(p); setSaves((n) => n + 1); }} />
            <p className="mt-10 text-bone/80">
              How others see you: <ProfileCard key={saves} sub={me.sub}>{me.name}</ProfileCard>
            </p>
          </>
        )}
      <div className="mt-12 flex flex-wrap gap-4 border-t rule pt-10">
        <button type="button" className={ghost} onClick={() => void signOut()}>Sign out</button>
      </div>
      <DeleteAccount />
    </>
  );
}

/** An in-page confirm step (not window.confirm). Comment text stays, shown as "Deleted user". */
function DeleteAccount() {
  const [step, setStep] = useState<'idle' | 'confirm' | 'busy'>('idle');
  const [error, setError] = useState('');
  const open = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (step === 'confirm') cancel.current?.focus(); }, [step]);

  async function remove() {
    setStep('busy');
    setError('');
    const r = await blogApi('/me', { method: 'DELETE', auth: true });
    if (r.ok) return void signOut();
    setStep('confirm');
    setError('Your account could not be deleted. Please try again.');
  }

  return (
    <div className="mt-16 rounded-2xl border border-copper/40 p-6">
      <h2 className="font-display text-3xl">Delete my account</h2>
      <p className="mt-3 text-bone/80">
        Deletes your profile, your likes and your sign-in. Your comments are not deleted: their text stays on the articles,
        shown as &ldquo;Deleted user&rdquo;, so threads keep making sense. If you want a comment gone, delete it before you
        delete your account.
      </p>
      {step === 'idle'
        ? <button ref={open} type="button" className={`mt-6 ${ghost}`} onClick={() => setStep('confirm')}>Delete my account</button>
        : (
          <div role="group" aria-label="Confirm account deletion" className="mt-6">
            <p className="font-medium text-bone">This cannot be undone. Delete your account?</p>
            <div className="mt-4 flex flex-wrap gap-4">
              <button type="button" disabled={step === 'busy'} className={`${button} disabled:opacity-60`} onClick={remove}>
                {step === 'busy' ? 'Deleting…' : 'Yes, delete my account'}
              </button>
              <button ref={cancel} type="button" disabled={step === 'busy'} className={ghost}
                onClick={() => { setStep('idle'); setError(''); requestAnimationFrame(() => open.current?.focus()); }}>Cancel</button>
            </div>
          </div>
        )}
      <p role="alert" className="mt-4 text-copper-hi">{error}</p>
    </div>
  );
}
