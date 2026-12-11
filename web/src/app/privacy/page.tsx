import type { Metadata } from 'next';
import Link from 'next/link';
import { profile } from '@/content/site';
import Nav from '@/components/Nav';
import MotionInit from '@/components/MotionInit';
import Footer from '@/components/sections/Footer';
import SoundPill from '@/components/SoundPill';

// Plain-language privacy notice (blog design §6, §8.6, §9, §10). Every statement must match what the code does.
const UPDATED = '11 Dec 2026';
const title = `Privacy — ${profile.name}`;
const description = 'What this site stores about you, where it is kept and how to delete it. No analytics, no ad trackers, no third-party scripts.';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: '/privacy/' },
  openGraph: { type: 'website', url: '/privacy/', title, description, siteName: 'Joshua.Cloud', images: [{ url: '/og.png', width: 1200, height: 630 }] },
  twitter: { card: 'summary_large_image', title, description, images: ['/og.png'] },
};

const H2 = ({ children }: { children: React.ReactNode }) => (
  <h2 className="font-display mb-5 mt-16 text-[clamp(32px,4vw,52px)] leading-tight">{children}</h2>
);
const Code = ({ children }: { children: React.ReactNode }) => <code className="font-mono text-[0.9em] text-copper-hi">{children}</code>;
const link = 'underline decoration-copper underline-offset-4 hover:text-copper-hi';

export default function PrivacyPage() {
  const mail = <a className={link} href={`mailto:${profile.email}`}>{profile.email}</a>;
  return (
    <>
      <Nav />
      <main id="main" tabIndex={-1} className="px-5 pb-24 pt-32 outline-none md:px-10 md:pt-40">
        <div className="mx-auto max-w-[1240px]">
          <p className="font-mono text-xs tracking-[0.25em] text-copper-hi">PRIVACY</p>
          <h1 data-reveal className="font-display mt-4 text-[clamp(56px,10vw,140px)] leading-none">Privacy</h1>
          <div className="mt-8 max-w-[70ch] space-y-4 text-[17px] leading-relaxed text-bone/85 [&_li]:mt-2 [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5">
            <p className="text-lg">
              This site is run by {profile.name}. This page says what it stores about you, where, and how to delete it.
              Short version: there are no analytics, no advertising trackers and no third-party scripts.
            </p>
            <p className="font-mono text-xs tracking-wide text-ash">Last updated {UPDATED}</p>

            <H2>Reading the blog</H2>
            <p>
              To count views and readers, your browser makes up a random id the first time you open an article and keeps it in
              its localStorage under <Code>blog.visitor</Code>. When you open an article, that id is sent to the server, which
              stores only a salted SHA-256 hash of it, never the id itself. Nothing ties it to your name or account.
            </p>
            <ul>
              <li>A record that you viewed the article expires automatically after 30 minutes, so reloading the page does not count twice.</li>
              <li>A record that you have read the article is kept, so each reader is counted once.</li>
              <li>To stop scripts from inflating the counts, views are also also counted per network (IP) address in short time windows, again as a salted SHA-256 hash, never the address itself. These counters expire on their own shortly after each window ends.</li>
            </ul>
            <p>Clearing this site&apos;s data in your browser gives you a new id.</p>

            <H2>Kept only in your browser</H2>
            <ul>
              <li>Your sound on/off choice and which drum messages you have decoded.</li>
              <li>When you sign in, your sign-in session, so you stay signed in. Signing out removes it.</li>
            </ul>

            <H2>The talking drum</H2>
            <p>
              Playing the talking drum sends only the four beats you played. They are counted, kept in a queue for 4 days and
              may be emailed to me. Nothing about you is attached.
            </p>

            <H2>Accounts, comments, likes and subscriptions</H2>
            <p>Accounts, comments and likes work as described here. Subscriptions are being added and will work as described once available.</p>
            <p>
              <strong className="text-bone">Accounts.</strong> You sign in with Google, through Amazon Cognito. From Google the site
              receives your name, your email address and your profile picture. Your profile keeps those, how you signed in and
              when the profile was created. You can add a headline, profession, current position, country and city if you want
              to; all of them are optional and you can change them later on your account page. Anyone who opens your profile card
              sees your name, picture, headline, profession, current position and country, never your city, and your email only
              if you turn on &ldquo;Show my email on my profile&rdquo; (off by default). Profile pictures are loaded from
              Google&apos;s servers.
            </p>
            <p>
              <strong className="text-bone">Comments and likes</strong> are public and show your name and headline. You can edit
              or delete your own comments. A new comment or reply is emailed to me with your name and its first 200 characters.
              To limit spam, the number of comments you post is counted per minute and per day; those counts expire on their own.
            </p>
            <p>
              <strong className="text-bone">Subscriptions.</strong> To get new articles you give your name and email, and if you
              want, your country, city and whether you are a student or working (with your job title). You choose everything or
              just some categories. Email updates and browser notifications are separate choices, each with its own consent
              record (when you agreed and to which wording). Email updates start only after you click the link in a
              confirmation email. For browser notifications, the address your browser gives for delivering them is stored.
              Every email has a one-click unsubscribe link.
            </p>

            <H2>Deleting your data</H2>
            <ul>
              <li>Delete your account from <Link className={link} href="/account/">your account page</Link>: your profile, your likes and your sign-in are deleted. Your comments are not: their text stays on the articles, shown as &ldquo;Deleted user&rdquo;. Delete any comment you want gone before you delete your account.</li>
              <li>Unsubscribe with the link in any email, or remove yourself entirely from your subscription preferences.</li>
              <li>Or email me at {mail} and I will delete what the site holds about you.</li>
              <li>To delete what is kept only in your browser, clear this site&apos;s data in your browser settings.</li>
            </ul>

            <H2>Where it is kept</H2>
            <p>
              On Amazon Web Services in the us-east-1 region (N. Virginia, USA): accounts in Amazon Cognito; profiles, comments,
              likes, subscriptions and the hashed reading counts in Amazon DynamoDB; article images in Amazon S3, served through
              Amazon CloudFront. The pages are served by AWS Amplify Hosting, which keeps standard web request logs.
            </p>
            <p>
              Share buttons are plain links: nothing loads from those sites unless you click one. Questions? Email {mail}.
            </p>
          </div>
        </div>
      </main>
      <Footer soundToggle={<SoundPill variant="inline" />} />
      <SoundPill />
      <MotionInit />
    </>
  );
}
