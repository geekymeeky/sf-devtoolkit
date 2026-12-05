// Signing in: SOAP username/password login, and opening an org in the browser through
// frontdoor.jsp with a fresh session.
import * as storage from '../storage.js';
import { authedFetch, apiVersion } from '../sfClient.js';

function xmlEscape(v) {
  return String(v ?? '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]
  );
}

function xmlUnescape(v) {
  return String(v ?? '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

export async function loginWithSoap(orgId, username, password, securityToken) {
  const orgs = await storage.getOrgs();
  const org = orgs[orgId];
  if (!org) throw new Error('Org not found');

  const vNum = (await apiVersion()).replace(/^v/, ''); // before login: no org call possible
  const endpoint = `${org.instanceUrl}/services/Soap/u/${vNum}`;
  const body = `<?xml version="1.0" encoding="utf-8" ?>
<env:Envelope xmlns:xsd="http://www.w3.org/2001/XMLSchema"
    xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
    xmlns:env="http://schemas.xmlsoap.org/soap/envelope/">
  <env:Body>
    <n1:login xmlns:n1="urn:partner.soap.sforce.com">
      <n1:username>${xmlEscape(username)}</n1:username>
      <n1:password>${xmlEscape(String(password ?? '') + String(securityToken ?? ''))}</n1:password>
    </n1:login>
  </env:Body>
</env:Envelope>`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/xml; charset=UTF-8',
      SOAPAction: 'login',
    },
    body,
  });

  const text = await response.text();

  if (!response.ok || text.includes('<faultcode>')) {
    const faultstringMatch = text.match(/<faultstring>([\s\S]*?)<\/faultstring>/);
    throw new Error(faultstringMatch ? xmlUnescape(faultstringMatch[1]) : 'SOAP login failed');
  }

  const sessionIdMatch = text.match(/<sessionId>(.*?)<\/sessionId>/);
  const serverUrlMatch = text.match(/<serverUrl>(.*?)<\/serverUrl>/);

  if (!sessionIdMatch || !serverUrlMatch) {
    throw new Error('Failed to parse SOAP login response');
  }

  const accessToken = sessionIdMatch[1];
  const newInstanceUrl = new URL(xmlUnescape(serverUrlMatch[1])).origin;

  const existingTokens = (await storage.getTokens(orgId)) || {};
  await storage.setTokens(orgId, {
    ...existingTokens,
    accessToken,
    instanceUrl: newInstanceUrl,
    issuedAt: Date.now(),
  });

  if (org.instanceUrl !== newInstanceUrl) {
    await storage.saveOrg({ ...org, instanceUrl: newInstanceUrl });
  }

  return { accessToken, instanceUrl: newInstanceUrl };
}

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
 * 2. Otherwise, if credentials are saved in the encrypted vault, log in via SOAP.
 * 3. Otherwise, open the org's login page so the user can sign in normally.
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
    const creds = await storage.getCredentials(orgId).catch(() => null);
    if (creds?.username && creds?.password) {
      try {
        session = await loginWithSoap(orgId, creds.username, creds.password, creds.securityToken);
      } catch (soapErr) {
        console.warn('SOAP login failed:', soapErr.message);
      }
    }
  }

  if (!session) {
    await openUrl(loginPageFor(org, tokens), incognito);
    return 'login-page';
  }

  await openUrl(await buildFrontdoorUrl(session.instanceUrl, session.accessToken), incognito);
  return 'frontdoor';
}
