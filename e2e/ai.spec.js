// Opt-in AI assistant: off by default, own key, payload preview, redaction, three features.
import { test, expect } from '@playwright/test';

async function enableAi(page, org = 'uat1') {
  await page.goto(`/app.html?org=${org}#/settings`);
  const toggle = page.locator('label.switch', {
    has: page.getByRole('checkbox', { name: 'Turn on the AI assistant' }),
  });
  await toggle.scrollIntoViewIfNeeded();
  await toggle.click();
  await expect(page.getByRole('checkbox', { name: 'Turn on the AI assistant' })).toBeChecked();
  await page.getByLabel('Anthropic API key').fill('sk-ant-test-key');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.toast').last()).toContainText('API key saved');
}

test('AI actions are hidden until the assistant is turned on', async ({ page }) => {
  await page.goto('/app.html#/query');
  await page
    .getByRole('button', { name: 'More query actions' })
    .click()
    .catch(() => {});
  await expect(page.getByText('Write SOQL with AI…')).toHaveCount(0);
});

test('write SOQL: preview shows the describe, the request carries the key and fallback opt-in', async ({
  page,
}) => {
  await enableAi(page);
  await page.goto('/app.html?org=uat1#/query');
  await page.getByRole('button', { name: 'More query actions' }).click();
  await page.getByRole('button', { name: /Write SOQL with AI/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Write SOQL with AI' });
  await dialog.getByRole('textbox').first().fill('technology accounts');
  await dialog.getByRole('button', { name: /Show what will be sent/ }).click();
  await expect(dialog.getByLabel('Request payload')).toContainText('Object Account');
  await expect(dialog.getByLabel('Request payload')).toContainText('"model": "claude-opus-5-5"');
  await dialog.getByRole('button', { name: 'Send to Claude' }).click();
  await expect(dialog.locator('.ai-code')).toContainText("Industry = 'Technology'");
  const sent = await page.evaluate(() => window.__aiRequest);
  expect(sent.auth).toBe('Bearer sk-ant-test-key'); // SDK 1.x sends the key as a bearer token
  expect(sent.beta).toContain('server-side-fallback-2026-07-01');
  expect(sent.body.fallbacks).toBe('default');
  expect(sent.body.output_config.format.type).toBe('json_schema');
  await dialog.getByRole('button', { name: 'Put in the editor' }).click();
  await expect(page.getByRole('textbox', { name: 'SOQL editor' })).toHaveValue(
    /Industry = 'Technology'/
  );
});

test('explain a log: only the analyzer summary is sent, redacted on production', async ({
  page,
}) => {
  await enableAi(page, 'prod1');
  await page.goto('/app.html?org=prod1#/logs');
  await page.getByText('Execute Anonymous').click();
  await page.getByRole('button', { name: /Explain with AI/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Explain this log with AI' });
  await expect(dialog.getByRole('checkbox', { name: /Redact values/ })).toBeChecked();
  await dialog.getByRole('button', { name: 'Send to Claude' }).click();
  await expect(dialog.locator('.ai-text')).toContainText('Move the query out of the loop');
  const content = (await page.evaluate(() => window.__aiRequest)).body.messages[0].content;
  expect(content).toContain('Repeated queries');
  expect(content).toContain("'<value>'");
  expect(content).not.toContain("'001A'");
  expect(content).not.toContain('loaded 10 contacts');
});

test('write a test: class source is sent and the code comes back ready to copy', async ({
  page,
}) => {
  await enableAi(page);
  await page.goto('/app.html?org=uat1#/tests');
  await page.getByRole('tab', { name: 'Coverage' }).click();
  await page.getByText('AccountService', { exact: true }).click();
  await page.getByRole('button', { name: /Write a test with AI/ }).click();
  const dialog = page.getByRole('dialog', { name: /Write a test for AccountService/ });
  await dialog.getByRole('button', { name: 'Send to Claude' }).click();
  await expect(dialog.locator('.ai-code')).toContainText('@isTest');
  const sent = await page.evaluate(() => window.__aiRequest);
  expect(sent.body.messages[0].content).toContain('Lines not covered today: 4');
  expect(sent.body.output_config.effort).toBe('high');
});
