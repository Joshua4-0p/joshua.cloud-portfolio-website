import type { Metadata, Viewport } from "next";
import { fontVars } from "./fonts";
import "./globals.css";

// Root layout of the separate admin site (SITE_TARGET=admin). Neutral title, never indexed, no portfolio chrome.
export const metadata: Metadata = { title: "Studio", robots: { index: false, follow: false } };
export const viewport: Viewport = { themeColor: "#0B0B0C", colorScheme: "dark" };

export default function AdminLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={fontVars}>
      <body>{children}</body>
    </html>
  );
}
