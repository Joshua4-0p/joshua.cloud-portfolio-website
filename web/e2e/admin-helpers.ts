import { expect, type Page } from '@playwright/test';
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
