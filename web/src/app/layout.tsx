import type { Metadata, Viewport } from "next";
import { HOME_DESCRIPTION as description, HOME_TITLE as title, profile, SITE_URL } from "@/content/site";
import { fontVars } from "./fonts";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title,
  description,
  icons: { icon: "/favicon.svg" },
  openGraph: {
    type: "website",
    title,
    description,
    siteName: "Joshua.Cloud",
    images: [{ url: "/og.png", width: 1200, height: 630, alt: `${profile.name} — ${profile.tagline}` }],
  },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = { themeColor: "#0B0B0C", colorScheme: "dark" };

const jsonLd = {
  "@context": "https://schema.org",
  "@type": "Person",
  name: profile.name,
  jobTitle: "Cloud & DevOps Engineer",
  url: SITE_URL,
  sameAs: [profile.links.linkedin, profile.links.github, profile.links.devto],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={fontVars}>
      <body>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
        {children}
      </body>
    </html>
  );
}
