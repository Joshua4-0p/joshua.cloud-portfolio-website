// prebuild: writes .blog/blog.json, the only source of blog pages.
// Local (AWS_BRANCH unset) or BLOG_FIXTURE=1: copies the fixture. On Amplify: GET <blog API>/blog/export, and any
// failure fails the build so the previous site stays live.
import { mkdirSync, copyFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// The admin site (SITE_TARGET=admin) has no public blog pages.
if (process.env.SITE_TARGET === 'admin') {
  console.log('fetch-blog: skipped (admin site)');
  process.exit(0);
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, '.blog', 'blog.json');
mkdirSync(path.dirname(out), { recursive: true });

// Fixtures must never ship: on Amplify (AWS_BRANCH set) a fixture flag is a misconfiguration, not a choice.
if (process.env.AWS_BRANCH && (process.env.BLOG_FIXTURE || process.env.BLOG_FIXTURE_FILE)) {
  console.error('fetch-blog FAILED: BLOG_FIXTURE/BLOG_FIXTURE_FILE is set on Amplify (AWS_BRANCH set); fixtures never ship');
  process.exit(1);
}

if (process.env.BLOG_FIXTURE === '1' || !process.env.AWS_BRANCH) {
  const fixture = path.resolve(root, process.env.BLOG_FIXTURE_FILE ?? 'e2e/fixtures/blog.json');
  copyFileSync(fixture, out);
  console.log(`fetch-blog: fixture ${path.relative(root, fixture)}`);
} else {
  const base = (process.env.NEXT_PUBLIC_BLOG_API ?? '').replace(/\/$/, '');
  try {
    if (!base) throw new Error('NEXT_PUBLIC_BLOG_API is not set');
    // The export route is public and throttled: retry 429/5xx/network a few times so a busy API doesn't fail the build.
    let res;
    for (let i = 0; ; i++) {
      res = await fetch(`${base}/blog/export`, { signal: AbortSignal.timeout(20_000), cache: 'no-store' }).catch((e) => e);
      const transient = res instanceof Error || res.status === 429 || res.status >= 500;
      if (!transient || i === 4) break;
      console.warn(`fetch-blog: ${res.status ?? res.message}, retrying`);
      await new Promise((r) => setTimeout(r, 2000 * 2 ** i)); // 2, 4, 8, 16 s
    }
    if (res instanceof Error) throw res;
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
