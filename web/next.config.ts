import type { NextConfig } from "next";

// SITE_TARGET=admin builds the separate admin site from the *.admin.tsx files only; the portfolio never sees them.
const admin = process.env.SITE_TARGET === "admin";

const nextConfig: NextConfig = {
  output: "export",
  // With output: 'export' a custom distDir names the export folder (build-e2e-admin.mjs → out-admin); default `out`.
  ...(process.env.NEXT_EXPORT_DIR && { distDir: process.env.NEXT_EXPORT_DIR }),
  pageExtensions: admin ? ["admin.tsx", "admin.ts"] : ["tsx", "ts"],
  // The admin build's generated route types know only admin routes, so it type-checks without the portfolio routes.
  ...(admin && { typescript: { tsconfigPath: "tsconfig.admin.json" } }),
  images: { unoptimized: true },
  trailingSlash: true,
  turbopack: {
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
};

export default nextConfig;
