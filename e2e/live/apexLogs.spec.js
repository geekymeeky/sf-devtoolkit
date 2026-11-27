// 1.5 Run anonymous Apex → a debug log is created → the analyzer's numbers match the raw log.
import { test, expect, hasLiveEnv, patchOrg, API } from './fixtures.js';

test.skip(!hasLiveEnv(), 'SF_LIVE_INSTANCE_URL / SF_LIVE_ACCESS_TOKEN not set');

const APEX = `List<Account> a = [SELECT Id FROM Account LIMIT 5];
for (Integer i = 0; i < 3; i++) { List<Contact> c = [SELECT Id FROM Contact LIMIT 1]; }
System.debug('devtoolkit-live ' + a.size());`;

test('anonymous Apex log is analyzed with matching SOQL count', async ({ app, worker }) => {
  await patchOrg(worker, app.orgId, { env: 'sandbox', readOnly: false });
  const page = await app.open('logs');
  // Make sure a trace flag is on so the run produces a log.
  const start = page.getByRole('button', { name: /Start 30 min|Extend 30 min/ });
  await start.click();
  await expect(start).toHaveText(/Extend 30 min/);

  await app.open('rest');
  await page.getByPlaceholder('/services/data/vXX.X/limits').fill(`/services/data/${API}/tooling/executeAnonymous`);
  await page.getByRole('textbox', { name: 'Apex code' }).fill(APEX);
  await page.getByRole('button', { name: /^Send/ }).click();
  await expect(page.locator('body')).toContainText(/"success"\s*:\s*true|compiled|success/i);

  await app.open('logs');
  await page.getByRole('button', { name: /Refresh/ }).first().click().catch(() => {});
  const item = page.locator('.logs-item').first();
  await expect(item).toBeVisible();
  await item.click();
  await expect(page.locator('.log-analysis')).toBeVisible();
  const limitsText = await page.locator('.la-limits').innerText();

  await page.getByRole('button', { name: 'Raw log' }).click();
  const raw = await page.locator('.logs-raw').innerText();
  const soqlInLog = (raw.match(/\|SOQL_EXECUTE_BEGIN\|/g) || []).length;
  expect(soqlInLog).toBe(4);
  // The limits block in the log ("Number of SOQL queries: 4 out of 100") and the analyzer agree.
  const fromLog = /Number of SOQL queries: (\d+)/.exec(raw)?.[1];
  expect(fromLog).toBe('4');
  expect(limitsText).toMatch(/SOQL queries[\s\S]*\b4\b/);
});
