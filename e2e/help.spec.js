// Help and feedback: links in the help sheet (?) and the command palette (no telemetry,
// just links).
import { test, expect } from '@playwright/test';

test('the help sheet lists docs, feedback, roadmap and the version', async ({ page }) => {
  await page.goto('/app.html#/orgs');
  await expect(page.locator('.sidebar')).toBeVisible();
  await page.keyboard.press('?');
  const help = page.getByRole('region', { name: 'Help and feedback' });
  await expect(help).toContainText('v1.5.0');
  await expect(
    help.getByRole('link', { name: 'Report a bug or suggest a feature' })
  ).toHaveAttribute('href', /issues\/new\/choose$/);
  await expect(help.getByRole('link', { name: 'Documentation and recipes' })).toHaveAttribute(
    'href',
    /github\.io\/sf-devtoolkit\/$/
  );
});

test('the command palette opens the feedback page', async ({ page, context }) => {
  // Answer GitHub locally: the real page redirects signed-out visitors to /login.
  await context.route('https://github.com/**', route => route.fulfill({ status: 200, body: '' }));
  await page.goto('/app.html#/query');
  await expect(page.locator('.sidebar')).toBeVisible();
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+k' : 'Control+k');
  await expect(
    page
      .getByRole('combobox', { name: 'Search commands' })
      .or(page.getByRole('textbox', { name: 'Search commands' }))
  ).toBeFocused();
  await page.keyboard.type('feedback');
  await expect(page.locator('.command-palette-item.selected')).toContainText('Send feedback');
  const popup = context.waitForEvent('page');
  await page.keyboard.press('Enter');
  expect((await popup).url()).toMatch(
    /github\.com\/geekymeeky\/sf-devtoolkit\/issues\/new\/choose/
  );
});

test('the usage summary shows local counts in full and can be cleared', async ({ page }) => {
  await page.goto('/app.html#/query');
  await expect(page.locator('.sidebar')).toBeVisible();
  await page.keyboard.press('Alt+Digit3');
  await expect(page.locator('.topbar-title')).toHaveText('Debug Logs');
  await page.keyboard.press('?');
  await page.getByText('Your usage summary').click();
  const pre = page.getByLabel('Usage summary');
  await expect(pre).toContainText('Sections opened');
  await expect(pre).toContainText(/logs\s+1/);
  await expect(pre).not.toContainText('Acme');
  await page.getByRole('button', { name: 'Clear counts' }).click();
  await expect(pre).toContainText('Nothing counted yet.');
});
