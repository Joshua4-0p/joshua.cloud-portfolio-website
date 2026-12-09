// Builds the admin site into out-admin/ (served on 4322 by `npm run preview:admin`) with FAKE hosts and client id:
// the real admin URL, API and client id never appear in the repo, and e2e can never reach them.
import { execSync } from 'node:child_process';
execSync('npm run build', {
  stdio: 'inherit',
  env: {
    ...process.env,
    SITE_TARGET: 'admin',
    NEXT_PUBLIC_SITE_TARGET: 'admin',
    NEXT_EXPORT_DIR: 'out-admin',
    NEXT_PUBLIC_BLOG_API: 'https://admin.example.execute-api.us-east-1.amazonaws.com',
    NEXT_PUBLIC_COGNITO_DOMAIN: 'auth.example.com',
    NEXT_PUBLIC_COGNITO_CLIENT_ID: 'e2e-admin-client',
    NEXT_PUBLIC_MEDIA_CDN: 'media.example.com',
  },
});
// The admin build leaves admin-only route types in .next/types; regenerate the portfolio's so `tsc --noEmit` works.
const portfolioEnv = { ...process.env };
delete portfolioEnv.SITE_TARGET;
execSync('npx next typegen', { stdio: 'inherit', env: portfolioEnv });
