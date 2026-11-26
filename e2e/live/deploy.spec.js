// 1.6 Validate-only deploy of one Apex class from the dev org into a second org.
// Needs SF_LIVE_TARGET_URL / SF_LIVE_TARGET_TOKEN. The target org is connected by
// logging into it through frontdoor in the same browser, so it's captured too.
import { test, expect, hasLiveEnv, sf, API } from './fixtures.js';

test.skip(!hasLiveEnv(), 'SF_LIVE_INSTANCE_URL / SF_LIVE_ACCESS_TOKEN not set');

const stamp = Date.now() % 100000;
const helper = `DevToolkitLiveHelper${stamp}`;
const main = `DevToolkitLiveMain${stamp}`;
const created = [];

test.beforeAll(async ({ env }) => {
  if (!env.instanceUrl || !env.target) return;
  for (const [name, body] of [
    [helper, `public class ${helper} { public static Integer one() { return 1; } }`],
    [main, `public class ${main} { public static Integer two() { return ${helper}.one() + 1; } }`],
  ]) {
    const res = await sf(env, `/services/data/${API}/tooling/sobjects/ApexClass`, {
      method: 'POST',
      body: { Name: name, Body: body },
    });
    created.push(res.id);
  }
});

test.afterAll(async ({ env }) => {
  for (const id of created.reverse()) {
    await sf(env, `/services/data/${API}/tooling/sobjects/ApexClass/${id}`, { method: 'DELETE' }).catch(() => {});
  }
});

async function connectTarget(extContext, env, extensionId) {
  const p = await extContext.newPage();
  await p.goto(`${env.target.instanceUrl}/secur/frontdoor.jsp?sid=${encodeURIComponent(env.target.accessToken)}`);
  await p.waitForURL(/lightning|setup|home/, { timeout: 60000 });
  const app = await extContext.newPage();
  await app.goto(`chrome-extension://${extensionId}/src/app/app.html#/orgs`);
  await app.waitForTimeout(3000);
  await app.close();
}

const rowCheckbox = (page, name) =>
  page
    .locator(`xpath=//*[normalize-space(text())="${name}"]/ancestor::*[.//input[@type="checkbox"]][1]//input[@type="checkbox"]`)
    .first();

async function validate(page, env, names) {
  await page.getByText('Apex Classes', { exact: true }).click();
  for (const n of names) await rowCheckbox(page, n).check();
  await page.getByRole('button', { name: /Deploy to another org/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Deploy metadata' });
  const targetHost = new URL(env.target.instanceUrl).host.split('.')[0].toLowerCase();
  const select = dialog.locator('select').first();
  const options = await select.locator('option').allTextContents();
  const target = options.find(o => o.toLowerCase().includes(targetHost));
  if (target) await select.selectOption({ label: target });
  await dialog.getByRole('button', { name: 'Validate', exact: true }).click();
  await expect(dialog.locator('.deploy-result')).toBeVisible({ timeout: 180000 });
  return dialog;
}

test('validate-only deploy passes with its dependency, and lists the failure without it', async ({
  app,
  env,
  extContext,
  extensionId,
}) => {
  test.skip(!env.target, 'Set SF_LIVE_TARGET_URL and SF_LIVE_TARGET_TOKEN to run');
  test.setTimeout(400000);
  await connectTarget(extContext, env, extensionId);

  let page = await app.open('metadata');
  let dialog = await validate(page, env, [helper, main]);
  await expect(dialog.locator('.deploy-result.ok')).toContainText('Validation passed');

  // Without the helper class the target can't compile the main class.
  page = await app.open('metadata');
  await page.reload();
  dialog = await validate(page, env, [main]);
  await expect(dialog.locator('.deploy-result.bad')).toBeVisible();
  await expect(dialog.locator('.deploy-failures')).toContainText(main);
});
