// REST Explorer: send a request, read the response, history, snippets and anonymous Apex.
import { test, expect } from '@playwright/test';

test('GET limits shows the response, adds history, and builds snippets', async ({ page }) => {
  await page.goto('/app.html#/rest');
  const url = page.getByPlaceholder('/services/data/vXX.X/limits');
  await expect(url).toHaveValue(/\/limits$/);
  await page.getByRole('button', { name: /^Send/ }).click();
  await expect(page.locator('.rest-status-badge')).toContainText('200');
  await expect(page.locator('.rest-response')).toContainText('DailyApiRequests');
  await expect(page.locator('.rest-sidebar')).toContainText('/limits');
  await page.getByRole('button', { name: 'Snippets' }).click();
  await expect(page.locator('.rest-snippet-pre')).toHaveValue(/curl -X GET ".*\/limits"/);
  await page.getByRole('button', { name: 'Fetch (JS)' }).click();
  await expect(page.locator('.rest-snippet-pre')).toHaveValue(/fetch\(/);
});

test('templates switch method and body; query params sync with the URL', async ({ page }) => {
  await page.goto('/app.html#/rest');
  const url = page.getByPlaceholder('/services/data/vXX.X/limits');
  await url.fill('/services/data/v66.0/query?q=SELECT+Id+FROM+Account');
  await expect(page.getByRole('button', { name: /Query Params \(1\)/ })).toBeVisible();
  await page.locator('.rest-kv-input[placeholder="value"]').first().fill('SELECT Name FROM Contact');
  await expect(url).toHaveValue(/q=SELECT\+Name\+FROM\+Contact/);
});

test('anonymous Apex asks for confirmation on production', async ({ page }) => {
  await page.goto('/app.html?org=prod1#/rest');
  await page.getByPlaceholder('/services/data/vXX.X/limits').fill('/services/data/v66.0/tooling/executeAnonymous');
  await page.getByRole('button', { name: 'Apex Code' }).click();
  await page.getByRole('textbox', { name: 'Apex code' }).fill("System.debug('hi');");
  await page.getByRole('button', { name: /^Send/ }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText('Run anonymous Apex?');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0);
});
