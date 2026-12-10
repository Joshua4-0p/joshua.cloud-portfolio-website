// node --test web/scripts/check-pii.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const script = path.join(import.meta.dirname, 'check-pii.mjs');
const run = (files) => {
  const root = mkdtempSync(path.join(tmpdir(), 'pii-'));
  for (const [f, s] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    writeFileSync(path.join(root, f), s);
  }
  return spawnSync(process.execPath, [script], { env: { ...process.env, PII_ROOT: root } }).status;
};
const blog = (articles) => JSON.stringify({ articles });

test('a published title with a PII needle in root files passes; the same text in JS still fails', () => {
  const b = blog([{ title: 'Why CGPA is not a skill', description: 'Grades & growth.', slug: 'why-cgpa' }]);
  const page = '<a href="/blog/why-cgpa/">Why CGPA is not a skill</a><p>Grades &amp; growth.</p>';
  assert.equal(run({ '.blog/blog.json': b, 'out/index.html': page, 'out/index.txt': '"Why CGPA is not a skill"', 'out/sitemap.xml': '<loc>https://x/blog/why-cgpa/</loc>' }), 0);
  assert.equal(run({ '.blog/blog.json': b, 'out/_next/static/chunks/a.js': '"Why CGPA is not a skill"' }), 1);
  assert.equal(run({ '.blog/blog.json': b, 'out/index.html': 'My CGPA' }), 1); // not an article string
});

test('a title that is part of its own description still strips the whole description', () => {
  const b = blog([{ title: 'Notes', description: 'Notes on CGPA', slug: 'notes' }]);
  assert.equal(run({ '.blog/blog.json': b, 'out/index.html': '<h2>Notes</h2><p>Notes on CGPA</p>' }), 0);
});
