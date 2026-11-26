// Bulk import wizard: paste → object → auto-mapping with a formula → run → results.
import { test, expect } from '@playwright/test';

test('auto-mapping matches by name and label; missing required fields are reported', async ({ page }) => {
  await page.goto('/app.html#/import');
  await page.getByRole('button', { name: 'Paste Data' }).click();
  await page.locator('textarea').first().fill('Account Name,industry\nGlobex,Technology\nInitech,Finance');
  await page.getByRole('button', { name: /Parse & continue/ }).click();
  await expect(page.locator('.toast').last()).toContainText('Loaded 2 rows');

  await page.locator('select').first().selectOption('Account');
  await page.getByRole('button', { name: /Next: Map Fields/ }).click();

  // "industry" auto-maps to Industry by name; "Account Name" doesn't match "Name".
  await expect(page.getByText('Confirm & Execute Import')).toBeVisible();
  await page.getByRole('button', { name: 'Confirm & Execute Import' }).click();
  await expect(page.locator('.toast').last()).toContainText(/Missing required fields: Name/);
});

test('a fully mapped insert runs and the job completes', async ({ page }) => {
  await page.goto('/app.html#/import');
  await page.getByRole('button', { name: 'Paste Data' }).click();
  await page.locator('textarea').first().fill('Name,Industry\nGlobex,Technology\nInitech,Finance');
  await page.getByRole('button', { name: /Parse & continue/ }).click();
  await page.locator('select').first().selectOption('Account');
  await page.getByRole('button', { name: /Next: Map Fields/ }).click();
  await page.getByRole('button', { name: 'Confirm & Execute Import' }).click();
  await expect(page.getByText('Start New Import')).toBeVisible();
  await expect(page.locator('body')).toContainText('JobComplete');
  const csv = await page.evaluate(() => window.__lastIngestCsv);
  expect(csv.trim().split('\n')).toHaveLength(3);
});
