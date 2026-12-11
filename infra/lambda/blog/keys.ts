import { createHash, randomBytes } from 'node:crypto';

const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** ULID: 10 chars of ms timestamp + 16 random chars, Crockford base32 -> 26 chars, time-sortable. */
export function newId(now: number = Date.now()): string {
  let t = now, ts = '';
  for (let i = 0; i < 10; i++) { ts = B32[t % 32] + ts; t = Math.floor(t / 32); }
  const r = randomBytes(16);
  return ts + Array.from(r, (b) => B32[b % 32]).join('');
}

export const art = (id: string) => ({ pk: `ART#${id}`, sk: 'META' });
export const slugKey = (slug: string) => ({ pk: `SLUG#${slug}`, sk: 'SLUG' });
export const seriesKey = (id: string) => ({ pk: `SERIES#${id}`, sk: 'META' });
export const userKey = (sub: string) => ({ pk: `USER#${sub}`, sk: 'PROFILE' });
export const subKey = (id: string) => ({ pk: `SUB#${id}`, sk: 'META' });

export const hashVisitor = (id: string, salt: string): string =>
  createHash('sha256').update(`${salt}:${id}`).digest('hex');
export const statsKey = (id: string) => ({ pk: `ART#${id}`, sk: 'STATS' });
export const catKey = (slug: string) => ({ pk: 'TAXO', sk: `CAT#${slug}` });
export const tagKey = (slug: string) => ({ pk: 'TAXO', sk: `TAG#${slug}` });
/** Article and comment ids in paths: ULIDs (fixtures use other strings). */
export const ID_RE = /^[A-Za-z0-9-]{1,40}$/;
/** Points from a comment id to its sort key (`CMT#…`, which embeds the thread path), so it is found in one read. */
export const cmtPtr = (articleId: string, commentId: string) => ({ pk: `ART#${articleId}`, sk: `CID#${commentId}` });
