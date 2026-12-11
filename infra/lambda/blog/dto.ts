// Response shapes shared by blog-public and blog-user (esbuild bundles this into both).
import type { CommentDTO, PublicProfile } from '../../../web/src/lib/blog/types';

type Item = Record<string, any>;

export const isLive = (i: Item | undefined): i is Item => i?.status === 'published' && !!i.published && !!i.slug;

/** The profile card (R7-7): no city, no provider, email only when the owner made it public. */
export function toPublicProfile(p: Item): PublicProfile {
  const out: PublicProfile = { sub: p.sub, name: p.name };
  for (const f of ['picture', 'headline', 'profession', 'role', 'country'] as const) if (p[f]) out[f] = p[f];
  if (p.emailPublic === true && p.email) out.email = p.email;
  return out;
}

/** A stored comment for the page. A deleted one ("[deleted]") keeps its place in the thread but shows no body or author. */
export function toComment(c: Item, author: PublicProfile | null): CommentDTO {
  return {
    id: c.id, articleId: c.articleId, ...(c.parentId ? { parentId: c.parentId } : {}), rootId: c.rootId, depth: c.depth,
    body: c.deleted ? '' : c.body, author: c.deleted ? null : author, createdAt: c.createdAt,
    ...(c.updatedAt && !c.deleted ? { updatedAt: c.updatedAt } : {}), ...(c.deleted ? { deleted: true } : {}),
  };
}
