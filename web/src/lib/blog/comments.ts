// Threaded comments (design §8.6): the tree the page shows, built from the API's pages. Dependency-free.
import { LIMITS } from './rules';
import type { CommentDTO } from './types';

export type CommentNode = CommentDTO & { replies: CommentNode[] };

const newestFirst = (a: CommentDTO, b: CommentDTO) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id);

/**
 * Roots newest first, replies oldest first. Items from several pages (and ones posted here) are merged by id, the later
 * copy winning. A reply whose parent is not loaded hangs under its root; with no root loaded it is left out.
 */
export function buildTree(items: CommentDTO[]): CommentNode[] {
  const nodes = new Map<string, CommentNode>();
  for (const c of items) nodes.set(c.id, { ...c, replies: [] });
  const roots: CommentNode[] = [];
  for (const n of nodes.values()) {
    if (n.depth === 1) { roots.push(n); continue; }
    (nodes.get(n.parentId ?? '') ?? nodes.get(n.rootId))?.replies.push(n);
  }
  const sortReplies = (n: CommentNode) => { n.replies.sort((a, b) => -newestFirst(a, b)); n.replies.forEach(sortReplies); };
  roots.forEach(sortReplies);
  return roots.sort(newestFirst);
}

/** Where a reply goes: under the comment, or, on a level-3 comment, beside it as "@Name …" so threads stay 3 deep. */
export function replyTarget(c: CommentDTO, authorName: string): { parentId: string; prefix: string } {
  return c.depth < LIMITS.commentDepth ? { parentId: c.id, prefix: '' } : { parentId: c.parentId!, prefix: `@${authorName} ` };
}

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'} ago`;
/** "2 h ago"; the exact date goes in the element's title. */
export function timeAgo(iso: string, now = Date.now()): string {
  const s = Math.max(0, (now - Date.parse(iso)) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 172_800) return 'yesterday';
  const d = Math.floor(s / 86_400);
  if (d < 30) return plural(d, 'day');
  if (d < 365) return plural(Math.floor(d / 30), 'month');
  return plural(Math.floor(d / 365), 'year');
}
