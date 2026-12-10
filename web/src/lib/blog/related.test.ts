import { describe, it, expect } from 'vitest';
import { relatedArticles, seriesNav } from './related';
import type { PublicArticle } from './types';

const art = (slug: string, over: Partial<PublicArticle> = {}): PublicArticle => ({
  id: slug, slug, title: slug.toUpperCase(), description: '', body: '', categories: [], tags: [],
  date: '2026-01-01T00:00:00.000Z', readingMinutes: 1, ...over,
});
const part = (slug: string, position: number, date: string) =>
  art(slug, { date, series: { id: 's', slug: 'cdk', name: 'CDK', position } });

describe('relatedArticles', () => {
  it('related ranks shared tags above shared categories and excludes the same series', () => {
    const me = art('me', { tags: ['aws', 'cdk'], categories: ['devops', 'cloud'], series: { id: 's', slug: 'cdk', name: 'CDK', position: 1 } });
    const all = [
      me,
      art('one-cat', { categories: ['devops'] }), // 1
      art('one-tag', { tags: ['aws'] }), // 2
      art('two-cats', { categories: ['devops', 'cloud'], date: '2026-02-01T00:00:00.000Z' }), // 2, newer
      art('tag-and-cat', { tags: ['cdk'], categories: ['cloud'] }), // 3
      art('sibling', { tags: ['aws', 'cdk'], series: { id: 's', slug: 'cdk', name: 'CDK', position: 2 } }), // same series
      art('nothing', { tags: ['x'], categories: ['y'] }), // 0: not related
    ];
    expect(relatedArticles(me, all).map((a) => a.slug)).toEqual(['tag-and-cat', 'two-cats', 'one-tag']);
    expect(relatedArticles(me, all, 10).map((a) => a.slug)).toEqual(['tag-and-cat', 'two-cats', 'one-tag', 'one-cat']);
  });
});

describe('seriesNav', () => {
  it('series nav skips unpublished parts', () => {
    const p1 = part('p1', 1, '2026-01-01T00:00:00.000Z');
    const p3 = part('p3', 3, '2026-03-01T00:00:00.000Z'); // part 2 is unpublished: not in the export
    const nav = seriesNav(p3, [p3, art('solo'), p1])!;
    expect(nav.parts.map((p) => p.slug)).toEqual(['p1', 'p3']);
    expect(nav.index).toBe(1);
    expect(nav.prev).toEqual({ slug: 'p1', title: 'P1' });
    expect(nav.next).toBeUndefined();
    expect(nav.series).toEqual({ id: 's', slug: 'cdk', name: 'CDK' });
    expect(seriesNav(p1, [p3, p1])!.next).toEqual({ slug: 'p3', title: 'P3' });
  });

  it('series order follows position not date', () => {
    const p1 = part('p1', 1, '2026-06-01T00:00:00.000Z'); // published after part 2
    const p2 = part('p2', 2, '2026-01-01T00:00:00.000Z');
    const nav = seriesNav(p1, [p1, p2])!;
    expect(nav.parts).toEqual([{ slug: 'p1', title: 'P1', position: 1 }, { slug: 'p2', title: 'P2', position: 2 }]);
    expect(nav.index).toBe(0);
    expect(nav.prev).toBeUndefined();
    expect(nav.next).toEqual({ slug: 'p2', title: 'P2' });
  });

  it('is null for a standalone article', () => {
    expect(seriesNav(art('solo'), [art('solo')])).toBeNull();
  });
});
