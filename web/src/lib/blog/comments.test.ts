import { describe, it, expect } from 'vitest';
import { buildTree, replyTarget, timeAgo } from './comments';
import type { CommentDTO } from './types';

const c = (id: string, createdAt: string, parent?: CommentDTO, over: Partial<CommentDTO> = {}): CommentDTO => ({
  id, articleId: 'a1', rootId: parent ? parent.rootId : id, depth: parent ? ((parent.depth + 1) as 2 | 3) : 1,
  ...(parent ? { parentId: parent.id } : {}), body: id, author: { sub: 's', name: 'Ada' }, createdAt, ...over,
});

describe('buildTree', () => {
  it('buildTree nests replies and merges pages', () => {
    const r1 = c('r1', '2026-12-01T01:00:00.000Z');
    const r2 = c('r2', '2026-12-01T02:00:00.000Z');
    const r3 = c('r3', '2026-12-01T03:00:00.000Z');
    const a = c('a', '2026-12-01T04:00:00.000Z', r2);
    const b = c('b', '2026-12-01T03:30:00.000Z', r2);
    const a1 = c('a1', '2026-12-01T05:00:00.000Z', a);
    // page 1 (as the API sends it: newest thread first, each thread descending), then page 2
    const page1 = [r3, a1, a, b, r2];
    const page2 = [r1];
    const tree = buildTree([...page1, ...page2]);
    expect(tree.map((n) => n.id)).toEqual(['r3', 'r2', 'r1']); // roots newest first
    const t2 = tree[1];
    expect(t2.replies.map((n) => n.id)).toEqual(['b', 'a']); // replies oldest first
    expect(t2.replies[1].replies.map((n) => n.id)).toEqual(['a1']);
    expect(tree[0].replies).toEqual([]);
    // a comment seen twice (posted here, then on a later page) appears once, the later copy winning
    const edited = { ...a, body: 'edited', updatedAt: '2026-12-02T00:00:00.000Z' };
    const again = buildTree([...page1, ...page2, edited]);
    expect(again[1].replies.map((n) => n.id)).toEqual(['b', 'a']);
    expect(again[1].replies[1].body).toBe('edited');
  });

  it('a reply whose parent is not loaded hangs under its root; with no root either it is dropped', () => {
    const r = c('r', '2026-12-01T01:00:00.000Z');
    const lost = c('x', '2026-12-01T02:00:00.000Z', c('gone', '2026-12-01T01:30:00.000Z', r));
    expect(buildTree([r, lost])[0].replies.map((n) => n.id)).toEqual(['x']);
    expect(buildTree([{ ...lost, rootId: 'nope' }])).toEqual([]);
  });
});

describe('replyTarget', () => {
  it('replyTarget flattens at depth 3', () => {
    const r = c('r', '2026-12-01T01:00:00.000Z');
    const two = c('two', '2026-12-01T02:00:00.000Z', r);
    const three = c('three', '2026-12-01T03:00:00.000Z', two);
    expect(replyTarget(r, 'Ada')).toEqual({ parentId: 'r', prefix: '' });
    expect(replyTarget(two, 'Ada')).toEqual({ parentId: 'two', prefix: '' });
    expect(replyTarget(three, 'Ada Lovelace')).toEqual({ parentId: 'two', prefix: '@Ada Lovelace ' });
  });
});

describe('timeAgo', () => {
  const now = Date.parse('2026-12-11T12:00:00Z');
  it('says how long ago, in words', () => {
    expect(timeAgo('2026-12-11T11:59:40Z', now)).toBe('just now');
    expect(timeAgo('2026-12-11T11:55:00Z', now)).toBe('5 min ago');
    expect(timeAgo('2026-12-11T10:00:00Z', now)).toBe('2 h ago');
    expect(timeAgo('2026-12-10T10:00:00Z', now)).toBe('yesterday');
    expect(timeAgo('2026-12-01T12:00:00Z', now)).toBe('10 days ago');
    expect(timeAgo('2026-10-01T12:00:00Z', now)).toBe('2 months ago');
    expect(timeAgo('2024-12-01T12:00:00Z', now)).toBe('2 years ago');
  });
});
