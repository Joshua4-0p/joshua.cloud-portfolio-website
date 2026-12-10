import { describe, it, expect } from 'vitest';
import { readState, slugFromUrl, stateQuery, toCard } from './listing';
import type { PublicArticle } from './types';

describe('URL state', () => {
  it('reads q and category, defaulting to the full list', () => {
    expect(readState('')).toEqual({ q: '', category: undefined });
    expect(readState('?q=aws%20cdk&category=devops')).toEqual({ q: 'aws cdk', category: 'devops' });
    expect(readState('?category=')).toEqual({ q: '', category: undefined });
  });
  it('writes only the parts that are set', () => {
    expect(stateQuery({ q: '' })).toBe('');
    expect(stateQuery({ q: '   ' })).toBe('');
    expect(stateQuery({ q: 'aws cdk', category: 'devops' })).toBe('?q=aws+cdk&category=devops');
    expect(stateQuery({ q: '', category: 'devops' })).toBe('?category=devops');
  });
  it('round-trips', () => {
    const s = { q: 'a&b=c', category: 'cloud-computing' };
    expect(readState(stateQuery(s))).toEqual(s);
  });
});

describe('slugFromUrl', () => {
  it('maps a Pagefind result URL to the article slug', () => {
    expect(slugFromUrl('/blog/hello-cloud/')).toBe('hello-cloud');
    expect(slugFromUrl('/blog/hello-cloud/index.html')).toBe('hello-cloud');
  });
  it('ignores anything that is not an article page', () => {
    expect(slugFromUrl('/blog/')).toBeUndefined();
    expect(slugFromUrl('/blog/category/devops/')).toBeUndefined();
    expect(slugFromUrl('/how-it-works/')).toBeUndefined();
  });
});

describe('toCard', () => {
  it('keeps only card fields, and drops a missing cover', () => {
    const a: PublicArticle = {
      id: 'i', slug: 's', title: 't', description: 'd', body: 'secret body', categories: ['c'], tags: ['x'],
      date: '2026-01-01T00:00:00.000Z', readingMinutes: 3, series: { id: 'x', slug: 'x', name: 'X', position: 1 },
    };
    expect(toCard(a)).toEqual({ id: 'i', slug: 's', title: 't', description: 'd', date: a.date, categories: ['c'], tags: ['x'] });
    expect(toCard({ ...a, coverImage: '/c.webp' }).coverImage).toBe('/c.webp');
  });
});
