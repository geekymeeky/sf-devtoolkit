import * as storage from './storage.js';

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

  const checkToken = async t => {
    const baseDomain = t.domain.replace(/\.(lightning|file)\.force\.com$/, '.my.salesforce.com');
    const instanceUrl = `https://${baseDomain}`;
    const accessToken = t.value;
    try {
      const res = await fetch(`${instanceUrl}/services/data/v66.0/limits/`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (res.ok) return { instanceUrl, baseDomain, accessToken };
    } catch (e) {}
    return null;
  };

  const validSessions = (await Promise.all(uniqueTokens.map(checkToken))).filter(Boolean);

  for (const valid of validSessions) {
    const { instanceUrl, baseDomain, accessToken } = valid;

    // Auto-detect org details
    let label = baseDomain;
    let username = 'Active Session';
    let env =
      baseDomain.includes('sandbox') || baseDomain.includes('cs') || baseDomain.includes('test')
        ? 'sandbox'
        : 'production';

    try {
      // Query Organization details
      const orgRes = await fetch(
        `${instanceUrl}/services/data/v66.0/query/?q=${encodeURIComponent('SELECT Id, Name, IsSandbox, OrganizationType FROM Organization LIMIT 1')}`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
        }
      );
      if (orgRes.ok) {
        const orgData = await orgRes.json();
        const first = orgData.records?.[0];
        if (first) {
          label = first.Name || baseDomain;
          if (first.IsSandbox) env = 'sandbox';
          else if (first.OrganizationType === 'Developer Edition') env = 'production';
        }
      }

      // Query User info for username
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

    const existingOrg = Object.values(await storage.getOrgs()).find(
      o => o.instanceUrl === instanceUrl
    );
    const orgId = existingOrg ? existingOrg.id : Math.random().toString(36).slice(2);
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

    const tokenObj = {
      accessToken,
      refreshToken: null,
      instanceUrl,
      identityUrl: null,
      clientId: null,
      loginHost: instanceUrl,
      issuedAt: Date.now(),
    };

    if (await storage.isLocked()) {
      await storage.setEphemeralTokens(orgId, tokenObj);
    } else {
      await storage.setTokens(orgId, tokenObj);
    }

    const existing = await storage.getActiveOrgId();
    if (!existing || existing !== orgId) {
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
