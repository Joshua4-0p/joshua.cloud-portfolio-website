import { describe, it, expect } from 'vitest';
import { slugify, readingMinutes, imageUrls, validateForPublish, piiHits, isMediaUrl } from './rules';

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
});
