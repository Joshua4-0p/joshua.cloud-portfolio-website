// Single source for the admin route keys: the stack wires these onto blog-admin-api, admin.ts handles each one.
// Kept apart from admin.ts so the CDK app does not load the Lambda's SDK clients.
export const ADMIN_ROUTES = [
  'GET /admin/articles', 'POST /admin/articles',
  'GET /admin/articles/{id}', 'PUT /admin/articles/{id}', 'DELETE /admin/articles/{id}',
  'POST /admin/articles/{id}/publish', 'POST /admin/articles/{id}/unpublish',
  'GET /admin/build',
  'GET /admin/series', 'POST /admin/series', 'PUT /admin/series/{id}', 'DELETE /admin/series/{id}',
  'PUT /admin/series/{id}/order',
  'GET /admin/categories', 'POST /admin/categories', 'PUT /admin/categories/{slug}', 'DELETE /admin/categories/{slug}',
  'GET /admin/tags', 'DELETE /admin/tags/{slug}',
  'POST /admin/images/upload-url', 'POST /admin/images/import',
] as const;
export type AdminRoute = typeof ADMIN_ROUTES[number];
