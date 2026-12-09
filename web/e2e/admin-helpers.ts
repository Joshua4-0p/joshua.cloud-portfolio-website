import { expect, type BrowserContext, type Page, type Route } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Admin site (out-admin/, fake hosts from scripts/build-e2e-admin.mjs). A fake session is seeded in the exact
// localStorage entry oidc-client-ts reads; the admin API is mocked with page.route (fixtures abort everything else).
export const API = /admin\.example\.execute-api\.us-east-1\.amazonaws\.com/;
const KEY = 'oidc.user:https://cognito-idp.us-east-1.amazonaws.com/us-east-1_PDZIZtYgE:e2e-admin-client';

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
export const jwt = (claims: object) => `${b64({ alg: 'none' })}.${b64(claims)}.sig`;
export async function signInAs(page: Page, groups: string[]) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const user = {
    id_token: jwt({ sub: 'u1' }), access_token: jwt({ sub: 'u1', 'cognito:groups': groups, exp }), refresh_token: 'r',
    token_type: 'Bearer', scope: 'openid email profile', expires_at: exp,
    profile: { sub: 'u1', email: 'owner@example.com', name: 'Owner' },
  };
  await page.addInitScript(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify(user)]);
}

export const axeClean = async (page: Page) => {
  const r = await new AxeBuilder({ page }).analyze();
  expect(r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);
};

// A small in-memory admin API (shapes from infra/lambda/blog/admin.ts) plus the S3 presigned POST and the media CDN.
export const S3 = /media-bucket\.s3\.us-east-1\.amazonaws\.com/;
const MEDIA = /media\.example\.com/;
export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

export type Fields = { title: string; description: string; body: string; categories: string[]; tags: string[]; seriesId?: string; coverImage?: string };
export type Art = { id: string; slug: string; status: string; version: number; draft: Fields & { savedAt: string }; published?: Fields; publishedAt?: string; originallyPublishedAt?: string; updatedAt: string; hasUnpublishedChanges: boolean };

export const art = (id: string, f: Partial<Fields> = {}, extra: Partial<Art> = {}): Art => ({
  id, slug: '', status: 'draft', version: 1, updatedAt: '2026-12-01T10:00:00Z', hasUnpublishedChanges: false,
  draft: { title: '', description: '', body: '', categories: [], tags: [], savedAt: '2026-12-01T10:00:00Z', ...f }, ...extra,
});
export const READY = { title: 'My Title', description: 'A short summary.', body: 'Some **text**.', categories: ['aws'] };

/** Routes on a page, or on a whole context so several tabs share one database. */
export async function backend(page: Page | BrowserContext, articles: Art[], s3: (r: Route) => Promise<void> = (r) => r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } })) {
  const db = {
    articles: new Map(articles.map((a) => [a.id, a])),
    series: [{ id: 's1', slug: 'serverless', name: 'Serverless' }] as { id: string; slug: string; name: string }[],
    categories: [{ slug: 'aws', name: 'AWS', order: 1 }, { slug: 'devops', name: 'DevOps', order: 2 }],
    tags: [{ slug: 'aws', name: 'aws', count: 3 }, { slug: 'cdk', name: 'cdk', count: 1 }],
    calls: [] as string[],
    bodies: [] as { call: string; body: Record<string, unknown> }[],
  };
  let created = 0, imports = 0;
  await page.route(API, async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname, m = req.method();
    const call = `${m} ${p}`;
    const body = req.postData() ? JSON.parse(req.postData()!) : {};
    if (p !== '/admin/build') { db.calls.push(call); db.bodies.push({ call, body }); }
    const ok = (json: unknown, status = 200, headers: Record<string, string> = {}) => route.fulfill({ status, json, headers });
    const id = p.split('/')[3];
    const a = db.articles.get(id);
    if (call === 'GET /admin/articles') return ok({ items: [...db.articles.values()] });
    if (call === 'POST /admin/articles') {
      const nid = `n${++created}`; // n1 for the first new article, as the editor specs expect
      const n = art(nid, body.fields, body.originallyPublishedAt ? { originallyPublishedAt: body.originallyPublishedAt } : {});
      db.articles.set(nid, n);
      return ok(n, 201);
    }
    if (call === 'GET /admin/series') return ok({ items: db.series });
    if (call === 'POST /admin/series') { const s = { id: `s${db.series.length + 1}`, slug: 'x', name: body.name }; db.series.push(s); return ok(s, 201); }
    if (call === 'GET /admin/categories') return ok({ items: db.categories });
    if (call === 'GET /admin/tags') return ok({ items: db.tags });
    if (call === 'GET /admin/build') return ok({ status: 'NONE' });
    if (call === 'POST /admin/images/upload-url')
    {
      const key = `articles/a1/${body.contentType === 'image/gif' ? `g${body.bytes}.gif` : 'img1.webp'}`; // GIFs keep their size
      return ok({ url: 'https://media-bucket.s3.us-east-1.amazonaws.com/', fields: { key }, publicUrl: `https://media.example.com/${key}`, key });
    }
    if (call === 'POST /admin/images/import') { // a URL containing "broken" fails, like an unreachable host
      if (String(body.url).includes('broken')) return ok({ error: 'invalid' }, 400);
      const key = `articles/${body.articleId}/imp${++imports}.webp`;
      return ok({ publicUrl: `https://media.example.com/${key}`, key });
    }
    if (m === 'DELETE' && p.startsWith('/admin/categories/')) return ok({ error: 'conflict', inUse: 2 }, 409);
    if (m === 'PUT' && /\/admin\/series\/\w+\/order/.test(p)) return ok({ articleIds: body.articleIds });
    if (!a) return ok({ error: 'not_found' }, 404);
    if (m === 'GET') return ok(a, 200, { etag: `"${a.version}"` });
    if (m === 'PUT') {
      if (req.headers()['if-match'] !== String(a.version)) return ok({ error: 'conflict', current: a }, 409);
      a.version++; a.draft = { ...body.fields, savedAt: '2026-12-09T10:00:00Z' };
      return ok({ version: a.version, savedAt: a.draft.savedAt });
    }
    if (p.endsWith('/publish')) {
      a.status = 'published'; a.slug ||= 'my-title'; a.publishedAt ??= '2026-12-09T10:00:00Z'; a.published = a.draft;
      return ok({ status: 'published', slug: a.slug, jobId: 'j1' });
    }
    if (p.endsWith('/unpublish')) { a.status = 'unlisted'; return ok({ status: 'unlisted', jobId: 'j2' }); }
    if (m === 'DELETE') { db.articles.delete(id); return route.fulfill({ status: 204 }); }
    return ok({ error: 'not_found' }, 404);
  });
  await page.route(S3, s3);
  await page.route(MEDIA, (r) => r.fulfill({ body: PNG, contentType: 'image/png' }));
  return db;
}
