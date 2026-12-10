// node --test web/scripts/fetch-blog.test.mjs
// The Amplify guard (AWS_BRANCH set): a failed export fails the build, and fixtures are refused. Never falls back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const script = path.join(import.meta.dirname, 'fetch-blog.mjs');
const out = path.join(import.meta.dirname, '..', '.blog', 'blog.json');
const snapshot = () => (existsSync(out) ? readFileSync(out, 'utf8') : null);
const run = (env) => new Promise((resolve) => {
  const base = { ...process.env, SITE_TARGET: '', BLOG_FIXTURE: '', BLOG_FIXTURE_FILE: '', NEXT_PUBLIC_BLOG_API: '' };
  for (const k of ['BLOG_FIXTURE', 'BLOG_FIXTURE_FILE', 'NEXT_PUBLIC_BLOG_API', 'SITE_TARGET']) delete base[k];
  const p = spawn(process.execPath, [script], { env: { ...base, ...env } });
  let text = '';
  p.stdout.on('data', (d) => (text += d)); p.stderr.on('data', (d) => (text += d));
  p.on('close', (code) => resolve({ code, text }));
});
const noFallback = async (env) => {
  const before = snapshot();
  const r = await run({ AWS_BRANCH: 'main', ...env });
  assert.notEqual(r.code, 0, r.text);
  assert.match(r.text, /fetch-blog FAILED/);
  assert.doesNotMatch(r.text, /fetch-blog: fixture/);
  assert.equal(snapshot(), before); // .blog/blog.json untouched
  return r.text;
};

test('on Amplify, an export that answers an error fails the build and does not use the fixture', async () => {
  // A non-transient status, so the retry loop (2+4+8+16 s for network errors and 5xx) ends at once.
  const server = createServer((_, res) => res.writeHead(404, { 'content-type': 'application/json' }).end('{"error":"not_found"}'));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    assert.match(await noFallback({ NEXT_PUBLIC_BLOG_API: `http://127.0.0.1:${server.address().port}` }), /HTTP 404/);
  } finally { server.close(); }
});

test('on Amplify, a missing API URL fails the build and does not use the fixture', async () => {
  assert.match(await noFallback({}), /NEXT_PUBLIC_BLOG_API is not set/);
});

test('on Amplify, BLOG_FIXTURE=1 is refused', async () => {
  assert.match(await noFallback({ BLOG_FIXTURE: '1', NEXT_PUBLIC_BLOG_API: 'http://127.0.0.1:9' }), /fixtures never ship/);
});
