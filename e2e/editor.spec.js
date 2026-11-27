// The lightweight editor (src/app/editor): line numbers, auto-close, undo, find,
// toggle comment, and the server error marker.
import { test, expect } from '@playwright/test';

const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';

async function freshEditor(page, path = '/app.html#/query') {
  await page.goto(path);
  const ta = page.getByRole('textbox', { name: 'SOQL editor' });
  await ta.click();
  await page.keyboard.press(`${MOD}+a`);
  await page.keyboard.press('Delete');
  return ta;
}

test('line numbers, auto-close and Enter keeps indentation', async ({ page }) => {
  const ta = await freshEditor(page);
  await page.keyboard.type('SELECT COUNT(');
  await expect(ta).toHaveValue('SELECT COUNT()');
  await page.keyboard.type(')');
  await expect(ta).toHaveValue('SELECT COUNT()');
  await page.keyboard.type(" FROM A WHERE N = 'x");
  await expect(ta).toHaveValue("SELECT COUNT() FROM A WHERE N = 'x'");
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('  AND B = 1');
  await page.keyboard.press('Enter');
  await page.keyboard.type('LIMIT 5');
  await expect(ta).toHaveValue("SELECT COUNT() FROM A WHERE N = 'x'\n  AND B = 1\n  LIMIT 5");
  await expect(page.locator('.ce-marks .ce-line')).toHaveCount(3);
  await expect(page.locator('.ce-marks .ce-line.cur')).toHaveCount(1);
});

test('bracket matching highlights both brackets', async ({ page }) => {
  const ta = await freshEditor(page);
  await page.keyboard.type('SELECT (SELECT Id FROM Contacts');
  await page.keyboard.press('End');
  await expect(ta).toHaveValue('SELECT (SELECT Id FROM Contacts)');
  await expect(page.locator('.ce-m-bracket')).toHaveCount(2);
});

test('Format and autocomplete stay undoable', async ({ page }) => {
  const ta = await freshEditor(page);
  await page.keyboard.type('select id from account where name = 1');
  await page.getByRole('button', { name: /Format/ }).click();
  await expect(ta).toHaveValue(/SELECT id\nFROM account\nWHERE name = 1/);
  await ta.focus();
  await page.keyboard.press(`${MOD}+z`);
  await expect(ta).toHaveValue('select id from account where name = 1');
});

test('find highlights matches and cycles with Enter', async ({ page }) => {
  await freshEditor(page);
  await page.keyboard.type('SELECT Name, Owner.Name FROM Account');
  await page.keyboard.press(`${MOD}+f`);
  const find = page.getByRole('textbox', { name: 'Find in editor' });
  await expect(find).toBeFocused();
  await find.fill('name');
  await expect(page.locator('.ce-find-count')).toHaveText('1/2');
  await expect(page.locator('.ce-m-find')).toHaveCount(2);
  await find.press('Enter');
  await expect(page.locator('.ce-find-count')).toHaveText('2/2');
  await find.press('Escape');
  await expect(page.locator('.ce-find')).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'SOQL editor' })).toBeFocused();
});

test('toggle comment and Tab indent', async ({ page }) => {
  const ta = await freshEditor(page);
  await page.keyboard.type('SELECT Id');
  await page.keyboard.press(`${MOD}+/`);
  await expect(ta).toHaveValue('-- SELECT Id');
  await page.keyboard.press(`${MOD}+/`);
  await expect(ta).toHaveValue('SELECT Id');
  await page.keyboard.press('Home');
  await page.keyboard.press('Tab');
  await expect(ta).toHaveValue('  SELECT Id');
  await page.keyboard.press('Shift+Tab');
  await expect(ta).toHaveValue('SELECT Id');
});

test('Salesforce error position is underlined in the editor', async ({ page }) => {
  await freshEditor(page);
  await page.keyboard.type('SELECT Id, Nmae FROM Account WHERE Id = BADFIELD');
  await page.getByRole('button', { name: /^Run/ }).click();
  await expect(page.locator('.ce-m-error')).toHaveText('Nmae');
});
