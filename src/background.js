// src/background.js
// The service worker handles onboarding, one-time security migrations, and the small
// set of requests made by the in-page menu (content script). Those requests always act
// on the org of the tab the menu is in, never on whichever org happens to be selected
// in the DevToolkit app.

import * as storage from './lib/storage.js';
import * as sfClient from './lib/sfClient.js';

chrome.runtime.onInstalled.addListener(details => {
  if (details.reason === 'install') {
    chrome.tabs.create({ url: chrome.runtime.getURL('src/app/app.html#/onboarding') });
  }
  if (details.reason === 'update') {
    storage.runSecurityMigrations().catch(err => console.warn('Security migration failed', err));
  }
});

/** Maps any Salesforce UI host to its API-capable My Domain host. */
function apiHostFor(hostname) {
  return hostname
    .replace(/\.lightning\.force\.com$/i, '.my.salesforce.com')
    .replace(/\.my\.salesforce-setup\.com$/i, '.my.salesforce.com')
    .replace(/\.file\.force\.com$/i, '.my.salesforce.com');
}

/**
 * Finds a usable API session for the org shown in a tab.
 * 1. The browser's own `sid` cookie for that org's My Domain (what the user is logged in as).
 * 2. A saved DevToolkit connection whose instance URL matches.
 */
async function sessionForTab(tabUrl) {
  if (!tabUrl) throw new Error('Unknown tab.');
  const host = apiHostFor(new URL(tabUrl).hostname);
  const instanceUrl = `https://${host}`;
  const savedOrg = await storage.findOrgByInstanceUrl(instanceUrl);

  try {
    const cookie = await chrome.cookies.get({ url: instanceUrl + '/', name: 'sid' });
    if (cookie?.value) {
      const probe = await fetch(`${instanceUrl}/services/oauth2/userinfo`, {
        headers: { Authorization: `Bearer ${cookie.value}` },
      });
      if (probe.ok) {
        const info = await probe.json();
        return { instanceUrl, accessToken: cookie.value, userId: info.user_id, savedOrg };
      }
    }
  } catch {
    /* fall back to saved connection */
  }

  if (savedOrg) {
    await storage.loadSession();
    if (!(await storage.isLocked())) {
      await storage.loadUnencryptedTokensIfAny();
      const tokens = await storage.getTokens(savedOrg.id).catch(() => null);
      if (tokens?.accessToken) {
        // authedFetch refreshes expired OAuth tokens.
        const info = await sfClient.authedFetch(savedOrg, '/services/oauth2/userinfo');
        const fresh = await storage.getTokens(savedOrg.id);
        return {
          instanceUrl: fresh.instanceUrl,
          accessToken: fresh.accessToken,
          userId: info.user_id,
          savedOrg,
        };
      }
    }
  }

  throw new Error(`No usable session for ${host}. Reload the page or log in again.`);
}

async function api(sess, path, { method = 'GET', body } = {}) {
  const res = await fetch(sess.instanceUrl + path, {
    method,
    headers: {
      Authorization: `Bearer ${sess.accessToken}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const j = await res.json();
      msg = (Array.isArray(j) ? j[0]?.message : j?.message) || msg;
    } catch {
      /* non-JSON */
    }
    throw new Error(msg);
  }
  return res.status === 204 ? null : res.json();
}

function isValidSfId(id) {
  return typeof id === 'string' && /^[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?$/.test(id);
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action === 'openDevToolkit') {
    let route = msg.route || '/query';
    // Tell the app which org the request came from, so it opens on that org.
    if (sender.tab?.url) {
      try {
        const instance = `https://${apiHostFor(new URL(sender.tab.url).hostname)}`;
        route += (route.includes('?') ? '&' : '?') + 'instance=' + encodeURIComponent(instance);
      } catch {
        /* ignore */
      }
    }
    chrome.tabs.create({ url: chrome.runtime.getURL(`src/app/app.html#${route}`) });
    return;
  }

  if (msg.action === 'fetchOrgHealth') {
    (async () => {
      try {
        const sess = await sessionForTab(sender.tab?.url);
        const v = await sfClient.apiVersion();
        const [limits, orgRes, userRes] = await Promise.all([
          api(sess, `/services/data/${v}/limits/`).catch(() => ({})),
          api(
            sess,
            `/services/data/${v}/query/?q=${encodeURIComponent('SELECT Id, Name, IsSandbox FROM Organization LIMIT 1')}`
          ).catch(() => ({ records: [] })),
          isValidSfId(sess.userId)
            ? api(
                sess,
                `/services/data/${v}/sobjects/User/${sess.userId}?fields=UserPreferencesUserDebugModePref`
              ).catch(() => null)
            : Promise.resolve(null),
        ]);
        const orgRec = orgRes.records?.[0];
        sendResponse({
          success: true,
          org: {
            id: orgRec?.Id || null,
            name: orgRec?.Name || sess.savedOrg?.label || new URL(sess.instanceUrl).hostname,
            env: orgRec ? (orgRec.IsSandbox ? 'sandbox' : 'production') : sess.savedOrg?.env,
          },
          limits,
          isDebugMode: !!userRes?.UserPreferencesUserDebugModePref,
          userId: sess.userId,
        });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true; // async
  }

  if (msg.action === 'toggleLwcDebugMode') {
    (async () => {
      try {
        const sess = await sessionForTab(sender.tab?.url);
        // Only ever change the signed-in user's own preference.
        if (!isValidSfId(sess.userId)) throw new Error('Could not identify the current user.');
        const v = await sfClient.apiVersion();
        await api(sess, `/services/data/${v}/sobjects/User/${sess.userId}`, {
          method: 'PATCH',
          body: { UserPreferencesUserDebugModePref: !!msg.enabled },
        });
        sendResponse({ success: true });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true; // async
  }
});
