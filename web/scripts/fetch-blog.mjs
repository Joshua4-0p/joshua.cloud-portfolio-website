// prebuild: writes .blog/blog.json, the only source of blog pages.
// Local (AWS_BRANCH unset) or BLOG_FIXTURE=1: copies the fixture. On Amplify: GET <blog API>/blog/export, and any
// failure fails the build so the previous site stays live.
import { mkdirSync, copyFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, '.blog', 'blog.json');
mkdirSync(path.dirname(out), { recursive: true });

if (process.env.BLOG_FIXTURE === '1' || !process.env.AWS_BRANCH) {
  const fixture = path.resolve(root, process.env.BLOG_FIXTURE_FILE ?? 'e2e/fixtures/blog.json');
  copyFileSync(fixture, out);
  console.log(`fetch-blog: fixture ${path.relative(root, fixture)}`);
} else {
  const base = (process.env.NEXT_PUBLIC_BLOG_API ?? '').replace(/\/$/, '');
  try {
    if (!base) throw new Error('NEXT_PUBLIC_BLOG_API is not set');
    const res = await fetch(`${base}/blog/export`, { signal: AbortSignal.timeout(20_000), cache: 'no-store' });
    if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!Array.isArray(data?.articles) || !Array.isArray(data?.categories)) throw new Error('unexpected export shape');
    writeFileSync(out, JSON.stringify(data));
    console.log(`fetch-blog: ${data.articles.length} published article(s) from ${base}`);
  } catch (e) {
    console.error(`fetch-blog FAILED: ${e?.message ?? e}`);
    process.exit(1);
  }
}
