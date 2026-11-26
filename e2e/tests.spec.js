// Apex test runner: classes, run, results, re-run failed, markdown, coverage source view.
import { test, expect } from '@playwright/test';

test('run selected test classes, see failures first, and re-run failed', async ({ page }) => {
  await page.goto('/app.html#/tests');
  await expect(page.getByText('2 test classes')).toBeVisible();
  await expect(page.locator('.tests-item')).toHaveText(['AccountServiceTest', 'InvoiceTest']);
  await page.getByText('2 test classes').click();
  await page.getByRole('button', { name: /Run 2 selected/ }).click();
  await expect(page.locator('.tests-progress')).toContainText('Done', { timeout: 10000 });
  await expect(page.locator('.tests-counts')).toContainText('2 passed');
  await expect(page.locator('.tests-counts')).toContainText('1 failed');
  const firstRow = page.locator('.tests-table tbody tr').first();
  await expect(firstRow).toContainText('saves');
  await firstRow.click();
  await expect(page.locator('.tests-msg')).toContainText('Assertion Failed');
  const body = await page.evaluate(() => window.__lastTestRun);
  expect(body.classids).toBe('01p000000000T01,01p000000000T02');

  await page.getByRole('button', { name: /Re-run failed \(1\)/ }).click();
  await expect(page.locator('.tests-counts')).toContainText('1 passed', { timeout: 10000 });
  const rerun = await page.evaluate(() => window.__lastTestRun);
  expect(rerun.tests).toEqual([{ classId: '01p000000000T01', testMethods: ['saves'] }]);
});

test('suites run from the sidebar', async ({ page }) => {
  await page.goto('/app.html#/tests');
  await page.getByRole('button', { name: /Smoke/ }).click();
  await expect(page.locator('.tests-progress')).toContainText('Done', { timeout: 10000 });
  expect((await page.evaluate(() => window.__lastTestRun)).suiteids).toBe('05F000000000001');
});

test('coverage lists classes and shows uncovered lines in the source', async ({ page }) => {
  await page.goto('/app.html#/tests');
  await page.getByRole('tab', { name: 'Coverage' }).click();
  await expect(page.locator('.tests-orgcov')).toContainText('Overall 83%');
  await page.getByText('AccountService', { exact: true }).click();
  await expect(page.locator('.cov-line.miss')).toHaveCount(1);
  await expect(page.locator('.cov-line.miss')).toContainText('return 1;');
  await expect(page.locator('.cov-line.hit')).toContainText('public static Integer one()');
});
