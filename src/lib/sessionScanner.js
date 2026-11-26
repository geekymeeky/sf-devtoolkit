import * as storage from './storage.js';
import { dataPath } from './sfClient.js';
import { mapLimit } from './concurrency.js';

// Every browser call and request below has a deadline. One unresponsive tab or host
// (a frozen/discarded tab, a page still loading, a slow org) must never stall the scan,
// and the app waits for the scan before it finishes loading.
const TAB_TIMEOUT_MS = 2000;
const FETCH_TIMEOUT_MS = 6000;
const HOST_CONCURRENCY = 6;

function withTimeout(promise, ms) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('timeout')), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

/** GETs a Salesforce JSON endpoint: parsed body, or null if the token was refused. */
async function fetchJson(url, accessToken) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: ctrl.signal,
    });
    // A login page (HTML, maybe after a redirect) is not a working session.
    if (!res.ok || !/json/i.test(res.headers.get('content-type') || '')) return null;
    return await res.json(); // still under the same deadline
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Maps a Salesforce UI host to its API-capable My Domain host, or null if it has none.
 * Each logged-in org leaves `sid` cookies on several hosts (Visualforce, content, sites,
 * login); only the ones that can serve the REST API are worth probing.
 */
function apiHostFor(hostname) {
  const host = hostname
    .replace(/^\./, '')
    .toLowerCase()
    .replace(/\.(lightning|file)\.force\.com$/, '.my.salesforce.com')
    .replace(/\.my\.salesforce-setup\.com$/, '.my.salesforce.com');
  if (!host.endsWith('.salesforce.com')) return null;
  if (/^(login|test)\.salesforce\.com$/.test(host)) return null;
  return host;
}

/** Reads the Lightning session token from a tab's localStorage. Runs in the page. */
function readTabToken() {
  let val = window.localStorage.getItem('$AuraClientService.token$one:one');
  if (!val) return null;
  try {
    if (val.startsWith('"')) val = JSON.parse(val);
  } catch (e) {}
  if (val.startsWith('eyJ')) {
    try {
      const part = val.split('.')[0].replace(/-/g, '+').replace(/_/g, '/');
      const pad = part.length % 4;
      const decoded = atob(pad ? part + '='.repeat(4 - pad) : part);
      try {
        const obj = JSON.parse(decoded);
        if (obj.token) return obj.token;
      } catch (e) {
        const match = decoded.match(/(00D[a-zA-Z0-9]{12,15}![a-zA-Z0-9_-]+)/);
        if (match) return match[1];
      }
    } catch (e) {}
  }
  return val;
}

/**
 * Finds Salesforce sessions already open in this browser and adds them as orgs.
 * @param {boolean} silent  true for background captures (no toasts, never switches org)
 */
export async function scanAndCaptureActiveSession(silent = false, toastFn = null) {
  let sfCookies = [];
  if (chrome.cookies) {
    const [sidCookies, auraCookies] = await Promise.all([
      chrome.cookies.getAll({ name: 'sid' }).catch(() => []),
      chrome.cookies.getAll({ name: '$AuraClientService.token$one:one' }).catch(() => []),
    ]);
    sfCookies = [...sidCookies, ...auraCookies];
  }

  const localTokens = [];
  if (chrome.tabs && chrome.scripting) {
    let tabs = [];
    try {
      tabs = await chrome.tabs.query({ url: ['*://*.salesforce.com/*', '*://*.force.com/*'] });
    } catch {
      /* no tabs permission or query failed */
    }
    // Discarded tabs have no page to run in; executeScript on them can hang or throw.
    const live = tabs.filter(t => !t.discarded && t.id != null && t.url);
    await Promise.all(
      live.map(async tab => {
        try {
          const results = await withTimeout(
            chrome.scripting.executeScript({ target: { tabId: tab.id }, func: readTabToken }),
            TAB_TIMEOUT_MS
          );
          const token = results?.[0]?.result;
          if (token) localTokens.push({ domain: new URL(tab.url).hostname, value: token });
        } catch {
          /* tab not scriptable, frozen, or too slow */
        }
      })
    );
  }

  // One entry per API host, holding every distinct token seen for it.
  const byHost = new Map();
  for (const t of [...sfCookies, ...localTokens]) {
    const host = t.domain && apiHostFor(t.domain);
    if (!host || !t.value) continue;
    if (!byHost.has(host)) byHost.set(host, []);
    const list = byHost.get(host);
    if (!list.includes(t.value)) list.push(t.value);
  }

  if (byHost.size === 0) {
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

  // Per org host: use the first token that works, then read the org's name and user.
  const probeHost = async ([baseDomain, tokens]) => {
    const instanceUrl = `https://${baseDomain}`;
    let accessToken = null;
    for (const candidate of tokens) {
      try {
        if (await fetchJson(`${instanceUrl}${limitsPath}`, candidate)) {
          accessToken = candidate;
          break;
        }
      } catch {
        /* network error or timeout: try the next token */
      }
    }
    if (!accessToken) return null;

    // Environment comes from Organization.IsSandbox; the domain is only a fallback
    // (sandbox My Domains contain ".sandbox.").
    let label = baseDomain;
    let username = 'Active Session';
    let env = /\.sandbox\./i.test(baseDomain) ? 'sandbox' : 'production';

    const [orgRes, userRes] = await Promise.allSettled([
      fetchJson(`${instanceUrl}${orgQueryPath}`, accessToken),
      fetchJson(`${instanceUrl}/services/oauth2/userinfo`, accessToken),
    ]);
    const first = orgRes.status === 'fulfilled' ? orgRes.value?.records?.[0] : null;
    if (first) {
      label = first.Name || baseDomain;
      env = first.IsSandbox ? 'sandbox' : 'production';
    }
    const userData = userRes.status === 'fulfilled' ? userRes.value : null;
    if (userData?.preferred_username || userData?.username) {
      username = userData.preferred_username || userData.username;
    }
    return { instanceUrl, accessToken, label, username, env };
  };

  const validSessions = (await mapLimit([...byHost], HOST_CONCURRENCY, probeHost))
    .map(r => (r.ok ? r.value : null))
    .filter(Boolean);

  for (const valid of validSessions) {
    const { instanceUrl, accessToken, label, username, env } = valid;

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
