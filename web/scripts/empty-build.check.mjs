// Zero-article build check (Review Focus 4). Not in the default `scripts/*.test.mjs` glob because it rebuilds out/.
//   npm run test:empty-build      (then `npm run build:e2e` to restore the normal fixture build)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const walk = (d) => readdirSync(d).flatMap((n) => { const p = path.join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });

test('a build with zero published articles succeeds and publishes no placeholder', () => {
  // Same env as scripts/build-e2e.mjs, plus the empty fixture.
  execSync('npm run build', { cwd: root, stdio: 'inherit', env: {
    ...process.env, BLOG_FIXTURE: '1', BLOG_FIXTURE_FILE: 'e2e/fixtures/blog-empty.json',
    NEXT_PUBLIC_DRUM_API: 'https://example.execute-api.us-east-1.amazonaws.com',
    NEXT_PUBLIC_BLOG_API: 'https://blog.example.execute-api.us-east-1.amazonaws.com',
  } });
  const pages = walk(path.join(root, 'out')).filter((f) => /[\\/]__empty__[\\/]index\.html$/.test(f));
  assert.ok(pages.length >= 1, 'expected at least one __empty__ placeholder page');
  for (const f of pages) assert.match(readFileSync(f, 'utf8'), /<meta name="robots" content="[^"]*noindex/i, `${f} must be noindex`);
  for (const f of ['sitemap.xml', 'blog/rss.xml']) {
    assert.ok(existsSync(path.join(root, 'out', f)), `${f} missing`);
    assert.ok(!readFileSync(path.join(root, 'out', f), 'utf8').includes('__empty__'), `${f} lists a placeholder`);
  }
});
