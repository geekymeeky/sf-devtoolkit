// 1.7 Record panel (Alt+Shift+F) and the API-name overlay on a real Lightning record page.
import { test, expect, hasLiveEnv, sf, API } from './fixtures.js';

test.skip(!hasLiveEnv(), 'SF_LIVE_INSTANCE_URL / SF_LIVE_ACCESS_TOKEN not set');

let accountId;

test.beforeAll(async ({ env }) => {
  if (!env.instanceUrl) return;
  accountId = (
    await sf(env, `/services/data/${API}/sobjects/Account`, {
      method: 'POST',
      body: { Name: `DevToolkit Record Page ${Date.now()}`, Industry: 'Technology' },
    })
  ).id;
});

test.afterAll(async ({ env }) => {
  if (accountId) await sf(env, `/services/data/${API}/sobjects/Account/${accountId}`, { method: 'DELETE' });
});

test('record panel loads every field', async ({ env, connected }) => {
  const page = connected.sfPage;
  await page.goto(`${lightningHost(env)}/lightning/r/Account/${accountId}/view`);
  await expect(page.locator('#sf-devtoolkit-host')).toHaveCount(1, { timeout: 30000 });
  await page.waitForTimeout(2000); // let Lightning settle
  await page.keyboard.press('Alt+Shift+KeyF');
  const host = page.locator('#sf-devtoolkit-host');
  await expect(host).toHaveAttribute('data-panel', /^\d+$/, { timeout: 30000 });
  const count = Number(await host.getAttribute('data-panel'));
  const describe = await sf(env, `/services/data/${API}/sobjects/Account/describe`);
  expect(count).toBe(describe.fields.length);
});

test('API-name overlay labels match field API names', async ({ env, connected, worker }) => {
  await worker.evaluate(() => chrome.storage.local.set({ showApiNames: true }));
  const page = connected.sfPage;
  await page.goto(`${lightningHost(env)}/lightning/r/Account/${accountId}/view`);
  const tags = page.locator('.sfdt-api');
  await expect(tags.first()).toBeVisible({ timeout: 30000 });
  const names = await tags.allTextContents();
  const describe = await sf(env, `/services/data/${API}/sobjects/Account/describe`);
  const valid = new Set(describe.fields.map(f => f.name));
  const unknown = names.filter(n => !valid.has(n));
  expect(names.length).toBeGreaterThan(0);
  expect(unknown).toEqual([]);
  await worker.evaluate(() => chrome.storage.local.set({ showApiNames: false }));
});

/** my-domain.my.salesforce.com → my-domain.lightning.force.com */
function lightningHost(env) {
  const u = new URL(env.instanceUrl);
  return `https://${u.host.replace(/\.my\.salesforce\.com$/, '.lightning.force.com')}`;
}
