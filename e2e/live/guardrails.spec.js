// 1.3 Inline edit on an org marked production → typed confirmation → change log → Undo.
// 1.4 Read-only org blocks edit, import and anonymous Apex: no write reaches the org.
import { test, expect, hasLiveEnv, patchOrg, sf, API } from './fixtures.js';

test.describe.configure({ mode: 'serial' });
test.skip(!hasLiveEnv(), 'SF_LIVE_INSTANCE_URL / SF_LIVE_ACCESS_TOKEN not set');

const original = `DevToolkit Live ${Date.now()}`;
let accountId;

test.beforeAll(async ({ env }) => {
  if (!env.instanceUrl) return;
  const res = await sf(env, `/services/data/${API}/sobjects/Account`, {
    method: 'POST',
    body: { Name: original },
  });
  accountId = res.id;
});

test.afterAll(async ({ env, worker, connected }) => {
  if (!env.instanceUrl) return;
  await patchOrg(worker, connected.orgId, { env: 'sandbox', readOnly: false });
  if (accountId) await sf(env, `/services/data/${API}/sobjects/Account/${accountId}`, { method: 'DELETE' });
});

async function orgLabel(worker, orgId) {
  return worker.evaluate(async id => (await chrome.storage.local.get('orgs')).orgs[id].label, orgId);
}

async function editNameInGrid(page, value) {
  await page.getByRole('textbox', { name: 'SOQL editor' }).fill(`SELECT Id, Name FROM Account WHERE Id = '${accountId}'`);
  await page.getByRole('button', { name: /^Run/ }).click();
  const cell = page.locator('table.results-table tbody tr[data-index="0"] td').nth(2);
  await expect(cell).toContainText('DevToolkit Live');
  await cell.dblclick();
  const input = page.locator('table.results-table tbody input[type="text"]');
  await input.fill(value);
  await input.press('Enter');
  await page.getByRole('button', { name: /Commit Changes/ }).click();
}

async function confirmIfAsked(page, label) {
  const dialog = page.getByRole('alertdialog');
  if (await dialog.isVisible().catch(() => false)) {
    await dialog.getByRole('textbox').fill(label);
    await dialog.getByRole('button', { name: 'Confirm' }).click();
  }
}

test('production edit needs the org name, is logged, and can be undone', async ({ app, worker, env }) => {
  await patchOrg(worker, app.orgId, { env: 'production', readOnly: false });
  const label = await orgLabel(worker, app.orgId);
  const page = await app.open('query');
  await expect(page.locator('.shell.env-production')).toHaveCount(1);

  await editNameInGrid(page, `${original} (edited)`);
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText(/production/i);
  await expect(dialog.getByRole('button', { name: 'Confirm' })).toBeDisabled();
  await dialog.getByRole('textbox').fill(label);
  await dialog.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.locator('.toast')).toContainText(/Saved 1 change/);

  const after = await sf(env, `/services/data/${API}/sobjects/Account/${accountId}?fields=Name`);
  expect(after.Name).toBe(`${original} (edited)`);

  await app.open('changes');
  await expect(page.locator('.changes-table')).toContainText('Updated 1 Account record');
  await page.getByRole('button', { name: 'Undo' }).first().click();
  await confirmIfAsked(page, label);
  await expect
    .poll(async () => (await sf(env, `/services/data/${API}/sobjects/Account/${accountId}?fields=Name`)).Name)
    .toBe(original);
});

test('read-only org: edit, import and anonymous Apex send no writes', async ({ app, worker, extContext, env }) => {
  await patchOrg(worker, app.orgId, { env: 'sandbox', readOnly: true });
  const host = new URL(env.instanceUrl).host;
  const writes = [];
  const onRequest = req => {
    const u = new URL(req.url());
    if (u.host !== host) return;
    const m = req.method();
    const nonMutating = /\/jobs\/query|\/services\/oauth2\/|\/composite\/graphql/.test(u.pathname);
    if ((m !== 'GET' && m !== 'HEAD' && !nonMutating) || /executeAnonymous/i.test(u.pathname)) {
      writes.push(`${m} ${u.pathname}`);
    }
  };
  extContext.on('request', onRequest);

  const page = await app.open('query');
  await expect(page.locator('.readonly-badge')).toBeVisible();

  // Inline edit
  await editNameInGrid(page, 'should not save');
  await expect(page.locator('.toast').last()).toContainText(/read-only/i);

  // Import (paste one row, insert into Account)
  await app.open('import');
  await page.getByRole('button', { name: 'Paste Data' }).click();
  await page.locator('textarea').first().fill('Name\nDevToolkit read-only probe');
  await page.getByRole('button', { name: /Parse & continue/ }).click();
  await page.locator('select').first().selectOption('Account');
  await page.getByRole('button', { name: /Next: Map Fields/ }).click();
  for (let i = 0; i < 4; i++) {
    const exec = page.getByRole('button', { name: /Confirm & Execute Import/ });
    if (await exec.isVisible().catch(() => false)) {
      await exec.click();
      break;
    }
    await page.getByRole('button', { name: /^Next|Review/ }).first().click();
  }
  await expect(page.locator('.toast').last()).toContainText(/read-only/i);

  // Anonymous Apex from the REST explorer
  await app.open('rest');
  await page.getByPlaceholder('/services/data/vXX.X/limits').fill(`/services/data/${API}/tooling/executeAnonymous`);
  await page.getByRole('textbox', { name: 'Apex code' }).fill("System.debug('nope');");
  await page.getByRole('button', { name: /^Send/ }).click();
  await expect(page.locator('body')).toContainText(/read-only/i);

  extContext.off('request', onRequest);
  expect(writes).toEqual([]);
  const { records } = await sf(
    env,
    `/services/data/${API}/query?q=${encodeURIComponent("SELECT Id FROM Account WHERE Name = 'DevToolkit read-only probe'")}`
  );
  expect(records).toHaveLength(0);
});
