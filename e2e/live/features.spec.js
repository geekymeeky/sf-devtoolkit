// Live checks for the 2.0 features: Apex tests, security analyzer, schema diagram,
// flow tools, event monitor and the in-page command palette.
import { test, expect, hasLiveEnv, patchOrg, sf, API } from './fixtures.js';

test.skip(!hasLiveEnv(), 'SF_LIVE_INSTANCE_URL / SF_LIVE_ACCESS_TOKEN not set');
test.describe.configure({ mode: 'serial' });

const stamp = Date.now() % 100000;
const testClass = `DevToolkitLiveTest${stamp}`;
let classId;

test.beforeAll(async ({ env }) => {
  if (!env.instanceUrl) return;
  const res = await sf(env, `/services/data/${API}/tooling/sobjects/ApexClass`, {
    method: 'POST',
    body: {
      Name: testClass,
      Body: `@isTest private class ${testClass} {
  @isTest static void passes() { System.assertEquals(2, 1 + 1); }
  @isTest static void fails() { System.assertEquals(3, 1 + 1, 'expected failure'); }
}`,
    },
  });
  classId = res.id;
});

test.afterAll(async ({ env }) => {
  if (classId)
    await sf(env, `/services/data/${API}/tooling/sobjects/ApexClass/${classId}`, { method: 'DELETE' }).catch(() => {});
});

test('Apex tests: one pass, one fail, and coverage loads', async ({ app, worker }) => {
  test.setTimeout(300000);
  await patchOrg(worker, app.orgId, { env: 'sandbox', readOnly: false });
  const page = await app.open('tests');
  await page.getByLabel('Filter test classes').fill(testClass);
  await page.locator('.tests-item', { hasText: testClass }).locator('input').check();
  await page.getByRole('button', { name: /Run 1 selected/ }).click();
  await expect(page.locator('.tests-progress')).toContainText('Done', { timeout: 240000 });
  await expect(page.locator('.tests-counts')).toContainText('1 passed');
  await expect(page.locator('.tests-counts')).toContainText('1 failed');
  await expect(page.locator('.tests-table tbody tr').first()).toContainText('fails');
  await page.getByRole('tab', { name: 'Coverage' }).click();
  await expect(page.locator('.tests-orgcov, .tests-empty').first()).toBeVisible({ timeout: 60000 });
});

test('Security analyzer: the connected user can read Account', async ({ app, env }) => {
  const me = await sf(env, '/services/oauth2/userinfo');
  const page = await app.open('security');
  const input = page.getByRole('combobox', { name: 'User' });
  await input.click();
  await input.fill(me.name.split(' ')[0]);
  await page.getByRole('option', { name: new RegExp(me.name) }).first().click();
  await page.getByRole('button', { name: /Explain access/ }).click();
  const obj = page.getByRole('region', { name: 'Object access' });
  await expect(obj.locator('.sec-grant').first()).toHaveClass(/yes/, { timeout: 60000 });
});

test('Schema: Account shows Contact as a child', async ({ app }) => {
  const page = await app.open('schema/Account');
  await expect(page.getByRole('button', { name: 'Center on Contact' })).toBeVisible({ timeout: 60000 });
});

test('Flows: the list loads without errors', async ({ app }) => {
  const page = await app.open('flows');
  await expect(page.locator('.tests-all')).toContainText(/\d+ flows/, { timeout: 60000 });
  await expect(page.locator('.toast-error')).toHaveCount(0);
});

test('Events: subscribing to /data/ChangeEvents connects', async ({ app }) => {
  const page = await app.open('events');
  await page.getByLabel('Channel').selectOption('/data/ChangeEvents');
  await page.getByRole('button', { name: /Subscribe/ }).click();
  await expect(page.getByRole('status')).toContainText('Listening', { timeout: 60000 });
  await page.getByRole('button', { name: 'Stop' }).click();
});

test('In-page palette finds Setup pages and objects on a real record page', async ({ connected, env }) => {
  const page = connected.sfPage;
  const host = new URL(env.instanceUrl).host.replace(/\.my\.salesforce\.com$/, '.lightning.force.com');
  await page.goto(`https://${host}/lightning/o/Account/home`);
  await expect(page.locator('#sf-devtoolkit-host')).toHaveCount(1, { timeout: 30000 });
  await page.waitForTimeout(2000);
  await page.keyboard.press('Alt+Shift+KeyK');
  await expect(page.locator('#sf-devtoolkit-host')).toHaveAttribute('data-palette', /^[1-9]\d*$/, { timeout: 30000 });
  await page.keyboard.type('sharing settings');
  const nav = page.waitForURL(/\/lightning\/setup\/SecuritySharing\/home/, { timeout: 60000 });
  await page.keyboard.press('Enter');
  await nav;
});
