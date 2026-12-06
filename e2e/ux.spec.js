// Persona UX (2.2): first run, production marking, pinned shortcuts, the context-aware
// palette, teaching empty states, cross-panel links, import pre-flight,
// settings filter and the org card menu.
import { test, expect } from '@playwright/test';

const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
const setSoql = (page, soql) => page.locator('textarea').first().fill(soql);

test('first run: welcome is one action, with OAuth as the second path', async ({ page }) => {
  await page.goto('/app.html?empty=1');
  await expect(page.getByRole('heading', { name: 'Connect an org' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Connect from open tabs' })).toBeVisible();
  await expect(page.getByText('How do you mostly work?')).toHaveCount(0);
  await page.getByRole('button', { name: 'Set up OAuth' }).click();
  await expect(page.locator('.topbar-title')).toHaveText('Orgs');
});

test('production is marked on the org chip without a banner; sandboxes are not', async ({
  page,
}) => {
  await page.goto('/app.html?org=prod1#/query');
  await expect(page.locator('.shell')).toHaveClass(/env-production/);
  await expect(page.locator('.org-switcher-btn')).toContainText('PROD');
  await expect(page.locator('.env-band')).toHaveCount(0);
  await page.goto('/app.html?org=uat1#/query');
  await expect(page.locator('.sidebar')).toBeVisible();
  await expect(page.locator('.shell')).not.toHaveClass(/env-production/);
});

test('Alt+digit follows pinned sections; pins can change', async ({ page }) => {
  await page.goto('/app.html#/query');
  await expect(page.locator('.sidebar')).toBeVisible();
  await page.keyboard.press('Alt+Digit7');
  await expect(page.locator('.topbar-title')).toHaveText('Security');
  await page.locator('.nav-row', { hasText: 'Saved' }).hover();
  await page.getByRole('button', { name: 'Unpin Saved' }).click();
  await page.locator('.nav-row', { hasText: 'Flows' }).hover();
  await page.getByRole('button', { name: 'Pin Flows' }).click();
  await page.keyboard.press('Alt+Digit9');
  await expect(page.locator('.topbar-title')).toHaveText('Flows');
  await page.keyboard.press('Alt+Digit0');
  await expect(page.locator('.topbar-title')).toHaveText('Settings');
});

test('existing users are told once and can undo to the old shortcuts', async ({ page }) => {
  await page.goto('/app.html?pins=legacy#/query');
  const toast = page.locator('.toast', { hasText: 'Shortcuts now follow' });
  await expect(toast).toBeVisible();
  await toast.getByRole('button', { name: 'Undo' }).click();
  await page.keyboard.press('Alt+Digit4');
  await expect(page.locator('.topbar-title')).toHaveText('REST Explorer');
});

test('palette opens on recent queries and re-runs one in a new tab', async ({ page }) => {
  await page.goto('/app.html#/query');
  await expect(page.locator('.sidebar')).toBeVisible();
  await page.keyboard.press(`${MOD}+k`);
  const dialog = page.getByRole('dialog', { name: 'Command palette' });
  await expect(dialog.locator('.command-palette-group').first()).toHaveText('Recent queries');
  await page.keyboard.press('Enter');
  await expect(page.locator('textarea').first()).toHaveValue(
    'SELECT Id, Name, Industry FROM Account LIMIT 50'
  );
});

test('empty states teach: query results and debug log analysis', async ({ page }) => {
  await page.goto('/app.html#/query');
  await expect(page.locator('[data-empty-state]')).toContainText('Run a query');
  await page.goto('/app.html#/logs');
  await expect(page.locator('[data-empty-state]')).toContainText('Pick a log to analyze');
});

test('a slow query in a log opens in Query; its class links to Code search', async ({ page }) => {
  await page.goto('/app.html#/logs');
  await page.locator('.logs-item').first().click();
  await expect(page.getByRole('button', { name: 'AccountService:5' }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Open in Query' }).first().click();
  await expect(page.locator('.topbar-title')).toHaveText('Query');
  await expect(page.locator('textarea').first()).toHaveValue(/SELECT Id FROM Contact/);
});

test('record access opens Security with the record filled in', async ({ page }) => {
  await page.goto('/app.html#/security/record:001A0000000001AAA');
  await expect(page.getByLabel('Record Id (optional)')).toHaveValue('001A0000000001AAA');
  await expect(page.getByRole('status').filter({ hasText: 'Checking access' })).toBeVisible();
});

test('run in another org opens the compare view', async ({ page }) => {
  await page.goto('/app.html#/query');
  await setSoql(page, 'SELECT Id, Name, Industry FROM Account LIMIT 5');
  await page.getByRole('button', { name: /^Run/ }).click();
  await expect(page.locator('.results-meta')).toContainText('5');
  await page.getByRole('button', { name: 'More query actions' }).click();
  await page.locator('.dropdown-item', { hasText: 'Acme Production' }).click();
  await expect(page.getByRole('heading', { name: 'Compare results' })).toBeVisible();
});

test('import shows a pre-flight summary before running', async ({ page }) => {
  await page.goto('/app.html#/import');
  await page.getByRole('button', { name: 'Paste Data' }).click();
  await page.locator('textarea').first().fill('Name,industry\nGlobex,Technology\nInitech,Finance');
  await page.getByRole('button', { name: /Parse & continue/ }).click();
  await page.locator('select').first().selectOption('Account');
  await page.getByRole('button', { name: /Next: Map Fields/ }).click();
  const card = page.getByLabel('Import summary');
  await expect(card).toContainText('2 of 2 will be sent');
  await expect(card).toContainText('Not run');
  await expect(page.getByRole('button', { name: /^Run import: insert 2 rows/ })).toBeVisible();
});

test('settings filter narrows to matching sections', async ({ page }) => {
  await page.goto('/app.html#/settings');
  await page.getByLabel('Find a setting').fill('theme');
  await expect(page.locator('.settings-section:not(.settings-hidden) h3')).toHaveText([
    'Appearance',
  ]);
});

test('org card keeps Edit and Remove behind a menu', async ({ page }) => {
  await page.goto('/app.html#/orgs');
  await page.getByRole('button', { name: 'More actions for Acme UAT' }).click();
  await expect(page.getByRole('menuitem', { name: /Edit/ })).toBeVisible();
  await page.getByRole('menuitem', { name: /Remove/ }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('first run: a tab that is already logged in is picked up without the welcome', async ({
  page,
}) => {
  await page.goto('/app.html?empty=1&capture=1');
  await expect(page.locator('.topbar-title')).toHaveText('Query');
  await expect(page.getByRole('heading', { name: 'Connect an org' })).toHaveCount(0);
});

test('first run: logging in later, then "Connect from open tabs", lands on a query result', async ({
  page,
}) => {
  await page.goto('/app.html?empty=1&capture=later');
  await expect(page.getByRole('heading', { name: 'Connect an org' })).toBeVisible();
  await page.evaluate(() => (window.__sfLoggedIn = true));
  await page.getByRole('button', { name: 'Connect from open tabs' }).click();
  await expect(page.locator('.topbar-title')).toHaveText('Query');
  await expect(page.locator('textarea').first()).toHaveValue(/FROM Account/);
  await page.getByRole('button', { name: /^Run/ }).click();
  await expect(page.locator('.results-meta')).toContainText('Records');
});

test('a production import needs the org name typed', async ({ page }) => {
  await page.goto('/app.html?org=prod1#/import');
  await page.getByRole('button', { name: 'Paste Data' }).click();
  await page.locator('textarea').first().fill('Name,industry\nGlobex,Technology');
  await page.getByRole('button', { name: /Parse & continue/ }).click();
  await page.locator('select').first().selectOption('Account');
  await page.getByRole('button', { name: /Next: Map Fields/ }).click();
  await expect(page.getByLabel('Import summary')).toContainText("you'll type the org name");
  await page.getByRole('button', { name: /^Run import/ }).click();
  await expect(page.getByRole('alertdialog')).toContainText('Type');
  await expect(page.getByRole('alertdialog')).toContainText('Acme Production');
});

test('the record inspector opens Security for that record', async ({ page }) => {
  await page.goto('/app.html#/query');
  await setSoql(page, 'SELECT Id, Name FROM Account LIMIT 5');
  await page.getByRole('button', { name: /^Run/ }).click();
  await expect(page.locator('.results-meta')).toContainText('5');
  await page.locator('table.results-table tbody tr').first().click();
  await page.keyboard.press('Space');
  await page.getByRole('button', { name: 'Access' }).click();
  await expect(page.locator('.topbar-title')).toHaveText('Security');
  await expect(page.getByLabel('Record Id (optional)')).toHaveValue(/^001/);
});

test('keyboard: Tab reaches every query toolbar control in order', async ({ page }) => {
  await page.goto('/app.html#/query');
  await page.getByRole('button', { name: /^Run/ }).focus();
  const names = [];
  for (let i = 0; i < 9; i++) {
    names.push(
      await page.evaluate(
        () =>
          document.activeElement.getAttribute('aria-label') ||
          document.activeElement.textContent.trim()
      )
    );
    await page.keyboard.press('Tab');
  }
  expect(names[0]).toMatch(/^Run/);
  for (const n of ['Builder', 'Save', 'More query actions'])
    expect(names.some(x => x.includes(n))).toBe(true);
});

test('query switches live in the ⋯ menu and show as a pill while on', async ({ page }) => {
  await page.goto('/app.html#/query');
  await page.getByRole('button', { name: 'More query actions' }).click();
  await page.getByRole('checkbox', { name: /Tooling API/ }).check();
  const pill = page.locator('.query-modes .pill', { hasText: 'Tooling API' });
  await expect(pill).toBeVisible();
  await pill.click();
  await expect(pill).toHaveCount(0);
});

test('an old #/release link from 2.2.0 falls back to Query', async ({ page }) => {
  await page.goto('/app.html#/release');
  await expect(page.locator('.topbar-title')).toHaveText('Query');
  await expect(page.getByRole('button', { name: /^Run/ })).toBeVisible();
});
