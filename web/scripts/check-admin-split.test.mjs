// node --test web/scripts/check-admin-split.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const script = path.join(import.meta.dirname, 'check-admin-split.mjs');
const run = (files) => {
  const root = mkdtempSync(path.join(tmpdir(), 'split-'));
  for (const [f, s] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    writeFileSync(path.join(root, f), s);
  }
  return spawnSync(process.execPath, [script], { env: { ...process.env, SPLIT_ROOT: root, SITE_TARGET: '' } }).status;
};

test('an article may say "Upload Markdown"', () => {
  assert.equal(run({ 'out/blog/post/index.html': 'Click Upload Markdown', 'out/blog/post/index.txt': 'Not authorised' }), 0);
});
test('admin UI text in portfolio JS fails', () => {
  assert.equal(run({ 'out/_next/static/chunks/a.js': '"Upload Markdown"' }), 1);
  assert.equal(run({ 'out/index.html': 'Not authorised' }), 1);
});
