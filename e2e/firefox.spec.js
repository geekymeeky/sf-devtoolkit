// Firefox asks users to allow host permissions; the app and popup offer the button.
import { test, expect } from '@playwright/test';

test('app shows a site-access banner until access is granted', async ({ page }) => {
  await page.goto('/app.html?noaccess=1#/query');
  const banner = page.locator('.site-access-banner');
  await expect(banner).toContainText('needs permission to reach Salesforce sites');
  await banner.getByRole('button', { name: 'Allow access to Salesforce sites' }).click();
  await expect(banner).toHaveCount(0);
});

test('popup offers the same', async ({ page }) => {
  await page.setViewportSize({ width: 380, height: 560 });
  await page.goto('/popup.html?noaccess=1');
  await page.getByRole('button', { name: 'Allow access' }).click();
  await expect(page.locator('.site-access-banner')).toHaveCount(0);
});

test('no banner where access is already granted (Chrome)', async ({ page }) => {
  await page.goto('/app.html#/query');
  await expect(page.locator('.sidebar')).toBeVisible();
  await expect(page.locator('.site-access-banner')).toHaveCount(0);
});
