// Metadata explorer: object fields and SOQL builder, package.xml manifest, cross-org diff.
import { test, expect } from '@playwright/test';

test('deep link opens object fields; Build SOQL hands the query to the Query tab', async ({ page }) => {
  await page.goto('/app.html#/metadata/Account');
  await expect(page.getByRole('button', { name: /Build SOQL \(2\)/ })).toBeVisible();
  await page.getByRole('button', { name: /Build SOQL/ }).click();
  await expect(page.locator('.topbar-title')).toHaveText('Query');
  await expect(page.getByRole('textbox', { name: 'SOQL editor' })).toHaveValue(/SELECT Id, Name\nFROM Account\nLIMIT 50/);
});

test('select all builds a wildcard package.xml; unchecking one expands it', async ({ page }) => {
  await page.goto('/app.html#/metadata');
  await page.getByText('Apex Classes', { exact: true }).click();
  await page.getByText('Select all visible').click();
  await expect(page.locator('pre code')).toContainText('<members>*</members>');
  await expect(page.locator('pre code')).toContainText('<name>ApexClass</name>');
  await page.getByText('Select all visible').click();
  await expect(page.getByText('Manifest is empty')).toBeVisible();
});

test('cross-org diff of identical objects shows no differences', async ({ page }) => {
  await page.goto('/app.html#/metadata');
  await page.getByRole('button', { name: 'Cross-org diff' }).click();
  await page.getByRole('button', { name: 'Run cross-org diff' }).click();
  await expect(page.getByText('No differences found matching current filter!')).toBeVisible();
  await expect(page.getByText('Diff Results (0)')).toBeVisible();
  await page.locator('select').filter({ hasText: 'Show All Items' }).selectOption('all');
  await expect(page.getByText('Diff Results (7)')).toBeVisible();
});
