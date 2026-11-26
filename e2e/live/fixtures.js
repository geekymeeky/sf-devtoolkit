// Playwright fixtures for live-org tests: Chromium with the real dist/ loaded as an
// unpacked extension, logged into the org through frontdoor so DevToolkit's session
// capture picks it up exactly as it would for a user.
import { test as base, chromium, expect } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { liveEnv, hasLiveEnv, sf, soql, API } from './env.js';

const dist = fileURLToPath(new URL('../../dist', import.meta.url));

export const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';

export const test = base.extend({
  env: [
    async ({}, use) => {
      await use(liveEnv());
    },
    { scope: 'worker' },
  ],

  extContext: [
    async ({ env }, use) => {
      const dir = mkdtempSync(join(tmpdir(), 'sfdt-live-'));
      const extContext = await chromium.launchPersistentContext(dir, {
        headless: !env.headed,
        channel: 'chromium', // new headless mode, which supports extensions
        viewport: { width: 1440, height: 900 },
        args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
      });
      await use(extContext);
      await extContext.close();
      rmSync(dir, { recursive: true, force: true });
    },
    { scope: 'worker' },
  ],

  extensionId: [
    async ({ extContext }, use) => {
      let [sw] = extContext.serviceWorkers();
      if (!sw) sw = await extContext.waitForEvent('serviceworker');
      await use(new URL(sw.url()).host);
    },
    { scope: 'worker' },
  ],

  /** The extension's service worker, for reading/writing chrome.storage directly. */
  worker: [
    async ({ extContext, extensionId }, use) => {
      const sw = extContext.serviceWorkers().find(w => w.url().includes(extensionId));
      await use(sw);
    },
    { scope: 'worker' },
  ],

  /** Logs the browser into the org and lets DevToolkit capture the session. Returns the org id. */
  connected: [
    async ({ extContext, env, extensionId, worker }, use) => {
      const sfPage = await extContext.newPage();
      await sfPage.goto(`${env.instanceUrl}/secur/frontdoor.jsp?sid=${encodeURIComponent(env.accessToken)}`);
      await sfPage.waitForURL(/lightning|setup|home/, { timeout: 60000 });
      const app = await extContext.newPage();
      await app.goto(`chrome-extension://${extensionId}/src/app/app.html#/orgs`);
      await expect(app.locator('.org-switcher-label')).not.toHaveText(/No org connected|Select an org/, {
        timeout: 30000,
      });
      const orgId = await worker.evaluate(async host => {
        const { orgs } = await chrome.storage.local.get('orgs');
        return Object.values(orgs || {}).find(o => (o.instanceUrl || '').includes(host))?.id;
      }, new URL(env.instanceUrl).host.split('.')[0]);
      await app.close();
      await use({ orgId, sfPage });
    },
    { scope: 'worker' },
  ],

  /** Opens a DevToolkit page on the connected org. */
  app: async ({ extContext, extensionId, connected }, use) => {
    const page = await extContext.newPage();
    const open = async (route = 'query') => {
      await page.goto(`chrome-extension://${extensionId}/src/app/app.html#/${route}`);
      await expect(page.locator('.sidebar')).toBeVisible();
      return page;
    };
    await use({ page, open, orgId: connected.orgId });
    await page.close();
  },
});

/** Set fields on the saved org (e.g. env: 'production', readOnly: true) via chrome.storage. */
export async function patchOrg(worker, orgId, patch) {
  await worker.evaluate(
    async ({ orgId, patch }) => {
      const { orgs } = await chrome.storage.local.get('orgs');
      orgs[orgId] = { ...orgs[orgId], ...patch };
      await chrome.storage.local.set({ orgs });
    },
    { orgId, patch }
  );
}

export { hasLiveEnv };

export { expect, sf, soql, API };
