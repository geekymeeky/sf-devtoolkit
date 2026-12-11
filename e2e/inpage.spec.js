// Command palette on Salesforce pages (Alt+Shift+K).
import { test, expect } from '@playwright/test';

async function openPalette(page) {
  await page.goto('/sfpage.html');
  await expect(page.locator('#sf-devtoolkit-host')).toHaveCount(1);
  await page.keyboard.press('Alt+Shift+KeyK');
  const input = page.getByRole('combobox', { name: 'Search Salesforce' });
  await expect(input).toBeFocused();
  return input;
}

test('finds Setup pages by words and initials, and opens them', async ({ page }) => {
  const input = await openPalette(page);
  await input.fill('psg');
  await expect(page.locator('.pal-item').first()).toContainText('Permission Set Groups');
  await input.fill('sharing');
  await expect(page.locator('.pal-item.sel')).toContainText('Sharing Settings');
  // (The fake page rewrites its URL after loading, so check the navigation request.)
  const nav = page.waitForRequest(/\/lightning\/setup\/SecuritySharing\/home$/);
  await input.press('Enter');
  await nav;
});

test('fields of the current record copy their API name', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const input = await openPalette(page);
  await input.fill('f: tier');
  await expect(page.locator('.pal-item')).toHaveCount(1);
  await expect(page.locator('.pal-item')).toContainText('Customer_Tier__c');
  await input.press('Enter');
  await expect(page.locator('.pal-item.sel .pal-sub')).toHaveText('Copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('Customer_Tier__c');
});

test('opens on this record\'s actions, then recent records', async ({ page }) => {
  await openPalette(page);
  await expect(page.locator('.pal-item').first()).toContainText('Show all fields of this record');
  await expect(page.locator('.pal-item', { hasText: 'Who can see this record?' })).toBeVisible();
  await expect(page.locator('.pal-item', { hasText: 'Ada Lovelace' })).toBeVisible();
  // The old menu's shortcut and the edge tab open the same search.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Alt+Shift+KeyS');
  await expect(page.getByRole('combobox', { name: 'Search Salesforce' })).toBeFocused();
});

test('copying the record ID from the search', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const input = await openPalette(page);
  await input.fill('copy record id');
  await input.press('Enter');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^0015g00000AbCdE/);
});

test('type-ahead adds Apex classes and users; Escape closes', async ({ page }) => {
  const input = await openPalette(page);
  await input.fill('accountserv');
  await expect(page.locator('.pal-item', { hasText: 'AccountService' })).toBeVisible();
  await input.fill('u: ada');
  await expect(page.locator('.pal-item').first()).toContainText('ada@acme.com');
  await input.press('Escape');
  await expect(page.locator('.pal')).toHaveClass(/hidden/);
});
