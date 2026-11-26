// Security analyzer: object, field and record access explained; two users compared.
import { test, expect } from '@playwright/test';

async function pickUser(page, label, name) {
  const input = page.getByRole('combobox', { name: label });
  await input.click();
  await input.fill(name.split(' ')[0]);
  await page.getByRole('option', { name: new RegExp(name) }).click();
}

test('explains object, field and record access for a user', async ({ page }) => {
  await page.goto('/app.html#/security');
  await pickUser(page, 'User', 'Grace Hopper');
  await page.getByLabel('Field (optional)').selectOption('Industry');
  await page.getByLabel('Record Id (optional)').fill('001000000000001AAA');
  await page.getByRole('button', { name: /Explain access/ }).click();

  const obj = page.getByRole('region', { name: 'Object access' });
  await expect(obj.locator('.sec-grant.yes')).toHaveCount(1);
  await expect(obj).toContainText('Profile: Standard User');
  const field = page.getByRole('region', { name: 'Field access' });
  await expect(field.locator('.sec-grant.yes')).toContainText('Read');
  await expect(field.locator('.sec-grant.no')).toContainText('Edit');
  const rec = page.getByRole('region', { name: 'Record access' });
  await expect(rec).toContainText('Org-wide default: Private');
  await expect(rec).toContainText('public group "West Sales" that includes the user (sharing rule, Read)');
});

test('View All from a permission set is listed with its source', async ({ page }) => {
  await page.goto('/app.html#/security');
  await pickUser(page, 'User', 'Ada Lovelace');
  await page.getByRole('button', { name: /Explain access/ }).click();
  const obj = page.getByRole('region', { name: 'Object access' });
  await expect(obj).toContainText('Permission set: Sales Ops');
  await expect(obj.locator('.sec-grant.yes')).toHaveCount(5);
});

test('compares two users', async ({ page }) => {
  await page.goto('/app.html#/security');
  await page.getByRole('tab', { name: 'Compare two users' }).click();
  await pickUser(page, 'User A', 'Ada Lovelace');
  await pickUser(page, 'User B', 'Grace Hopper');
  await page.getByRole('button', { name: 'Compare', exact: true }).click();
  const sets = page.getByRole('region', { name: 'Permission set comparison' });
  await expect(sets).toContainText('3 differ');
  const crud = page.getByRole('region', { name: 'Object access comparison' });
  await expect(crud.locator('tr.sec-diff')).toHaveCount(4);
});
