// Opening an org in the browser, logged in, through frontdoor with a fresh session.
// DevToolkit never stores or sends Salesforce passwords: it signs in with an OAuth token
// or a session captured from a tab you're already logged in to.
import * as storage from '../storage.js';
import { authedFetch } from '../sfClient.js';

function openUrl(url, incognito) {
  return new Promise((resolve, reject) => {
    if (incognito) {
      chrome.windows.create({ url, incognito: true }, () => {
        if (chrome.runtime.lastError) {
          reject(
            new Error(
              "Failed to open incognito. Ensure 'Allow in incognito' is enabled for this extension."
            )
          );
        } else resolve();
      });
    } else {
      chrome.tabs.create({ url }, () => resolve());
    }
  });
}

/**
 * Builds a URL that logs the browser into the org.
 * Prefers the Single Access UI Bridge API, which returns a frontdoor URL with a
 * short-lived one-time code, so the real access token never lands in browser history.
 * Falls back to frontdoor.jsp?sid= when that API isn't available for this token
 * (for example, a captured browser session, or an OAuth app without the needed scope).
 */
async function buildFrontdoorUrl(instanceUrl, accessToken) {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch(`${instanceUrl}/services/oauth2/singleaccess`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: ctrl.signal,
    }).finally(() => clearTimeout(timer));
    if (res.ok) {
      const body = await res.json();
      if (body?.frontdoor_uri) return body.frontdoor_uri;
    }
  } catch {
    /* fall through */
  }
  return `${instanceUrl}/secur/frontdoor.jsp?sid=${encodeURIComponent(accessToken)}`;
}

function loginPageFor(org, tokens) {
  if (tokens?.loginHost && /^https:\/\//.test(tokens.loginHost)) return tokens.loginHost + '/';
  if (org.env === 'sandbox') return 'https://test.salesforce.com/';
  return (org.instanceUrl || 'https://login.salesforce.com') + '/';
}

/**
 * Opens the org in a browser tab, logged in.
 * 1. Use the stored token (refreshing it via OAuth if it expired).
 * 2. Otherwise, open the org's login page so the user can sign in normally.
 * @returns {Promise<'frontdoor'|'login-page'>}
 */
export async function smartLaunch(orgId, incognito = false) {
  const orgs = await storage.getOrgs();
  const org = orgs[orgId];
  if (!org) throw new Error('Org not found');

  const tokens = await storage.getTokens(orgId); // throws "Vault is locked." if locked
  let session = null;

  if (tokens?.accessToken) {
    try {
      // Cheap authenticated call; authedFetch refreshes an expired OAuth token for us.
      await authedFetch(org, '/services/data/');
      const fresh = await storage.getTokens(orgId);
      session = { accessToken: fresh.accessToken, instanceUrl: fresh.instanceUrl };
    } catch (err) {
      console.warn('Stored session unusable:', err.message);
    }
  }

  if (!session) {
    await openUrl(loginPageFor(org, tokens), incognito);
    return 'login-page';
  }

  await openUrl(await buildFrontdoorUrl(session.instanceUrl, session.accessToken), incognito);
  return 'frontdoor';
}
