// src/background.js
// The service worker handles onboarding, one-time security migrations, and the small
// set of requests made from Salesforce pages (content script). Those requests always act
// on the org of the tab they come from, never on whichever org happens to be selected
// in the DevToolkit app.

import * as storage from './lib/storage.js';
import * as sfClient from './lib/sfClient.js';
import { coerceFieldValue, isEditableField } from './lib/fieldValues.js';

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

// Describes are stable for a session; cache them per org + object in the worker.
const describeCache = new Map();
async function describeFor(sess, sObjectType) {
  const key = `${sess.instanceUrl}|${sObjectType}`;
  if (!describeCache.has(key)) {
    const v = await sfClient.apiVersion();
    describeCache.set(
      key,
      api(sess, `/services/data/${v}/sobjects/${encodeURIComponent(sObjectType)}/describe/`).catch(
        e => {
          describeCache.delete(key);
          throw e;
        }
      )
    );
  }
  return describeCache.get(key);
}

const isObjectName = n => typeof n === 'string' && /^[A-Za-z][A-Za-z0-9_]*$/.test(n);

/** Wraps an async handler so it always answers the content script. */
function respond(sendResponse, fn) {
  fn()
    .then(data => sendResponse({ success: true, ...data }))
    .catch(err => sendResponse({ success: false, error: err.message }));
  return true;
}

// Objects for the in-page command palette, cached per org for the worker's lifetime.
const paletteObjects = new Map();
/** Strip quotes, backslashes and LIKE wildcards from a type-ahead term. */
const likeTerm = q =>
  String(q || '')
    .replace(/[%_\\'"]/g, '')
    .trim()
    .slice(0, 80);

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // In-page command palette: objects, recent records and the current object's fields.
  if (msg.action === 'paletteInit') {
    return respond(sendResponse, async () => {
      const sess = await sessionForTab(sender.tab?.url);
      const v = await sfClient.apiVersion();
      const key = sess.instanceUrl;
      if (!paletteObjects.has(key)) {
        paletteObjects.set(
          key,
          api(sess, `/services/data/${v}/sobjects/`)
            .then(r =>
              (r.sobjects || [])
                .filter(o => o.queryable && o.layoutable !== false)
                .map(o => ({ name: o.name, label: o.label, custom: o.custom }))
            )
            .catch(e => {
              paletteObjects.delete(key);
              throw e;
            })
        );
      }
      const [objects, recent, describe] = await Promise.all([
        paletteObjects.get(key),
        api(sess, `/services/data/${v}/recent/?limit=20`).catch(() => []),
        isObjectName(msg.sObjectType) ? describeFor(sess, msg.sObjectType).catch(() => null) : null,
      ]);
      return {
        objects,
        recent: (recent || []).map(r => ({ type: r.attributes?.type, id: r.Id, name: r.Name })),
        fields: describe
          ? describe.fields.map(f => ({ name: f.name, label: f.label, type: f.type }))
          : [],
      };
    });
  }

  // In-page command palette type-ahead: Apex classes, flows and users.
  if (msg.action === 'paletteSearch') {
    return respond(sendResponse, async () => {
      const term = likeTerm(msg.query);
      if (term.length < 2) return { apex: [], flows: [], users: [] };
      const sess = await sessionForTab(sender.tab?.url);
      const v = await sfClient.apiVersion();
      const q = (soql, tooling) =>
        api(
          sess,
          `/services/data/${v}${tooling ? '/tooling' : ''}/query?q=${encodeURIComponent(soql)}`
        )
          .then(r => r.records || [])
          .catch(() => []);
      const [apex, flows, users] = await Promise.all([
        q(`SELECT Id, Name FROM ApexClass WHERE Name LIKE '%${term}%' ORDER BY Name LIMIT 8`, true),
        q(
          `SELECT ApiName, Label, LatestVersionId FROM FlowDefinitionView WHERE Label LIKE '%${term}%' OR ApiName LIKE '%${term}%' LIMIT 8`
        ),
        q(
          `SELECT Id, Name, Username FROM User WHERE Name LIKE '%${term}%' OR Username LIKE '%${term}%' ORDER BY Name LIMIT 8`
        ),
      ]);
      return {
        apex: apex.map(r => ({ id: r.Id, name: r.Name })),
        flows: flows.map(r => ({ name: r.ApiName, label: r.Label, versionId: r.LatestVersionId })),
        users: users.map(r => ({ id: r.Id, name: r.Name, username: r.Username })),
      };
    });
  }

  // Every field of the record shown in the tab, with labels and types.
  if (msg.action === 'getRecordData') {
    return respond(sendResponse, async () => {
      if (!isObjectName(msg.sObjectType) || !isValidSfId(msg.id))
        throw new Error('Bad record reference.');
      const sess = await sessionForTab(sender.tab?.url);
      const v = await sfClient.apiVersion();
      const [describe, record] = await Promise.all([
        describeFor(sess, msg.sObjectType),
        api(sess, `/services/data/${v}/sobjects/${msg.sObjectType}/${msg.id}`),
      ]);
      const fields = describe.fields
        .map(f => ({
          name: f.name,
          label: f.label,
          type: f.type,
          editable: isEditableField(f),
          referenceTo: f.referenceTo,
          value: record[f.name] ?? null,
        }))
        .sort((a, b) => a.label.localeCompare(b.label));
      return {
        fields,
        objectLabel: describe.label,
        org: {
          name: sess.savedOrg?.label,
          env: sess.savedOrg?.env,
          readOnly: !!sess.savedOrg?.readOnly,
        },
      };
    });
  }

  // Inline edit from the record panel. The content script confirms for production.
  if (msg.action === 'updateRecordField') {
    return respond(sendResponse, async () => {
      if (!isObjectName(msg.sObjectType) || !isValidSfId(msg.id) || !isObjectName(msg.field))
        throw new Error('Bad record reference.');
      const sess = await sessionForTab(sender.tab?.url);
      if (sess.savedOrg?.readOnly)
        throw new Error(`${sess.savedOrg.label} is read-only in DevToolkit.`);
      const describe = await describeFor(sess, msg.sObjectType);
      const field = describe.fields.find(f => f.name === msg.field);
      if (!isEditableField(field)) throw new Error(`${msg.field} can't be edited.`);
      const value = coerceFieldValue(field, msg.value);
      const v = await sfClient.apiVersion();
      const path = `/services/data/${v}/sobjects/${msg.sObjectType}/${msg.id}`;
      let ok = true;
      let error;
      try {
        await api(sess, path, { method: 'PATCH', body: { [msg.field]: value } });
      } catch (e) {
        ok = false;
        error = e.message;
      }
      storage
        .addAudit({
          orgId: sess.savedOrg?.id || sess.instanceUrl,
          orgLabel: sess.savedOrg?.label || new URL(sess.instanceUrl).hostname,
          env: sess.savedOrg?.env,
          method: 'PATCH',
          path,
          ok,
          error,
          status: ok ? 204 : 400,
          kind: 'update',
          objectName: msg.sObjectType,
          source: 'record-panel',
          changes: [
            {
              id: msg.id,
              before: { [msg.field]: msg.before ?? null },
              after: { [msg.field]: value },
            },
          ],
        })
        .catch(() => {});
      if (!ok) throw new Error(error);
      return { value };
    });
  }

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
        if (sess.savedOrg?.readOnly) {
          throw new Error(`${sess.savedOrg.label} is read-only in DevToolkit.`);
        }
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
