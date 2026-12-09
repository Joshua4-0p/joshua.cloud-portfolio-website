import type { Metadata } from 'next';
import { HOME_DESCRIPTION, HOME_TITLE, profile } from '@/content/site';
import Nav from '@/components/Nav';
import MotionInit from '@/components/MotionInit';
import Hero from '@/components/sections/Hero';
import About from '@/components/sections/About';
import Superpowers from '@/components/sections/Superpowers';
import Work from '@/components/sections/Work';
import Recognition from '@/components/sections/Recognition';
import Experience from '@/components/sections/Experience';
import Community from '@/components/sections/Community';
import Contact from '@/components/sections/Contact';
import Footer from '@/components/sections/Footer';
import DrumSection from '@/components/drum/DrumSection';
import SoundPill from '@/components/SoundPill';

// Next merges metadata shallowly: openGraph/twitter here replace the layout's, so they are complete.
const ogImage = { url: '/og.png', width: 1200, height: 630, alt: `${profile.name} — ${profile.tagline}` };
export const metadata: Metadata = {
  alternates: { canonical: '/' },
  openGraph: { type: 'website', url: '/', title: HOME_TITLE, description: HOME_DESCRIPTION, siteName: 'Joshua.Cloud', images: [ogImage] },
  twitter: { card: 'summary_large_image', title: HOME_TITLE, description: HOME_DESCRIPTION, images: ['/og.png'] },
};

export default function Home() {
  return (
    <>
      <Nav />
      <main id="main" tabIndex={-1} className="outline-none">
        <Hero />
        <About />
        <Superpowers />
        <Work />
        <Recognition />
        <Experience />
        <Community />
        <DrumSection initialMode="normal" />
        <Contact />
      </main>
      <Footer soundToggle={<SoundPill variant="inline" />} />
      <SoundPill />
      <MotionInit />
    </>
  );
}
