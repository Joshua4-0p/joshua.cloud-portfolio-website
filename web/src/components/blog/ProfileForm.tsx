'use client';
import { useState, type ReactNode } from 'react';
import { blogApi } from '@/lib/blog/api';
import { LIMITS } from '@/lib/blog/rules';
import type { MyProfile } from '@/lib/blog/types';

const TEXT = [
  ['name', 'Name', 'name'],
  ['headline', 'Headline', 'off'],
  ['profession', 'Profession', 'organization-title'],
  ['role', 'Current position', 'off'],
  ['country', 'Country', 'country-name'],
  ['city', 'City', 'address-level2'],
] as const;
type Field = (typeof TEXT)[number][0];

/** Edit your own profile (brief §6.2): name required, everything else optional, email private unless opted in. */
export default function ProfileForm({ me, onSaved, submitLabel = 'Save profile', children }: {
  me: MyProfile; onSaved: (p: MyProfile) => void; submitLabel?: string; children?: ReactNode;
}) {
  const [v, setV] = useState<Record<Field, string>>(() => Object.fromEntries(TEXT.map(([f]) => [f, me[f] ?? ''])) as Record<Field, string>);
  const [emailPublic, setEmailPublic] = useState(me.emailPublic);
  const [state, setState] = useState<{ busy?: boolean; ok?: string; error?: string }>({});

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setState({ busy: true });
    const r = await blogApi<MyProfile>('/me', { method: 'PUT', auth: true, body: JSON.stringify({ ...v, emailPublic }) });
    if (r.ok) { setState({ ok: 'Profile saved.' }); onSaved(r.data); return; }
    setState({ error: r.status === 400
      ? `Check your details: your name is required and each field can be at most ${LIMITS.profileChars} characters.`
      : 'Your profile could not be saved. Please try again.' });
  }

  const input = 'mt-2 w-full rounded-xl border rule bg-ink px-4 py-3 text-bone placeholder:text-ash focus:border-copper';
  return (
    <form onSubmit={save} className="mt-10 grid gap-6 md:grid-cols-2">
      {TEXT.map(([f, label, auto]) => (
        <label key={f} className={`block ${f === 'headline' ? 'md:col-span-2' : ''}`}>
          <span className="font-mono text-xs uppercase tracking-wider text-ash">{label}{f === 'name' ? ' (required)' : ''}</span>
          <input className={input} value={v[f]} required={f === 'name'} maxLength={LIMITS.profileChars} autoComplete={auto}
            placeholder={f === 'headline' ? 'Cloud Architect | DevOps Engineer | AWS Community Builder' : undefined}
            onChange={(e) => setV({ ...v, [f]: e.target.value })} />
        </label>
      ))}
      <label className="flex items-start gap-3 md:col-span-2">
        <input type="checkbox" className="mt-1 h-5 w-5 accent-copper" checked={emailPublic} onChange={(e) => setEmailPublic(e.target.checked)} />
        <span>
          Show my email on my profile
          <span className="mt-1 block font-mono text-xs text-ash">{me.email ? `${me.email} · ` : ''}off by default; only people who open your profile card see it</span>
        </span>
      </label>
      <div className="flex flex-wrap items-center gap-4 md:col-span-2">
        <button type="submit" disabled={state.busy} className="rounded-full bg-copper px-6 py-3 font-medium text-ink hover:bg-copper-hi disabled:opacity-60">
          {state.busy ? 'Saving…' : submitLabel}
        </button>
        {children && <fieldset disabled={state.busy} className="contents">{children}</fieldset>}
        <p role="status" className="text-bone">{state.ok}</p>
        <p role="alert" className="text-copper-hi">{state.error}</p>
      </div>
    </form>
  );
}
