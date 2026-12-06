// 2.1 features: code search, limits, backup and restore, flow scan, PushTopics, access
// matrix, the field wizard, and the query workbench (binds, builder, XLSX, plan, compare).
import { test, expect } from '@playwright/test';
import fs from 'node:fs';

async function setSoql(page, soql) {
  await page.locator('textarea').first().fill(soql);
}

test('code search indexes the org and finds matches with line numbers', async ({ page }) => {
  await page.goto('/app.html#/code');
  await expect(page.locator('.sec-head')).toContainText('Not indexed yet');
  await page.getByRole('button', { name: /Build index/ }).click();
  await expect(page.locator('.toast').last()).toContainText('files indexed');
  await page.getByLabel('Search code').fill('isTest');
  await expect(page.locator('.code-count')).toContainText('in 3 files');
  await page.getByRole('button', { name: 'ab' }).click(); // whole word: "@isTest" still matches
  await page.getByLabel('Search code').fill('Integer one');
  await expect(page.locator('.code-file')).toHaveCount(1);
  await page.locator('.code-line').first().click();
  await expect(
    page.getByRole('region', { name: /Source of classes\/AccountService.cls/ })
  ).toBeVisible();
  await expect(page.locator('.code-pre .hit')).toContainText('Integer one');
});

test('limits show usage, record counts and expiring certificates', async ({ page }) => {
  await page.goto('/app.html#/limits');
  await expect(page.locator('.limits-table')).toContainText('API requests (24 h)');
  await expect(page.getByRole('meter', { name: /Data storage \(MB\) 31.6%/ })).toBeVisible();
  await page.getByRole('tab', { name: 'Record counts' }).click();
  await expect(page.locator('table')).toContainText('5,400');
  await page.getByRole('tab', { name: 'Certificates' }).click();
  await expect(page.getByRole('alert')).toContainText(
    '1 certificate expired or expiring within 60 days'
  );
});

test('settings backup downloads, then restores after confirmation', async ({ page }) => {
  await page.goto('/app.html#/settings');
  await page.getByLabel('Encrypt the backup').uncheck();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download backup' }).click(),
  ]);
  const file = await download.path();
  const backup = JSON.parse(fs.readFileSync(file, 'utf8'));
  expect(backup.format).toBe('sf-devtoolkit-backup');
  expect(Object.keys(backup.data.savedQueries)).toEqual(['a', 'b']);
  expect(JSON.stringify(backup)).not.toContain('accessToken');

  await page.getByTestId('backup-file').setInputFiles(file);
  const dialog = page.getByRole('dialog', { name: 'Restore backup' });
  await expect(dialog).toContainText('2 saved queries');
  await dialog.getByRole('button', { name: 'Restore' }).click();
  await expect(page.locator('.toast').last()).toContainText('Restored');
});

test('encrypted backups need their passphrase', async ({ page }) => {
  await page.goto('/app.html#/settings');
  await page.getByLabel('Backup passphrase').fill('correct horse battery');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download backup' }).click(),
  ]);
  const file = await download.path();
  expect(JSON.parse(fs.readFileSync(file, 'utf8')).encrypted).toBe(true);
  await page.getByTestId('backup-file').setInputFiles(file);
  const dialog = page.getByRole('dialog', { name: 'Restore backup' });
  await dialog.getByLabel(/Passphrase/).fill('wrong passphrase');
  await dialog.getByRole('button', { name: 'Unlock' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Wrong passphrase');
  await dialog.getByLabel(/Passphrase/).fill('correct horse battery');
  await dialog.getByRole('button', { name: 'Unlock' }).click();
  await expect(dialog).toContainText('2 saved queries');
});

test('flow scan flags a data change inside a loop', async ({ page }) => {
  await page.goto('/app.html#/flows');
  await page.getByRole('button', { name: /Lead Router/ }).click();
  await page.getByRole('button', { name: 'Scan version 3' }).click();
  await expect(page.locator('.flow-scan')).toContainText('Update_Lead');
  await expect(page.locator('.flow-findings li').first()).toContainText('dml-in-loop');
});

test('event monitor lists active PushTopics', async ({ page }) => {
  await page.goto('/app.html#/events');
  await expect(
    page.getByLabel('Channel').locator('option[value="/topic/AccountUpdates"]')
  ).toHaveCount(1);
});

test('access matrix lists users by permission and exports CSV', async ({ page }) => {
  await page.goto('/app.html#/security');
  await page.getByRole('tab', { name: 'Access matrix' }).click();
  await page.getByRole('button', { name: /Build matrix/ }).click();
  await expect(page.locator('.access-matrix')).toContainText('2 active users');
  await expect(page.locator('.access-matrix table')).toContainText('ModifyAllData');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'CSV' }).click(),
  ]);
  const csv = fs.readFileSync(await download.path(), 'utf8');
  expect(csv).toContain('Profile: System Administrator');
  expect(csv).toContain('Grace Hopper');
});

test('field wizard creates a field after confirmation', async ({ page }) => {
  await page.goto('/app.html#/schema/Account');
  await page.getByRole('button', { name: /New field/ }).click();
  const wizard = page.getByRole('dialog', { name: /New field on Account/ });
  await wizard.getByLabel('Label').fill('Loyalty Level');
  await expect(wizard.getByLabel('API name')).toHaveValue('Loyalty_Level');
  await wizard.getByLabel('Type').selectOption('Picklist');
  await wizard.getByLabel(/Values, one per line/).fill('Gold\nSilver');
  await wizard.getByLabel('Sales Ops').check();
  // An existing field name is refused before anything is sent.
  await wizard.getByLabel('API name').fill('Customer_Tier');
  await expect(wizard.getByRole('alert')).toContainText('Customer_Tier__c already exists');
  await expect(wizard.getByRole('button', { name: 'Create field' })).toBeDisabled();
  await wizard.getByLabel('API name').fill('Loyalty_Level');
  await wizard.getByRole('button', { name: 'Create field' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Create field' }).click();
  await expect(page.locator('.toast').last()).toContainText('Created Account.Loyalty_Level__c');
  const body = await page.evaluate(() => window.__createdField);
  expect(body.FullName).toBe('Account.Loyalty_Level__c');
  expect(body.Metadata.valueSet.valueSetDefinition.value).toHaveLength(2);
  const perms = await page.evaluate(() => window.__compositeRecords);
  expect(perms[0]).toMatchObject({
    ParentId: '0PS2',
    Field: 'Account.Loyalty_Level__c',
    PermissionsRead: true,
  });
});

test('bind variables are asked for and substituted', async ({ page }) => {
  await page.goto('/app.html#/query');
  await setSoql(page, 'SELECT Id, Name FROM Account WHERE Industry = :industry LIMIT 5');
  const field = page.locator('[data-bind="industry"]');
  await expect(field).toBeVisible();
  await page.getByRole('button', { name: /^Run/ }).click();
  await expect(page.locator('.toast').last()).toContainText('Enter a value for :industry');
  await field.fill('Tech');
  await page.getByRole('button', { name: /^Run/ }).click();
  await expect(page.locator('.results-meta')).toContainText('5');
});

test('query builder follows the text and the plan view ranks plans', async ({ page }) => {
  await page.goto('/app.html#/query');
  await setSoql(page, 'SELECT Id, Name FROM Account LIMIT 5');
  await page.getByRole('button', { name: /Builder/ }).click();
  await expect(page.getByLabel('Query builder')).toBeVisible();
  await expect(page.locator('#qb-limit')).toHaveValue('5');
  await page.getByRole('button', { name: 'More query actions' }).click();
  await page.getByRole('button', { name: /Explain query plan/ }).click();
  const plan = page.getByRole('region', { name: 'Query plan' });
  await expect(plan).toContainText('2 plans considered');
  await expect(plan.locator('tr.chosen')).toContainText('Index');
});

test('results export to XLSX and compare with a pinned run', async ({ page }) => {
  await page.goto('/app.html#/query');
  await setSoql(page, 'SELECT Id, Name, Industry FROM Account LIMIT 5');
  await page.getByRole('button', { name: /^Run/ }).click();
  await expect(page.locator('.results-meta')).toContainText('5');
  await page.getByRole('button', { name: /Export/ }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: 'Excel (.xlsx)' }).click(),
  ]);
  const bytes = fs.readFileSync(await download.path());
  expect(bytes.subarray(0, 2).toString()).toBe('PK');

  await page.getByRole('button', { name: /Export/ }).click();
  await page.getByRole('menuitem', { name: 'Pin these results' }).click();
  await setSoql(page, 'SELECT Id, Name, Industry FROM Account LIMIT 3');
  await page.getByRole('button', { name: /^Run/ }).click();
  await expect(page.locator('.results-meta')).toContainText('3');
  await page.getByRole('button', { name: /Export/ }).click();
  await page.getByRole('menuitem', { name: /Compare with pinned/ }).click();
  await expect(page.locator('.compare-summary')).toContainText('2 removed');
});
