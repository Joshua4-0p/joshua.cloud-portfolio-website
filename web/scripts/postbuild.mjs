// postbuild. Admin site (SITE_TARGET=admin): drop everything Next copied from public/ (the portfolio's sitemap, images,
// certificates…: the admin uses none of it and stays neutral) and block all crawling.
// Portfolio: the Pagefind search index of the article pages (only they carry data-pagefind-body) in out/pagefind/,
// same as `pagefind --site out --glob "blog/**/*.html" --output-subdir pagefind`. Any indexing error fails the build.
import { readdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, process.env.NEXT_EXPORT_DIR || 'out');
if (process.env.SITE_TARGET === 'admin') {
  for (const name of readdirSync(path.join(root, 'public'))) rmSync(path.join(out, name), { recursive: true, force: true });
  writeFileSync(path.join(out, 'robots.txt'), 'User-agent: *\nDisallow: /\n');
  console.log(`postbuild: admin site in ${path.relative(root, out)}/`);
  process.exit(0);
}

const fail = (step, errors) => {
  if (!errors.length) return;
  console.error(`postbuild: pagefind ${step} failed:\n${errors.join('\n')}`);
  process.exit(1);
};
const pagefind = await import('pagefind');
const { index, errors } = await pagefind.createIndex();
fail('createIndex', index ? errors : [...errors, 'no index']);
const added = await index.addDirectory({ path: out, glob: 'blog/**/*.html' });
fail('addDirectory', added.page_count ? added.errors : [...added.errors, `no pages under ${out}/blog/`]);
fail('writeFiles', (await index.writeFiles({ outputPath: path.join(out, 'pagefind') })).errors);
await pagefind.close();
console.log(`postbuild: pagefind scanned ${added.page_count} page(s) into ${path.relative(root, out)}/pagefind/`);
