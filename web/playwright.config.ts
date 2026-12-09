import { defineConfig, devices } from '@playwright/test';

const external = process.env.BASE_URL;
// Submission captures hit the live API: run only with CAPTURE=1 (see e2e/capture.spec.ts).
const capture = /capture\.spec\.ts/;
// The admin is a separate site (out-admin/, `npm run build:e2e:admin`): its specs run only in the `admin` project.
const admin = /blog-(admin|editor|autosave|upload|subscribers)\.spec\.ts/;
const portfolioIgnore = process.env.CAPTURE ? [admin] : [admin, capture];

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  retries: external ? 1 : 0,
  workers: 2, // the default (half the cores) starves the WebGL hero and the timing specs into false failures
  reporter: [['list']],
  use: { baseURL: external ?? 'http://localhost:4321', trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', testIgnore: portfolioIgnore, use: { ...devices['Desktop Chrome'] } },
    // The whole suite again with prefers-reduced-motion: `npm run e2e:reduced` (after a build:e2e).
    { name: 'reduced-motion', testIgnore: portfolioIgnore, use: { ...devices['Desktop Chrome'], reducedMotion: 'reduce' } },
    { name: 'admin', testMatch: admin, use: { ...devices['Desktop Chrome'], baseURL: 'http://localhost:4322' } },
  ],
  webServer: external ? undefined : [
    { command: 'npm run preview', url: 'http://localhost:4321', reuseExistingServer: true, timeout: 60_000 },
    { command: 'npm run preview:admin', url: 'http://localhost:4322', reuseExistingServer: true, timeout: 60_000 },
  ],
});
