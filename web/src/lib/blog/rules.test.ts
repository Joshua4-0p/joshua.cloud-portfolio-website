import { describe, it, expect } from 'vitest';
import { slugify, readingMinutes, imageUrls, imageKinds, imageMatches, maskCode, validateForPublish, piiHits, isMediaUrl } from './rules';

const host = 'media.example.net';
const ok = { title: 'T', description: 'a b c', body: 'x', categories: ['a'], tags: ['aws'] };

describe('rules', () => {
  it('slugify', () => expect(slugify('Hello, AWS CDK!')).toBe('hello-aws-cdk'));
  it('readingMinutes', () => expect(readingMinutes('word '.repeat(460))).toBe(2));
  it('imageUrls in order', () =>
    expect(imageUrls('![a](https://x/1.png) text ![b](https://x/2.png)')).toEqual(['https://x/1.png', 'https://x/2.png']));
  it('isMediaUrl', () => {
    expect(isMediaUrl('https://media.example.net/a.png', host)).toBe(true);
    expect(isMediaUrl('https://evil.net/a.png', host)).toBe(false);
    expect(isMediaUrl('http://media.example.net/a.png', host)).toBe(false);
  });
  it('validateForPublish accepts a valid article', () => expect(validateForPublish(ok, host)).toEqual({ ok: true }));
  it('validateForPublish lists every problem', () => {
    const r = validateForPublish(
      { ...ok, description: 'w '.repeat(151), categories: [], tags: ['a', 'b', 'c', 'd', 'Bad Tag'], body: '![x](https://evil.net/x.png)' },
      host,
    );
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.length).toBeGreaterThanOrEqual(5);
      expect(r.errors.join('|')).toMatch(/description/i);
      expect(r.errors.join('|')).toMatch(/categor/i);
      expect(r.errors.join('|')).toMatch(/tags/);
      expect(r.errors.join('|')).toMatch(/Bad Tag/);
      expect(r.errors.join('|')).toMatch(/evil\.net/);
    }
  });
  it('piiHits flags a phone number without echoing it', () => {
    const h = piiHits('call 677123456');
    expect(h.length).toBeGreaterThan(0);
    expect(h.join()).not.toContain('677123456');
  });
  it('piiHits is quiet on clean text', () => expect(piiHits('hello world 2024')).toEqual([]));
  it('piiHits still matches the words its regex sources spell with classes', () =>
    expect(piiHits('my cgpa, Date of Birth and WhatsApp: x')).toEqual(['grade point average', 'birth or WhatsApp detail']));

  describe('code-aware image check', () => {
    it('reference definitions stay linear on 200 KB of "[a" lines', () => {
      const md = '[a\n'.repeat(66_000) + ']';
      const t = Date.now();
      imageMatches(md);
      expect(Date.now() - t).toBeLessThan(500);
    });
    const badge = '![b](https://github.com/x/badge.svg)';
    const real = '![r](https://evil.net/r.png)';
    const code = [
      '```md\n' + badge + '\n```',
      '~~~\n' + badge + '\n~~~',
      '````\n```\n' + badge + '\n```\n````', // a longer fence is closed only by one as long
      'Write `' + badge + '` in your README.',
      'Or ``' + badge + ' with a ` inside``.',
    ];
    it('maskCode keeps offsets and newlines', () => {
      const md = 'a `x` b\n```\ncode\n```\nc';
      const m = maskCode(md);
      expect(m.length).toBe(md.length);
      expect(m).toBe('a     b\n   \n    \n   \nc');
    });
    for (const c of code) {
      it(`ignores image syntax in code: ${c.split('\n')[0]}`, () => {
        expect(imageUrls(c)).toEqual([]);
        expect(imageKinds(c)).toEqual({ webImages: [], localImages: [] });
        expect(imageMatches(c)).toEqual([]);
        expect(validateForPublish({ ...ok, body: c }, host)).toEqual({ ok: true });
      });
    }
    it('still finds a real image next to code, with offsets for the swap', () => {
      const md = '```\n' + badge + '\n```\n' + real + ' and `' + real + '`';
      expect(imageUrls(md)).toEqual(['https://evil.net/r.png']);
      const [m] = imageMatches(md);
      expect(md.slice(m.start, m.end)).toBe('https://evil.net/r.png');
      expect(m.start).toBe(md.indexOf(real) + 5);
      const r = validateForPublish({ ...ok, body: md }, host);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.errors).toEqual(['Image not hosted on media.example.net: https://evil.net/r.png']);
    });
    it('catches nested-bracket alt text and escaped brackets', () => {
      expect(imageUrls('![a [b] c](https://evil.net/1.png) ![a [b [c]]](https://evil.net/2.png) ![x\\]y](https://evil.net/3.png)'))
        .toEqual(['https://evil.net/1.png', 'https://evil.net/2.png', 'https://evil.net/3.png']);
    });
    it('catches reference-style images, at the definition', () => {
      const md = '![a][Logo] ![b][] ![c]\n\n[logo]: https://evil.net/1.png\n[B]: <https://evil.net/2.png>\n  [c]:\n  https://evil.net/3.png "t"\n[unused]: https://evil.net/link\n![a](https://evil.net/0.png)';
      expect(imageUrls(md)).toEqual(['https://evil.net/1.png', 'https://evil.net/2.png', 'https://evil.net/3.png', 'https://evil.net/0.png']);
      for (const m of imageMatches(md)) expect(md.slice(m.start, m.end)).toBe(m.url);
      expect(imageUrls('```\n![a][r]\n```\n[r]: https://evil.net/1.png')).toEqual([]); // the use is code: a plain link definition
    });
  });
});
