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

test('dry run finds bad rows and the job can skip them', async ({ page }) => {
  await page.goto('/app.html#/import');
  await page.getByRole('button', { name: 'Paste Data' }).click();
  await page.locator('textarea').first().fill('Name,AnnualRevenue\nGlobex,100\nInitech,lots');
  await page.getByRole('button', { name: /Parse & continue/ }).click();
  await page.locator('select').first().selectOption('Account');
  await page.getByRole('button', { name: /Next: Map Fields/ }).click();
  await page.getByRole('button', { name: 'Check data' }).click();
  const result = page.locator('.import-check-result');
  await expect(result).toContainText('1 of 2');
  await expect(result).toContainText('"lots" is not a number');
  await page.getByLabel('Skip rows that fail the check').check();
  await page.getByRole('button', { name: 'Confirm & Execute Import' }).click();
  await expect(page.getByText('Start New Import')).toBeVisible();
  const csv = await page.evaluate(() => window.__lastIngestCsv);
  expect(csv.trim().split('\n')).toHaveLength(2);
  expect(csv).toContain('Globex');
  expect(csv).not.toContain('Initech');
});
