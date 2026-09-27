// src/background.js
// Deliberately minimal. This extension does not route data, tokens, or queries
// through the background service worker — every API call is made directly from
// the app tab to your Salesforce instance. The service worker here only handles
// first-run onboarding, since MV3 service workers are ephemeral and unsuitable
// for holding any in-memory secret state.

import * as storage from './lib/storage.js';
import * as sfClient from './lib/sfClient.js';

chrome.runtime.onInstalled.addListener(details => {
  if (details.reason === 'install') {
    chrome.tabs.create({ url: chrome.runtime.getURL('src/app/app.html#/onboarding') });
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action === 'openDevToolkit') {
    chrome.tabs.create({ url: chrome.runtime.getURL(`src/app/app.html#${msg.route || '/query'}`) });
    return;
  }

  if (msg.action === 'fetchOrgHealth') {
    (async () => {
      try {
        await storage.loadSession();
        const locked = await storage.isLocked();
        if (locked) throw new Error('Vault is locked. Open the DevToolkit to unlock.');

        const orgId = await storage.getActiveOrgId();
        if (!orgId) throw new Error('No active org selected in DevToolkit.');

        const orgs = await storage.getOrgs();
        const org = orgs[orgId];
        const tokens = await storage.getTokens(orgId);
        if (!tokens) throw new Error('Not connected to active org.');

        const idUrl = tokens.identityUrl;
        const userId = idUrl ? idUrl.split('/').pop() : null;

        const limitsP = sfClient.getLimits(org).catch(() => ({}));
        const userP = userId
          ? sfClient
              .query(
                org,
                `SELECT Id, UserPreferencesUserDebugModePref FROM User WHERE Id = '${userId}'`
              )
              .catch(() => ({ records: [] }))
          : Promise.resolve({ records: [] });

        const [limits, userRes] = await Promise.all([limitsP, userP]);
        const isDebugMode =
          userRes.records && userRes.records[0]
            ? userRes.records[0].UserPreferencesUserDebugModePref
            : false;

        sendResponse({ success: true, org, limits, isDebugMode, userId });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true; // async
  }

  if (msg.action === 'toggleLwcDebugMode') {
    (async () => {
      try {
        await storage.loadSession();
        const orgId = await storage.getActiveOrgId();
        const orgs = await storage.getOrgs();
        const org = orgs[orgId];

        const payload = { UserPreferencesUserDebugModePref: msg.enabled };
        // We use SObject update via REST
        await sfClient.authedFetch(org, `/services/data/v66.0/sobjects/User/${msg.userId}`, {
          method: 'PATCH',
          body: payload,
        });
        sendResponse({ success: true });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true; // async
  }
});
