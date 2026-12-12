'use client';
import { useEffect, useRef, useState } from 'react';
import { signOut } from '@/lib/auth';
import { useSession } from '@/lib/use-session';
import { blogApi, type ApiResult } from '@/lib/blog/api';
import type { MyProfile } from '@/lib/blog/types';
import ProfileForm from './blog/ProfileForm';
import ProfileCard, { Avatar } from './blog/ProfileCard';
import SignInButton from './blog/SignInButton';

const button = 'rounded-full bg-copper px-6 py-3 font-medium text-ink hover:bg-copper-hi';
const ghost = 'rounded-full border rule px-6 py-3 font-medium text-bone hover:border-copper hover:text-copper-hi';

// One GET /me per page load. It creates the profile on the first sign-in (from the Cognito user) and says so with
// `created`; that sign-in then stays here for the welcome step, which sends the reader on to `returnTo`.
let returnTo = '';
let meRequest: Promise<ApiResult<MyProfile>> | undefined;
const loadMe = () => (meRequest ??= blogApi<MyProfile>('/me', { auth: true }));
const firstSignIn = async (to: string) => { returnTo = to; const r = await loadMe(); return r.ok && !!r.data.created; };

export default function AccountPanel() {
  const s = useSession(firstSignIn);
  return (
    <section aria-busy={s.status === 'loading'} className="mt-12 max-w-3xl">
      {s.status === 'loading' && <p className="text-bone/70">Checking your session…</p>}
      {s.status === 'out' && (
        <>
          {s.error && <p role="alert" className="mb-6 text-copper-hi">{s.error}</p>}
          <p className="text-bone/80">Sign in to like articles and join the conversation.</p>
          <SignInButton returnTo="/account/" className={`mt-8 ${button}`} />
        </>
      )}
      {s.status === 'in' && <Profile />}
    </section>
  );
}

function Profile() {
  const [me, setMe] = useState<MyProfile | 'error' | null>(null);
  const [saves, setSaves] = useState(0);
  const [note, setNote] = useState(''); // set when Welcome hands over to the account view in place
  const noteRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (note) noteRef.current?.focus(); }, [note]);
  useEffect(() => {
    void loadMe().then((r) => {
      meRequest = undefined; // a later visit (client-side navigation) reads fresh data
      setMe(r.ok ? r.data : 'error');
    });
  }, []);

  if (me === null) return <p className="text-bone/70">Loading your profile…</p>;
  if (me !== 'error' && me.created) {
    const done = (saved?: MyProfile) => {
      if (returnTo && new URL(returnTo, location.origin).pathname !== '/account/') return location.replace(returnTo);
      setMe({ ...(saved ?? me), created: undefined });
      setNote(saved ? 'Profile saved.' : 'You can edit your profile any time.');
    };
    return <Welcome me={me} onDone={done} />;
  }
  return (
    <>
      {me === 'error'
        ? <p role="alert" className="text-copper-hi">Your profile could not be loaded. Please reload the page.</p>
        : (
          <>
            {note && <p ref={noteRef} tabIndex={-1} role="status" className="mt-6 text-bone outline-none">{note}</p>}
            <ProfileForm me={me} onSaved={(p) => { setMe(p); setSaves((n) => n + 1); setNote(''); }} />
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

/** First sign-in: the optional profile fields, then back to the page the sign-in started from. */
function Welcome({ me, onDone }: { me: MyProfile; onDone: (saved?: MyProfile) => void }) {
  const first = me.name.split(' ')[0].toUpperCase();
  return (
    <>
      <h2 className="font-display text-5xl md:text-6xl">{first ? `WELCOME, ${first}` : 'WELCOME'}</h2>
      <p className="mt-6 flex items-center gap-3 text-bone/85">
        <Avatar name={me.name} picture={me.picture} /> {me.name} · from your Google account
      </p>
      <p className="mt-6 text-bone/85">Tell readers a little about you (all optional):</p>
      <ProfileForm me={me} onSaved={onDone} submitLabel="Save and continue">
        <button type="button" className={ghost} onClick={() => onDone()}>Skip for now →</button>
      </ProfileForm>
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
