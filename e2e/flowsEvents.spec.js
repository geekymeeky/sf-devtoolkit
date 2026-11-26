// Flow tools (versions, guarded delete, interviews) and the event monitor.
import { test, expect } from '@playwright/test';

test('flow versions: old inactive versions can be deleted after confirmation', async ({ page }) => {
  await page.goto('/app.html#/flows');
  await expect(page.locator('.tests-all')).toContainText('2 flows · 2 old inactive versions');
  await page.getByRole('button', { name: /Lead Router/ }).click();
  await expect(page.locator('.flow-deletable')).toHaveCount(2);
  await page.getByRole('button', { name: /Delete 2 old inactive version/ }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText('Versions 2, 1 are inactive');
  await dialog.getByRole('button', { name: 'Delete versions' }).click();
  await expect(page.locator('.toast').last()).toContainText('Deleted 2 version(s)');
  await expect(page.locator('.flow-deletable')).toHaveCount(0);
  await page.goto('/app.html#/changes');
  await expect(page.locator('.changes-table')).toContainText('Deleted Lead Router version 2');
});

test('flow deletes are refused on read-only orgs', async ({ page }) => {
  await page.goto('/app.html?org=prod1&ro=1#/flows');
  await page.getByRole('button', { name: /Lead Router/ }).click();
  await page.getByRole('button', { name: /Delete 2 old inactive version/ }).click();
  await expect(page.locator('.toast').last()).toContainText('read-only');
  expect(await page.evaluate(() => window.__deletedFlows)).toBeUndefined();
});

test('paused and failed interviews are listed', async ({ page }) => {
  await page.goto('/app.html#/flows');
  await page.getByRole('tab', { name: /interviews/ }).click();
  await expect(page.locator('table')).toContainText('Wait_For_Approval');
  await expect(page.locator('.outcome.fail')).toHaveText('Error');
});

test('event monitor subscribes, shows messages, and publishes a test event', async ({ page }) => {
  await page.goto('/app.html#/events');
  await expect(page.getByLabel('Channel')).toHaveValue('/event/Order_Shipped__e');
  await page.getByRole('button', { name: /Subscribe/ }).click();
  await expect(page.locator('.ev-msg')).toHaveCount(1);
  await expect(page.locator('.ev-msg')).toContainText('A-1001');
  await expect(page.getByRole('status')).toContainText('Listening on /event/Order_Shipped__e');
  expect((await page.evaluate(() => window.__subscribed)).ext.replay['/event/Order_Shipped__e']).toBe(-1);
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(page.getByRole('status')).toContainText('Not listening');

  const editor = page.getByRole('textbox', { name: 'Event payload' });
  await expect(editor).toHaveValue(/"Order_Number__c": ""/);
  await editor.fill('{"Order_Number__c": "T-1"}');
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.locator('.toast').last()).toContainText('Published Order_Shipped__e');
  expect(await page.evaluate(() => window.__published)).toEqual({ Order_Number__c: 'T-1' });
});
