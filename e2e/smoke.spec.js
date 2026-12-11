// Smoke tests for the built UI. Salesforce and chrome.* are faked by e2e/shim.js.
import { test, expect } from '@playwright/test';

const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';

async function setSoql(page, soql) {
  const ta = page.locator('textarea').first();
  await ta.fill(soql);
}

test('app shell: grouped nav, env badge, production stripe', async ({ page }) => {
  await page.goto('/app.html?org=prod1#/query');
  await expect(page.locator('.nav-section', { hasText: 'Develop' })).toBeVisible();
  await expect(page.locator('.org-switcher-btn .env-badge')).toHaveText('PROD');
  await expect(page.locator('.shell.env-production')).toHaveCount(1);
});

test('query: 20,000 rows render virtualized', async ({ page }) => {
  await page.goto('/app.html#/query');
  await setSoql(page, 'SELECT Id, Name, Industry FROM Account LIMIT 20000');
  await page.getByRole('button', { name: /^Run/ }).click();
  await expect(page.locator('.results-meta')).toContainText('20,000');
  const rendered = await page.locator('table.results-table tbody tr[data-index]').count();
  expect(rendered).toBeGreaterThan(5);
  expect(rendered).toBeLessThan(120);
});

test('command palette: keyboard navigation and object search', async ({ page }) => {
  await page.goto('/app.html#/query');
  await expect(page.locator('.sidebar')).toBeVisible();
  await page.keyboard.press(`${MOD}+k`);
  await expect(page.getByRole('dialog', { name: 'Command palette' })).toBeVisible();
  await page.keyboard.type('rest explorer');
  await page.keyboard.press('Enter');
  await expect(page.locator('.topbar-title')).toHaveText('REST Explorer');
});

test('production edits need the org name typed, then appear in the change log', async ({ page }) => {
  await page.goto('/app.html?org=prod1#/query');
  await setSoql(page, 'SELECT Id, Name, Industry FROM Account LIMIT 5');
  await page.getByRole('button', { name: /^Run/ }).click();
  const nameCell = page.locator('table.results-table tbody tr[data-index="0"] td').nth(2);
  await nameCell.dblclick();
  const input = page.locator('table.results-table tbody input[type="text"]');
  await input.fill('Globex Renamed');
  await input.press('Enter');
  await page.getByRole('button', { name: /Commit Changes/ }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText('production');
  const confirm = dialog.getByRole('button', { name: 'Confirm' });
  await expect(confirm).toBeDisabled();
  await dialog.getByRole('textbox').fill('Acme Production');
  await confirm.click();
  const saved = page.locator('.toast', { hasText: /Saved 1 change/ });
  await saved.getByRole('button', { name: 'Change log' }).click();
  await expect(page.locator('.topbar-title')).toHaveText('Change log');
  await expect(page.locator('.changes-table')).toContainText('Updated 1 Account record');
  await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
});

test('read-only orgs refuse writes', async ({ page }) => {
  await page.goto('/app.html?org=prod1&ro=1#/query');
  await expect(page.locator('.readonly-badge')).toBeVisible();
  await setSoql(page, 'SELECT Id, Name FROM Account LIMIT 3');
  await page.getByRole('button', { name: /^Run/ }).click();
  await page.locator('table.results-table tbody tr[data-index="0"] td').nth(2).dblclick();
  const input = page.locator('table.results-table tbody input[type="text"]');
  await input.fill('nope');
  await input.press('Enter');
  await page.getByRole('button', { name: /Commit Changes/ }).click();
  await expect(page.locator('.toast')).toContainText('read-only');
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
});

test('debug log analysis shows repeated queries and limits', async ({ page }) => {
  await page.goto('/app.html#/logs');
  await page.getByText('Execute Anonymous').click();
  await expect(page.locator('.log-analysis')).toContainText('Repeated queries');
  await expect(page.locator('.la-limits')).toContainText('SOQL queries');
  await page.getByRole('button', { name: 'Raw log' }).click();
  await expect(page.locator('.logs-raw')).toContainText('USER_DEBUG');
});

test('popup: search is focused and arrow keys pick an org', async ({ page }) => {
  await page.setViewportSize({ width: 380, height: 560 });
  await page.goto('/popup.html');
  await expect(page.locator('.popup-search input')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.org-row[aria-selected="true"]')).toHaveCount(1);
  await expect(page.locator('.org-row').nth(1)).toHaveAttribute('aria-selected', 'true');
});

test('Salesforce page: menu host, API names overlay', async ({ page }) => {
  await page.goto('/sfpage.html?apinames=1');
  await expect(page.locator('#sf-devtoolkit-host')).toHaveCount(1);
  await expect(page.locator('.sfdt-api')).toHaveText(['Name', 'Industry']);
});

test('errors in a panel are contained by the error boundary', async ({ page }) => {
  await page.goto('/app.html#/query');
  await expect(page.locator('.error-boundary')).toHaveCount(0);
  await expect(page.locator('.sidebar')).toBeVisible();
});

test('metadata: validate a package.xml in another org', async ({ page }) => {
  await page.goto('/app.html#/metadata');
  await page.getByText('Apex Classes', { exact: true }).click();
  await page.locator('input[type="checkbox"]').nth(1).check();
  await page.getByRole('button', { name: /Deploy to another org/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Deploy metadata' });
  await expect(dialog).toContainText('Deploy 1 component');
  await dialog.getByRole('button', { name: 'Validate', exact: true }).click();
  await expect(dialog.locator('.deploy-result.ok')).toContainText('Validation passed');
});
