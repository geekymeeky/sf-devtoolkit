// UX: first run, production marking, the nine-section sidebar and its views, the
// context-aware palette, teaching empty states, cross-panel links, import pre-flight,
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

test('nine sections, each with an Alt key; Settings is Alt+0', async ({ page }) => {
  await page.goto('/app.html#/query');
  await expect(page.locator('.sidebar .nav-item')).toHaveText([
    /Query/,
    /Import/,
    /Debug Logs/,
    /Apex Tests/,
    /Code search/,
    /Metadata/,
    /REST Explorer/,
    /Access/,
    /Orgs/,
  ]);
  await page.keyboard.press('Alt+Digit8');
  await expect(page.locator('.topbar-title')).toHaveText('Access');
  await page.keyboard.press('Alt+Digit4');
  await expect(page.locator('.topbar-title')).toHaveText('Apex Tests');
  await page.keyboard.press('Alt+Digit0');
  await expect(page.locator('.topbar-title')).toHaveText('Settings');
});

test('merged sections show their views as tabs, and old links still work', async ({ page }) => {
  await page.goto('/app.html#/metadata');
  const views = page.getByRole('navigation', { name: 'Metadata views' });
  await expect(views.getByRole('button')).toHaveText(['Components', 'Relationships', 'Flows']);
  await views.getByRole('button', { name: 'Flows' }).click();
  await expect(page).toHaveURL(/#\/flows$/);
  await expect(page.locator('.nav-item.active')).toHaveText(/Metadata/);
  // An old address lands in its new section.
  await page.goto('/app.html#/users');
  await expect(page.locator('.topbar-title')).toHaveText('Access');
  await expect(
    page.getByRole('navigation', { name: 'Access views' }).getByRole('button', { name: 'Users' })
  ).toHaveAttribute('aria-current', 'page');
  // Sections that left the sidebar are one search away.
  await page.keyboard.press(`${MOD}+k`);
  const search = page
    .getByRole('combobox', { name: 'Search commands' })
    .or(page.getByRole('textbox', { name: 'Search commands' }));
  // The Users view focuses its own search box when it loads; an open palette keeps focus.
  await search.fill('schema');
  await expect(page.locator('.command-palette-item.selected')).toContainText('Relationships');
  await search.press('Enter');
  await expect(page).toHaveURL(/#\/schema$/);
});

// The review's measure for 2.3: anything that left the sidebar is still found in ⌘K,
// by its old name, as the first result.
for (const [name, route] of [
  ['Saved', 'saved'],
  ['Schema', 'schema'],
  ['Flows', 'flows'],
  ['Security', 'security'],
  ['Users', 'users'],
  ['Limits', 'limits'],
  ['Events', 'events'],
  ['Change log', 'changes'],
  ['Settings', 'settings'],
]) {
  test(`⌘K finds "${name}" first`, async ({ page }) => {
    await page.goto('/app.html#/logs');
    await expect(page.locator('.sidebar')).toBeVisible();
    await page.keyboard.press(`${MOD}+k`);
    const search = page
      .getByRole('combobox', { name: 'Search commands' })
      .or(page.getByRole('textbox', { name: 'Search commands' }));
    await search.fill(name.toLowerCase());
    await search.press('Enter');
    await expect(page).toHaveURL(new RegExp(`#/${route}$`));
  });
}

test('before the first org, the sidebar only offers Orgs', async ({ page }) => {
  await page.goto('/app.html?empty=1');
  await expect(page.getByRole('heading', { name: 'Connect an org' })).toBeVisible();
  await expect(page.locator('.sidebar .nav-item')).toHaveText([/Orgs/]);
  await expect(page.locator('.topbar-title')).toHaveText('Welcome');
  await expect(page.getByRole('button', { name: 'Settings' })).toBeVisible();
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
  // It runs: results without another click.
  await expect(page.locator('.results-meta')).toContainText('Records');
});

test('leaving Query keeps your tabs and results', async ({ page }) => {
  await page.goto('/app.html#/query');
  await setSoql(page, 'SELECT Id, Name FROM Account LIMIT 5');
  await page.getByRole('button', { name: /^Run/ }).click();
  await expect(page.locator('.results-meta')).toContainText('5');
  // The → next to an Id opens that record in a new tab and runs it.
  await page
    .locator('table.results-table tbody tr')
    .first()
    .getByRole('button', { name: 'Query all fields of this record' })
    .click();
  await expect(page.locator('.query-tab.active')).toContainText('Account');
  await expect(page.locator('.results-meta')).toContainText('Records');
  // Saved & history, then back: both tabs are still there, with results.
  await page
    .getByRole('navigation', { name: 'Query views' })
    .getByRole('button', { name: 'Saved & history' })
    .click();
  await expect(page).toHaveURL(/#\/saved$/);
  await page
    .getByRole('navigation', { name: 'Query views' })
    .getByRole('button', { name: 'Editor' })
    .click();
  await expect(page.locator('.query-tab')).toHaveCount(2);
  await expect(page.locator('.results-meta')).toContainText('Records');
});

test('"Open this record in Query" from a Salesforce page shows the record', async ({ page }) => {
  const q = "SELECT FIELDS(ALL) FROM Account WHERE Id = '0015g00000AAAAAAA0' LIMIT 1";
  await page.goto(`/app.html#/query?q=${encodeURIComponent(q)}`);
  await expect(page.locator('textarea').first()).toHaveValue(q);
  await expect(page.locator('.results-meta')).toContainText('Records');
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
  await page.getByRole('button', { name: 'Access', exact: true }).click();
  await expect(page.locator('.topbar-title')).toHaveText('Access');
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

// ⌘K finds records: the way a developer looks one up.
const openPalette = async page => {
  await expect(page.locator('.sidebar')).toBeVisible();
  await page.keyboard.press(`${MOD}+k`);
  const search = page
    .getByRole('combobox', { name: 'Search commands' })
    .or(page.getByRole('textbox', { name: 'Search commands' }));
  await expect(search).toBeFocused();
  return search;
};

test('⌘K: a pasted record Id opens that record, already run', async ({ page }) => {
  await page.goto('/app.html#/logs');
  const search = await openPalette(page);
  await search.fill('0035g00000AAAAAAA1');
  await expect(page.locator('.command-palette-item.selected')).toContainText(
    'Open 0035g00000AAAAAAA1'
  );
  await expect(page.locator('.command-palette-item.selected')).toContainText('Contact');
  await search.press('Enter');
  await expect(page.locator('textarea').first()).toHaveValue(
    "SELECT FIELDS(ALL) FROM Contact WHERE Id = '0035g00000AAAAAAA1' LIMIT 1"
  );
  await expect(page.locator('.results-meta')).toContainText('Records');  // It is now a recent record, one ⌘K away, and opening it runs it.
  const again = await openPalette(page);
  await expect(
    page.locator('.command-palette-item', { hasText: /^0035g00000AAAAAAA1\s*Contact ·/ })
  ).toBeVisible();
  await again.press('Escape');
});

test('⌘K: search records by name or email', async ({ page }) => {
  await page.goto('/app.html#/query');
  const search = await openPalette(page);
  await search.fill('globex');
  const row = page.locator('.command-palette-item', { hasText: 'Search records for “globex”' });
  await row.click();
  await expect(page.locator('textarea').first()).toHaveValue(/^FIND \{globex\} IN ALL FIELDS/);
  await expect(page.locator('.results-meta')).toContainText('2');
  await expect(page.locator('table.results-table')).toContainText('Hank Globex');
  // Mixed objects get an Object column.
  await expect(page.locator('table.results-table thead')).toContainText('Object');
  await expect(page.locator('table.results-table tbody tr').nth(1)).toContainText('Contact');
});

test('⌘K: choosing an object queries it; its fields are a row below', async ({ page }) => {
  await page.goto('/app.html#/query');
  const search = await openPalette(page);
  await search.fill('opportunity');
  await expect(
    page.locator('.command-palette-item', { hasText: 'Opportunity fields' })
  ).toBeVisible();
  await page.locator('.command-palette-item', { hasText: 'Query Opportunity' }).click();
  await expect(page.locator('textarea').first()).toHaveValue(
    'SELECT FIELDS(STANDARD) FROM Opportunity LIMIT 50'
  );
  await expect(page.locator('.results-meta')).toContainText('Records');
});
