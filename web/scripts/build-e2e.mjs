// Builds out/ against fake API hosts and the blog fixture so the e2e suite is deterministic and can never reach a real
// API (whatever a developer's .env.local says). `npm run build` runs prebuild (fetch-blog.mjs) first.
import { execSync } from 'node:child_process';
execSync('npm run build', {
  stdio: 'inherit',
  env: {
    ...process.env,
    NEXT_PUBLIC_DRUM_API: 'https://example.execute-api.us-east-1.amazonaws.com',
    NEXT_PUBLIC_BLOG_API: 'https://blog.example.execute-api.us-east-1.amazonaws.com',
    NEXT_PUBLIC_COGNITO_DOMAIN: 'auth.example.com',
    NEXT_PUBLIC_COGNITO_CLIENT_ID: 'e2e-site-client',
    BLOG_FIXTURE: '1',
  },
});
