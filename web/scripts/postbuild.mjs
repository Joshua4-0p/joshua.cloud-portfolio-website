// postbuild. Admin site (SITE_TARGET=admin): drop everything Next copied from public/ (the portfolio's sitemap, images,
// certificates…: the admin uses none of it and stays neutral) and block all crawling.
// Portfolio-only postbuild steps (e.g. the Pagefind index) belong after the admin exit.
import { readdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if (process.env.SITE_TARGET === 'admin') {
  const out = path.join(root, process.env.NEXT_EXPORT_DIR || 'out');
  for (const name of readdirSync(path.join(root, 'public'))) rmSync(path.join(out, name), { recursive: true, force: true });
  writeFileSync(path.join(out, 'robots.txt'), 'User-agent: *\nDisallow: /\n');
  console.log(`postbuild: admin site in ${path.relative(root, out)}/`);
  process.exit(0);
}
