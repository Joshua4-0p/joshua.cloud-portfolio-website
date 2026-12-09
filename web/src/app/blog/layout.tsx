import Nav from '@/components/Nav';
import MotionInit from '@/components/MotionInit';
import Footer from '@/components/sections/Footer';
import SoundPill from '@/components/SoundPill';

// The blog is the portfolio: same Nav, Footer, floating SoundPill (it restores a remembered sound choice) and motion.
// No 3D here.
export default function BlogLayout({ children }: LayoutProps<'/blog'>) {
  return (
    <>
      <Nav />
      <main id="main" tabIndex={-1} className="px-5 pb-24 pt-32 outline-none md:px-10 md:pt-40">
        <div className="mx-auto max-w-[1240px]">{children}</div>
      </main>
      <Footer soundToggle={<SoundPill variant="inline" />} />
      <SoundPill />
      <MotionInit />
    </>
  );
}
