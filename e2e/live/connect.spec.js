// 1.2 Connect via session capture and OAuth; Launch org (frontdoor).
import { test, expect, hasLiveEnv, MOD, sf } from './fixtures.js';

test.skip(!hasLiveEnv(), 'SF_LIVE_INSTANCE_URL / SF_LIVE_ACCESS_TOKEN not set');

test('session capture adds the org and queries work', async ({ app }) => {
  expect(app.orgId).toBeTruthy();
  const page = await app.open('query');
  const ta = page.getByRole('textbox', { name: 'SOQL editor' });
  await ta.fill('SELECT Id, Name FROM Organization');
  await page.getByRole('button', { name: /^Run/ }).click();
  await expect(page.locator('.results-meta')).toContainText('1');
});

test('Launch org logs in; the token stays out of the URL when singleaccess is available', async ({
  app,
  extContext,
  env,
}) => {
  // Is the Single Access UI Bridge available for this token?
  let singleAccess = false;
  try {
    const r = await fetch(`${env.instanceUrl}/services/oauth2/singleaccess`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.accessToken}` },
    });
    singleAccess = r.ok;
  } catch {
    singleAccess = false;
  }

  const page = await app.open('query');
  const frontdoorUrls = [];
  const onRequest = req => {
    if (/frontdoor/.test(req.url())) frontdoorUrls.push(req.url());
  };
  extContext.on('request', onRequest);
  await page.keyboard.press(`${MOD}+k`);
  await page.keyboard.type('in browser');
  const opened = extContext.waitForEvent('page');
  await page.keyboard.press('Enter');
  const tab = await opened;
  await tab.waitForURL(/lightning|setup|home/, { timeout: 60000 });
  extContext.off('request', onRequest);

  expect(frontdoorUrls.length).toBeGreaterThan(0);
  if (singleAccess) {
    for (const u of frontdoorUrls) expect(u).not.toMatch(/[?&]sid=/);
  } else {
    test.info().annotations.push({
      type: 'note',
      description: 'singleaccess not available for this token; frontdoor.jsp?sid= fallback used',
    });
  }
  await tab.close();
});

test('OAuth connect (interactive)', async ({ app, env }) => {
  test.skip(!env.oauth || !env.headed, 'Set SF_LIVE_OAUTH=1 and SF_LIVE_HEADED=1 to run');
  test.setTimeout(300000);
  const page = await app.open('orgs');
  await page.getByRole('button', { name: /Connect via OAuth/ }).first().click();
  // A human completes the Salesforce login in the popup window.
  await expect(page.locator('.toast')).toContainText(/connected via OAuth/i, { timeout: 240000 });
  const identity = await sf(env, '/services/oauth2/userinfo');
  expect(identity.user_id).toBeTruthy();
});
