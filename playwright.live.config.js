import { defineConfig } from '@playwright/test';

// Live-org tests: the real dist/ loaded as an extension against a real Developer Edition
// org. Never runs in CI. Credentials come from local environment variables only; see
// docs/LIVE_TESTING.md. Run `npm run build` first (npm run e2e:live does).
export default defineConfig({
  testDir: 'e2e/live',
  testMatch: '*.spec.js',
  timeout: 120000,
  expect: { timeout: 20000 },
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: 'list',
  globalSetup: './e2e/live/globalSetup.js',
  use: {
    trace: 'retain-on-failure',
    viewport: { width: 1440, height: 900 },
  },
});
