import { defineConfig, devices } from '@playwright/test';

// Smoke tests run the built extension pages against a fake chrome.* + Salesforce API
// (e2e/shim.js), served by e2e/server.mjs. Run `npm run build` first.
export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.spec.js',
  testIgnore: ['live/**'],
  timeout: 30000,
  fullyParallel: true,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: 'http://localhost:4178',
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } }],
  webServer: {
    command: 'node e2e/server.mjs',
    url: 'http://localhost:4178/app.html',
    reuseExistingServer: !process.env.CI,
  },
});
