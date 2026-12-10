// The admin is a separate site (spec §16). Runs in `npm run pii`. On Amplify `out/` is the portfolio build on one
// app and the admin build on the other, so SITE_TARGET says which it is; locally `out-admin/` is checked too.
// Optional env ADMIN_CLIENT_ID / ADMIN_API_HOST: also fail if the portfolio contains them (never hardcode them here).
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { articleStripper } from './article-text.mjs';

const root = process.env.SPLIT_ROOT ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'); // SPLIT_ROOT: self-test only
const fails = [];
const strip = articleStripper(root);
const files = (dir) => readdirSync(dir).flatMap((n) => {
  const p = path.join(dir, n);
  return statSync(p).isDirectory() ? files(p) : [p];
});
const TEXT = /\.(html?|js|mjs|css|json|txt|xml|map|svg|webmanifest)$/i;

// portfolio build contains no admin code
function checkPortfolio(dir) {
  const name = path.relative(root, dir);
  if (existsSync(path.join(dir, 'edit'))) fails.push(`${name}/edit/ exists in the portfolio build`);
  // The UI strings survive minification (component names do not). '/admin/' covers every admin API route, but only in
  // JS. Article pages (out/blog, out/pagefind) are the owner's own text and may mention any of these: admin code can
  // only leak through out/_next or a route folder, which stay scanned.
  const needles = ['Not authorised', 'Upload Markdown', process.env.ADMIN_API_HOST, process.env.ADMIN_CLIENT_ID].filter(Boolean);
  const skip = ['blog', 'pagefind'].map((d) => path.join(dir, d) + path.sep);
  for (const f of files(dir).filter((f) => TEXT.test(f) && !skip.some((s) => f.startsWith(s)))) {
    const s = strip(f, readFileSync(f, 'utf8'));
    for (const n of /\.(m?js|map)$/i.test(f) ? [...needles, '/admin/'] : needles)
      if (s.includes(n)) fails.push(`${path.relative(root, f)} contains an admin marker`);
  }
}
// admin build contains no portfolio pages
function checkAdmin(dir) {
  const name = path.relative(root, dir);
  for (const p of ['blog', 'how-it-works', 'account', 'pagefind', 'privacy', 'sitemap.xml'])
    if (existsSync(path.join(dir, p))) fails.push(`${name}/${p} exists in the admin build`);
}

const out = path.join(root, 'out'), outAdmin = path.join(root, 'out-admin');
const admin = process.env.SITE_TARGET === 'admin';
if (existsSync(out)) (admin ? checkAdmin : checkPortfolio)(out);
if (existsSync(outAdmin)) checkAdmin(outAdmin);

if (fails.length) {
  console.error(`Admin split check FAILED:\n${fails.join('\n')}`);
  process.exit(1);
}
console.log(`Admin split check passed (out/ = ${admin ? 'admin' : 'portfolio'}${existsSync(outAdmin) ? ', out-admin/ = admin' : ''}).`);
