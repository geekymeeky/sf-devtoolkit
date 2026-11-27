// Schema diagram: relationships around an object, re-centering, depth, field usage.
import { test, expect } from '@playwright/test';

test('shows children left and parents right, with master-detail edges', async ({ page }) => {
  await page.goto('/app.html#/schema/Account');
  const svg = page.getByRole('group', { name: /Relationships of Account/ });
  await expect(svg).toBeVisible();
  for (const n of ['Contact', 'Opportunity', 'Case', 'Invoice__c']) {
    await expect(page.getByRole('button', { name: `Center on ${n}` })).toBeVisible();
  }
  // History objects are hidden as system noise.
  await expect(page.getByRole('button', { name: 'Center on AccountHistory' })).toHaveCount(0);
  await expect(page.locator('.schema-edge.md')).toHaveCount(1);
  const account = await page.getByRole('button', { name: 'Account (center)' }).boundingBox();
  const contact = await page.getByRole('button', { name: 'Center on Contact' }).boundingBox();
  expect(contact.x).toBeLessThan(account.x);
});

test('clicking a node re-centers; two hops adds second-level objects', async ({ page }) => {
  await page.goto('/app.html#/schema/Opportunity');
  await expect(page.getByRole('button', { name: 'Opportunity (center)' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Center on Contact' })).toHaveCount(0);
  await page.getByRole('radio', { name: '2 hops' }).click();
  await expect(page.getByRole('button', { name: 'Center on Contact' })).toBeVisible();
  await page.getByRole('button', { name: 'Center on Account' }).click();
  await expect(page.getByRole('button', { name: 'Account (center)' })).toBeVisible();
});

test('field usage is opt-in and shows fill rates', async ({ page }) => {
  await page.goto('/app.html#/schema/Account');
  const usage = page.getByRole('region', { name: 'Field usage' });
  await expect(usage.locator('table')).toHaveCount(0);
  await usage.getByRole('button', { name: /Measure/ }).click();
  await expect(usage).toContainText('200 records in total');
  await expect(usage.locator('tbody tr').first()).toContainText('100%');
  await expect(usage).toContainText('75%');
});
