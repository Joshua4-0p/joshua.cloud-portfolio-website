import type { Metadata } from 'next';
import { profile } from '@/content/site';
import Nav from '@/components/Nav';
import MotionInit from '@/components/MotionInit';
import Footer from '@/components/sections/Footer';
import SoundPill from '@/components/SoundPill';
import AccountPanel from '@/components/AccountPanel';

// Sign-in callback and signed-in state. Profile fields arrive in Phase 7.
export const metadata: Metadata = {
  title: `Account — ${profile.name}`,
  robots: { index: false },
  alternates: { canonical: '/account/' },
};

export default function AccountPage() {
  return (
    <>
      <Nav />
      <main id="main" tabIndex={-1} className="px-5 pb-24 pt-32 outline-none md:px-10 md:pt-40">
        <div className="mx-auto max-w-[1240px]">
          <p className="font-mono text-xs tracking-[0.25em] text-copper-hi">ACCOUNT</p>
          <h1 className="font-display mt-4 text-[clamp(56px,10vw,140px)] leading-none">Your account</h1>
          <AccountPanel />
        </div>
      </main>
      <Footer soundToggle={<SoundPill variant="inline" />} />
      <SoundPill />
      <MotionInit />
    </>
  );
}
