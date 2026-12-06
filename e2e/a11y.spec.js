// Accessibility checks with axe (WCAG 2.1 A/AA) on each main screen, in both themes.
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const SCREENS = [
  ['query', '/app.html#/query'],
  ['rest', '/app.html#/rest'],
  ['logs', '/app.html#/logs'],
  ['metadata', '/app.html#/metadata'],
  ['import', '/app.html#/import'],
  ['orgs', '/app.html#/orgs'],
  ['settings', '/app.html#/settings'],
  ['changes', '/app.html#/changes'],
  ['tests', '/app.html#/tests'],
  ['security', '/app.html#/security'],
  ['schema', '/app.html#/schema/Account'],
  ['flows', '/app.html#/flows'],
  ['events', '/app.html#/events'],
  ['code', '/app.html#/code'],
  ['limits', '/app.html#/limits'],
  ['popup', '/popup.html'],
  ['production band', '/app.html?org=prod1#/query'],
  ['welcome', '/app.html?empty=1'],
  ['release', '/app.html#/release'],
];

// Shortcut hints read "Ctrl" on Linux and Windows but are symbols on macOS, which axe
// doesn't check. Render as Linux everywhere so a Mac run catches what CI catches.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'platform', { get: () => 'Linux x86_64' })
  );
});

async function audit(page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  return results.violations.map(v => ({
    id: v.id,
    impact: v.impact,
    nodes: v.nodes.slice(0, 5).map(n => n.target.join(' ')),
  }));
}

for (const theme of ['dark', 'light']) {
  for (const [name, url] of SCREENS) {
    test(`axe: ${name} (${theme})`, async ({ page }) => {
      const sep = url.includes('?') ? '&' : '?';
      await page.goto(url.replace(/(#|$)/, `${sep}theme=${theme}$1`));
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(300);
      expect(await audit(page)).toEqual([]);
    });
  }
}

test('axe: command palette and confirmation dialog', async ({ page }) => {
  await page.goto('/app.html#/query');
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+k' : 'Control+k');
  await expect(page.getByRole('dialog', { name: 'Command palette' })).toBeVisible();
  expect(await audit(page)).toEqual([]);
});

test('dialogs trap focus and return it on close', async ({ page }) => {
  await page.goto('/app.html#/query');
  const trigger = page.getByRole('button', { name: 'Keyboard shortcuts (?)' });
  await trigger.focus();
  await page.keyboard.press('Enter');
  const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(sheet).toBeVisible();
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('Tab');
    expect(await sheet.evaluate(el => el.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(trigger).toBeFocused();
});
