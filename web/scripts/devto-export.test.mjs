// node --test web/scripts/devto-export.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from 'yaml';
import { safeSlug, toMarkdownFile } from './devto-export.mjs';

test('toMarkdownFile maps dev.to JSON to front matter and body', () => {
  const md = toMarkdownFile({
    id: 1, slug: 'my-post-3k2j', title: 'Colons: "quotes" & #hashes', description: 'Line one\nline two',
    tag_list: 'aws, serverless', cover_image: 'https://dev-to-uploads.s3.amazonaws.com/c.png', published_at: '2024-03-05T10:00:00Z',
    // v1-editor articles carry their own front matter inside body_markdown: stripped, its series kept.
    body_markdown: '---\ntitle: Old\npublished: true\nseries: Serverless 101\n---\n\nHello **world**.\n',
  });
  const [, fm, body] = md.split(/^---$/m);
  assert.deepEqual(parse(fm), {
    title: 'Colons: "quotes" & #hashes', description: 'Line one\nline two', tags: ['aws', 'serverless'],
    cover_image: 'https://dev-to-uploads.s3.amazonaws.com/c.png', series: 'Serverless 101', date: '2024-03-05T10:00:00Z',
  });
  assert.equal(body, '\n\nHello **world**.\n');

  const plain = toMarkdownFile({ title: 'T', description: null, tag_list: ['a'], published_at: '2024-01-01T00:00:00Z', body_markdown: 'Body' });
  assert.deepEqual(parse(plain.split(/^---$/m)[1]), { title: 'T', description: '', tags: ['a'], date: '2024-01-01T00:00:00Z' });
});

test('safeSlug keeps file names inside the output folder', () => {
  assert.equal(safeSlug('../../etc/passwd'), 'etc-passwd');
  assert.equal(safeSlug('My Post!'), 'my-post');
  assert.equal(safeSlug(undefined), '');
});
