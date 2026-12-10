// node --test web/scripts/check-admin-split.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const script = path.join(import.meta.dirname, 'check-admin-split.mjs');
const run = (files, target = '') => {
  const root = mkdtempSync(path.join(tmpdir(), 'split-'));
  for (const [f, s] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    writeFileSync(path.join(root, f), s);
  }
  return spawnSync(process.execPath, [script], { env: { ...process.env, SPLIT_ROOT: root, SITE_TARGET: target } }).status;
};

test('pagefind/ or privacy/ in the admin build fails', () => {
  const env = (f) => run(f, 'admin');
  assert.equal(env({ 'out/pagefind/pagefind.js': 'x' }), 1);
  assert.equal(env({ 'out/privacy/index.html': 'x' }), 1);
  assert.equal(env({ 'out/edit/index.html': 'x' }), 0);
});
test('an article may say "Upload Markdown"', () => {
  assert.equal(run({ 'out/blog/post/index.html': 'Click Upload Markdown', 'out/blog/post/index.txt': 'Not authorised' }), 0);
});
test('admin UI text in portfolio JS fails', () => {
  assert.equal(run({ 'out/_next/static/chunks/a.js': '"Upload Markdown"' }), 1);
  assert.equal(run({ 'out/index.html': 'Not authorised' }), 1);
});
test('a published title in root files is not a failure; the same text in JS still is', () => {
  const blog = JSON.stringify({ articles: [{ title: 'How I Upload Markdown', description: 'Not authorised? Read on.', slug: 'upload-markdown' }] });
  const page = '<a href="/blog/upload-markdown/">How I Upload Markdown</a><p>Not authorised? Read on.</p>';
  assert.equal(run({ '.blog/blog.json': blog, 'out/index.html': page, 'out/index.txt': page, 'out/sitemap.xml': '<loc>https://x/blog/upload-markdown/</loc>' }), 0);
  assert.equal(run({ '.blog/blog.json': blog, 'out/_next/static/chunks/a.js': '"How I Upload Markdown"' }), 1);
  assert.equal(run({ '.blog/blog.json': blog, 'out/index.html': 'Upload Markdown' }), 1); // not an article string
});
test('a title inside its own description: the description is still stripped whole', () => {
  const blog = JSON.stringify({ articles: [{ title: 'Notes', description: 'Notes: Upload Markdown the easy way', slug: 'md' }] });
  assert.equal(run({ '.blog/blog.json': blog, 'out/index.html': '<h2>Notes</h2><p>Notes: Upload Markdown the easy way</p>' }), 0);
});
