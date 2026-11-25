import * as storage from './storage.js';
import { dataPath } from './sfClient.js';

/**
 * Finds Salesforce sessions already open in this browser and adds them as orgs.
 * @param {boolean} silent  true for background captures (no toasts, never switches org)
 */
export async function scanAndCaptureActiveSession(silent = false, toastFn = null) {
  let sfCookies = [];
  if (chrome.cookies) {
    const [sidCookies, auraCookies] = await Promise.all([
      chrome.cookies.getAll({ name: 'sid' }),
      chrome.cookies.getAll({ name: '$AuraClientService.token$one:one' }),
    ]);
    const cookies = [...sidCookies, ...auraCookies];
    sfCookies = cookies.filter(
      c => c.domain.endsWith('salesforce.com') || c.domain.endsWith('force.com')
    );
  }

  const localTokens = [];
  if (chrome.tabs && chrome.scripting) {
    const tabs = await chrome.tabs.query({ url: ['*://*.salesforce.com/*', '*://*.force.com/*'] });
    for (const tab of tabs) {
      try {
        const results = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: () => {
            let val = window.localStorage.getItem('$AuraClientService.token$one:one');
            if (!val) return null;
            try {
              if (val.startsWith('"')) val = JSON.parse(val);
            } catch (e) {}
            if (val.startsWith('eyJ')) {
              try {
                const part = val.split('.')[0].replace(/-/g, '+').replace(/_/g, '/');
                const pad = part.length % 4;
                const b64 = pad ? part + '='.repeat(4 - pad) : part;
                const decoded = atob(b64);
                const obj = JSON.parse(decoded);
                if (obj.token) return obj.token;
              } catch (e) {
                try {
                  const part = val.split('.')[0].replace(/-/g, '+').replace(/_/g, '/');
                  const pad = part.length % 4;
                  const b64 = pad ? part + '='.repeat(4 - pad) : part;
                  const decoded = atob(b64);
                  const match = decoded.match(/(00D[a-zA-Z0-9]{12,15}![a-zA-Z0-9_-]+)/);
                  if (match) return match[1];
                } catch (e2) {}
              }
            }
            return val;
          },
        });
        const token = results[0]?.result;
        if (token) {
          const url = new URL(tab.url);
          localTokens.push({ domain: url.hostname, value: token });
        }
      } catch (e) {}
    }
  }

  const allTokens = [
    ...sfCookies.map(c => ({ domain: c.domain.replace(/^\./, ''), value: c.value })),
    ...localTokens,
  ];

  const uniqueTokens = [];
  const seenValues = new Set();
  for (const t of allTokens) {
    if (!seenValues.has(t.value)) {
      seenValues.add(t.value);
      uniqueTokens.push(t);
    }
  }

  if (uniqueTokens.length === 0) {
    if (!silent && toastFn)
      toastFn(
        'No active Salesforce sessions found. Log into a Salesforce org in your browser first.',
        'error'
      );
    return null;
  }

  if (!silent && toastFn) toastFn('Scanning for active sessions...');
  let added = 0;
  let newOrgId = null;

  const limitsPath = await dataPath('/limits/');
  const orgQueryPath = await dataPath(
    `/query/?q=${encodeURIComponent('SELECT Id, Name, IsSandbox, OrganizationType FROM Organization LIMIT 1')}`
  );

  const checkToken = async t => {
    const baseDomain = t.domain.replace(/\.(lightning|file)\.force\.com$/, '.my.salesforce.com');
    const instanceUrl = `https://${baseDomain}`;
    const accessToken = t.value;
    try {
      const res = await fetch(`${instanceUrl}${limitsPath}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (res.ok) return { instanceUrl, baseDomain, accessToken };
    } catch (e) {}
    return null;
  };

  const validSessions = (await Promise.all(uniqueTokens.map(checkToken))).filter(Boolean);

  for (const valid of validSessions) {
    const { instanceUrl, baseDomain, accessToken } = valid;

    // Auto-detect org details. Environment comes from Organization.IsSandbox; the domain
    // is only a fallback (sandbox My Domains contain ".sandbox.").
    let label = baseDomain;
    let username = 'Active Session';
    let env = /\.sandbox\./i.test(baseDomain) ? 'sandbox' : 'production';

    try {
      const orgRes = await fetch(`${instanceUrl}${orgQueryPath}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (orgRes.ok) {
        const orgData = await orgRes.json();
        const first = orgData.records?.[0];
        if (first) {
          label = first.Name || baseDomain;
          env = first.IsSandbox ? 'sandbox' : 'production';
        }
      }

      const userRes = await fetch(`${instanceUrl}/services/oauth2/userinfo`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (userRes.ok) {
        const userData = await userRes.json();
        if (userData.preferred_username || userData.username) {
          username = userData.preferred_username || userData.username;
        }
      }
    } catch (e) {
      console.warn('Failed to auto-detect org metadata during session capture:', e);
    }

    const existingOrg = await storage.findOrgByInstanceUrl(instanceUrl);

    // Never replace an OAuth connection (which can refresh itself) with a short-lived
    // browser session.
    if (existingOrg) {
      let existingTokens = null;
      try {
        existingTokens = await storage.getTokens(existingOrg.id);
      } catch {
        /* vault locked */
      }
      if (existingTokens?.refreshToken) continue;
    }

    const orgId = existingOrg ? existingOrg.id : crypto.randomUUID();
    const org = existingOrg
      ? {
          ...existingOrg,
          label: existingOrg.label || label,
          username: existingOrg.username || username,
          env: existingOrg.env || env,
        }
      : {
          id: orgId,
          label,
          username,
          env,
          group: null,
          tags: ['session'],
          instanceUrl,
          createdAt: Date.now(),
        };
    await storage.saveOrg(org);

    // Captured sessions are kept in session storage only (memory, cleared when the
    // browser closes). They are never written to disk.
    await storage.setEphemeralTokens(orgId, {
      accessToken,
      refreshToken: null,
      instanceUrl,
      identityUrl: null,
      clientId: null,
      loginHost: instanceUrl,
      issuedAt: Date.now(),
    });

    // A background (silent) capture must not switch the org the user is working in;
    // it only picks one if none is active. An explicit capture activates the first org.
    const activeId = await storage.getActiveOrgId();
    if (!activeId || (!silent && !newOrgId && activeId !== orgId)) {
      await storage.setActiveOrgId(orgId);
    }

    added++;
    if (!newOrgId) newOrgId = orgId;
  }

  if (added > 0) {
    if (!silent && toastFn) toastFn(`Captured active session successfully!`, 'success');
    return newOrgId;
  } else {
    if (!silent && toastFn) toastFn('No valid active sessions found.', 'error');
    return null;
  }
}
