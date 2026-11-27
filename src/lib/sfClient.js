// src/lib/sfClient.js
// Thin wrapper around the Salesforce REST + Tooling APIs. Every call goes straight
// from this browser tab to your org's instance URL — there is no intermediary server.

import * as storage from './storage.js';
import { refreshAccessToken } from './oauth.js';

class SfApiError extends Error {
  /**
   * @param {string} message
   * @param {any} details   parsed error body
   * @param {{status?: number, errorCode?: string, fields?: string[]}} [meta]
   */
  constructor(message, details, meta = {}) {
    super(message);
    this.name = 'SfApiError';
    this.details = details;
    this.status = meta.status;
    this.errorCode = meta.errorCode;
    this.fields = meta.fields;
  }
}

/** Thrown when a write is attempted against an org marked read-only. */
class ReadOnlyError extends SfApiError {
  constructor(org) {
    super(
      `${org.label || 'This org'} is read-only in DevToolkit. Turn that off in Orgs → Edit to make changes.`
    );
    this.name = 'ReadOnlyError';
    this.errorCode = 'DEVTOOLKIT_READ_ONLY';
  }
}

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** Writes that don't change org data (query jobs, explain, login bridges). */
function isNonMutatingPost(method, path) {
  if (method !== 'POST') return false;
  return (
    /\/jobs\/query\/?(\?|$)/.test(path) ||
    /\/services\/oauth2\//.test(path) ||
    /\/composite\/graphql/.test(path)
  );
}

/** True if this request can change org data or metadata. */
export function isMutatingRequest(method, path) {
  const m = (method || 'GET').toUpperCase();
  if (/\/executeAnonymous/i.test(path)) return true; // GET, but runs arbitrary Apex
  if (!WRITE_METHODS.has(m)) return false;
  return !isNonMutatingPost(m, path);
}

const sleep = (ms, signal) =>
  new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(t);
        reject(signal.reason || new DOMException('Aborted', 'AbortError'));
      },
      { once: true }
    );
  });

function retryDelay(res, attempt) {
  const ra = res?.headers?.get?.('Retry-After');
  if (ra && !isNaN(Number(ra))) return Math.min(Number(ra) * 1000, 30000);
  return Math.min(500 * 2 ** attempt, 8000) + Math.floor(Math.random() * 250);
}

function summarizeBody(body, rawBody) {
  if (body === undefined || body === null) return undefined;
  if (rawBody) return { bytes: typeof body === 'string' ? body.length : undefined };
  try {
    const s = JSON.stringify(body);
    return s.length > 4000 ? { truncated: true, preview: s.slice(0, 4000) } : body;
  } catch {
    return undefined;
  }
}

/**
 * Authenticated request to the org's instance.
 * - Refreshes an expired OAuth token once (shared across concurrent callers).
 * - Retries transient failures with backoff: network errors and 502/503/504 for reads,
 *   429 for anything (Salesforce didn't process it).
 * - Refuses data-changing requests to orgs marked read-only.
 * - Records every data-changing request in the local audit log.
 * - Pass `signal` (AbortSignal) to cancel, and `credentials: 'include'` for endpoints that
 *   pin a session with cookies (streaming).
 */
async function authedFetch(
  org,
  path,
  {
    method = 'GET',
    body,
    headers = {},
    raw = false,
    rawBody = false,
    signal,
    retries = 3,
    audit,
    mutating: mutatingOverride,
    credentials,
  } = {}
) {
  const upper = method.toUpperCase();
  // Callers that know better (e.g. SOAP retrieve/status calls, which are POSTs that
  // only read) can override the classification.
  const mutating = mutatingOverride ?? isMutatingRequest(upper, path);
  if (mutating && org?.readOnly) throw new ReadOnlyError(org);

  let tokens = await storage.getTokens(org.id);
  if (!tokens) throw new SfApiError('Not connected. Please log in to this org again.');

  const doFetch = accessToken =>
    fetch(`${tokens.instanceUrl}${path}`, {
      method: upper,
      signal,
      ...(credentials ? { credentials } : {}),
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...(body && !rawBody ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: body ? (rawBody ? body : JSON.stringify(body)) : undefined,
    });

  const idempotent = upper === 'GET' || upper === 'HEAD';
  let res;
  let refreshed = false;
  for (let attempt = 0; ; attempt++) {
    try {
      res = await doFetch(tokens.accessToken);
    } catch (err) {
      if (err?.name === 'AbortError' || signal?.aborted) throw err;
      if (idempotent && attempt < retries) {
        await sleep(retryDelay(null, attempt), signal);
        continue;
      }
      throw new SfApiError(`Network error: ${err.message || err}`, null, { status: 0 });
    }

    if (res.status === 401 && tokens.refreshToken && !refreshed) {
      refreshed = true;
      tokens = await refreshTokensOnce(org.id, tokens);
      res = await doFetch(tokens.accessToken);
    }
    const transient = res.status === 429 || (idempotent && [502, 503, 504].includes(res.status));
    if (transient && attempt < retries) {
      await sleep(retryDelay(res, attempt), signal);
      continue;
    }
    break;
  }

  if (res.status === 401) {
    throw new SfApiError(
      tokens.refreshToken
        ? 'Session expired and could not be refreshed. Reconnect this org.'
        : 'Session expired. If this is a captured browser session, recapture it from the Orgs tab.',
      null,
      { status: 401 }
    );
  }

  // `audit: false` lets a caller that writes its own summary entry (e.g. bulk import)
  // skip the per-request entries.
  const record =
    mutating && audit !== false
      ? (ok, status, error) =>
          storage.addAudit({
            orgId: org.id,
            orgLabel: org.label,
            env: org.env,
            method: upper,
            path,
            status,
            ok,
            error,
            body: summarizeBody(body, rawBody),
            ...audit,
          })
      : null;

  if (raw) {
    if (record) record(res.ok, res.status);
    return res;
  }

  if (!res.ok) {
    let details = null;
    let rawText = null;
    try {
      rawText = await res.text();
      details = JSON.parse(rawText);
    } catch {
      /* non-JSON error body */
    }
    const first = Array.isArray(details) ? details[0] : details;
    const msg =
      first?.message ||
      (rawText
        ? `Request failed (${res.status}): ${rawText.substring(0, 160)}`
        : `Request failed (${res.status})`);
    if (record) record(false, res.status, msg);
    throw new SfApiError(msg, details, {
      status: res.status,
      errorCode: first?.errorCode,
      fields: first?.fields,
    });
  }

  if (record) record(true, res.status);
  if (res.status === 204) return null;
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

const refreshInFlight = new Map();

/** Refresh an org's access token. Concurrent 401s share one refresh request. */
function refreshTokensOnce(orgId, tokens) {
  if (refreshInFlight.has(orgId)) return refreshInFlight.get(orgId);
  const p = (async () => {
    const refreshed = await refreshAccessToken({
      loginHost: tokens.loginHost,
      clientId: tokens.clientId,
      refreshToken: tokens.refreshToken,
    });
    const next = {
      ...tokens,
      ...refreshed,
      // Keep the old refresh token unless Salesforce rotated it.
      refreshToken: refreshed.refreshToken || tokens.refreshToken,
      instanceUrl: refreshed.instanceUrl || tokens.instanceUrl,
    };
    await storage.setTokens(orgId, next);
    return next;
  })().finally(() => refreshInFlight.delete(orgId));
  refreshInFlight.set(orgId, p);
  return p;
}

async function settings() {
  return storage.getSettings();
}

/** API version from settings, e.g. "v66.0". Use this instead of hardcoding versions. */
export async function apiVersion() {
  return (await settings()).apiVersion || 'v66.0';
}

/** "/services/data/<version><sub>" using the configured API version. */
export async function dataPath(sub = '/') {
  return `/services/data/${await apiVersion()}${sub}`;
}

// ---------- SOQL / SOSL ----------
export async function query(org, soql, { tooling = false, includeDeleted = false, signal } = {}) {
  const v = (await settings()).apiVersion;
  const isSosl = /^\s*FIND\b/i.test(soql);
  if (isSosl) {
    const res = await authedFetch(
      org,
      `/services/data/${v}/search/?q=${encodeURIComponent(soql)}`,
      { signal }
    );
    return {
      totalSize: res.searchRecords ? res.searchRecords.length : 0,
      done: true,
      records: res.searchRecords || [],
    };
  }
  const endpoint = includeDeleted ? 'queryAll' : 'query';
  const base = tooling
    ? `/services/data/${v}/tooling/${endpoint}`
    : `/services/data/${v}/${endpoint}`;
  return authedFetch(org, `${base}?q=${encodeURIComponent(soql)}`, { signal });
}

export async function queryMore(org, nextRecordsUrl, { signal } = {}) {
  return authedFetch(org, nextRecordsUrl, { signal });
}

export async function queryAll(
  org,
  soql,
  { tooling = false, onPage, maxRecords = 50000, signal } = {}
) {
  let page = await query(org, soql, { tooling, signal });
  let records = page.records.slice();
  if (onPage) onPage(records.length, page.totalSize);
  while (page.nextRecordsUrl && records.length < maxRecords) {
    page = await queryMore(org, page.nextRecordsUrl, { signal });
    records = records.concat(page.records);
    if (onPage) onPage(records.length, page.totalSize);
  }
  return { records, totalSize: page.totalSize };
}

// ---------- Explain Plan ----------
export async function explainQuery(org, soql) {
  const v = (await settings()).apiVersion;
  return authedFetch(org, `/services/data/${v}/query/?explain=${encodeURIComponent(soql)}`);
}

// ---------- Bulk API v2 ----------
export async function createBulkQueryJob(org, soql) {
  const v = (await settings()).apiVersion;
  return authedFetch(org, `/services/data/${v}/jobs/query`, {
    method: 'POST',
    body: {
      operation: 'query',
      query: soql,
    },
  });
}

export async function getBulkQueryJobStatus(org, jobId, { signal } = {}) {
  const v = (await settings()).apiVersion;
  return authedFetch(org, `/services/data/${v}/jobs/query/${jobId}`, { signal });
}

/** Stop a running Bulk API query job on the server. */
export async function abortBulkQueryJob(org, jobId) {
  const v = (await settings()).apiVersion;
  return authedFetch(org, `/services/data/${v}/jobs/query/${jobId}`, {
    method: 'PATCH',
    body: { state: 'Aborted' },
  });
}

/** Stop a Bulk API ingest job on the server. */
export async function abortBulkIngestJob(org, jobId) {
  const v = (await settings()).apiVersion;
  return authedFetch(org, `/services/data/${v}/jobs/ingest/${jobId}/`, {
    method: 'PATCH',
    body: { state: 'Aborted' },
  });
}

/**
 * Downloads ALL results of a Bulk API 2.0 query job as one CSV string.
 * Results are paged: each response carries a `Sforce-Locator` header pointing at the
 * next page, and the literal string "null" when there are no more pages. Every page
 * repeats the CSV header row, so only the first one is kept.
 */
export async function getBulkQueryJobResults(org, jobId, { onPage, signal } = {}) {
  const v = await apiVersion();
  const chunks = [];
  let locator = null;
  let page = 0;
  do {
    const qs = new URLSearchParams({ maxRecords: '50000' });
    if (locator) qs.set('locator', locator);
    const res = await authedFetch(org, `/services/data/${v}/jobs/query/${jobId}/results?${qs}`, {
      raw: true,
      signal,
      headers: { Accept: 'text/csv' },
    });
    if (!res.ok)
      throw new Error(`Failed to fetch bulk results (page ${page + 1}, HTTP ${res.status})`);
    let text = await res.text();
    if (page > 0) {
      const nl = text.indexOf('\n');
      text = nl === -1 ? '' : text.slice(nl + 1);
    }
    if (text) {
      if (chunks.length && !/\n$/.test(chunks[chunks.length - 1])) chunks.push('\n');
      chunks.push(text);
    }
    locator = res.headers.get('Sforce-Locator');
    page++;
    if (onPage) onPage(page, Number(res.headers.get('Sforce-NumberOfRecords')) || 0);
  } while (locator && locator !== 'null');
  return chunks.join('');
}

export async function createBulkIngestJob(org, object, operation, externalIdFieldName = null) {
  const v = (await settings()).apiVersion;
  const body = {
    object,
    operation,
    contentType: 'CSV',
    lineEnding: 'CRLF',
  };
  if (externalIdFieldName && operation === 'upsert') {
    body.externalIdFieldName = externalIdFieldName;
  }
  return authedFetch(org, `/services/data/${v}/jobs/ingest/`, {
    method: 'POST',
    body,
    audit: false,
  });
}

export async function uploadBulkIngestData(org, jobId, csvData) {
  const v = (await settings()).apiVersion;
  const res = await authedFetch(org, `/services/data/${v}/jobs/ingest/${jobId}/batches`, {
    method: 'PUT',
    raw: true,
    rawBody: true,
    audit: false,
    headers: {
      'Content-Type': 'text/csv; charset=UTF-8',
      Accept: 'application/json',
    },
    body: csvData,
  });
  if (!res.ok) {
    let err = '';
    try {
      err = await res.text();
    } catch (e) {}
    throw new Error(`Failed to upload bulk data: ${err}`);
  }
  return true;
}

export async function closeBulkIngestJob(org, jobId) {
  const v = (await settings()).apiVersion;
  return authedFetch(org, `/services/data/${v}/jobs/ingest/${jobId}/`, {
    method: 'PATCH',
    body: { state: 'UploadComplete' },
    audit: false,
  });
}

export async function getBulkIngestJobStatus(org, jobId) {
  const v = (await settings()).apiVersion;
  return authedFetch(org, `/services/data/${v}/jobs/ingest/${jobId}/`);
}

export async function getBulkIngestJobSuccessfulResults(org, jobId) {
  const v = (await settings()).apiVersion;
  const res = await authedFetch(
    org,
    `/services/data/${v}/jobs/ingest/${jobId}/successfulResults/`,
    {
      raw: true,
      headers: { Accept: 'text/csv' },
    }
  );
  if (!res.ok) throw new Error('Failed to fetch successful results');
  return res.text();
}

export async function getBulkIngestJobFailedResults(org, jobId) {
  const v = (await settings()).apiVersion;
  const res = await authedFetch(org, `/services/data/${v}/jobs/ingest/${jobId}/failedResults/`, {
    raw: true,
    headers: { Accept: 'text/csv' },
  });
  if (!res.ok) throw new Error('Failed to fetch failed results');
  return res.text();
}

export async function getBulkIngestJobUnprocessedRecords(org, jobId) {
  const v = (await settings()).apiVersion;
  const res = await authedFetch(
    org,
    `/services/data/${v}/jobs/ingest/${jobId}/unprocessedrecords/`,
    {
      raw: true,
      headers: { Accept: 'text/csv' },
    }
  );
  if (!res.ok) throw new Error('Failed to fetch unprocessed records');
  return res.text();
}

// ---------- Metadata / describe ----------
export async function describeGlobal(org) {
  const v = (await settings()).apiVersion;
  return authedFetch(org, `/services/data/${v}/sobjects/`);
}

export async function describeSObject(org, sobjectName) {
  const v = (await settings()).apiVersion;
  return authedFetch(org, `/services/data/${v}/sobjects/${sobjectName}/describe/`);
}

// ---------- Data Editing ----------
export async function updateRecord(org, objectName, id, data) {
  const v = (await settings()).apiVersion;
  return authedFetch(org, `/services/data/${v}/sobjects/${objectName}/${id}`, {
    method: 'PATCH',
    body: data,
  });
}

const COLLECTION_SIZE = 200;
const chunk = (arr, n) => {
  const out = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
};
const collectionResult = (id, r = {}) => ({
  id,
  success: !!r.success,
  error: r.success ? undefined : (r.errors || []).map(e => e.message).join('; ') || 'Failed',
});

/**
 * Update many records with the sObject Collections API (200 per request).
 * @param {{id: string, fields: object, before?: object}[]} changes
 * @returns {Promise<{id: string, success: boolean, error?: string}[]>}
 */
export async function updateRecords(org, objectName, changes, { audit } = {}) {
  const v = await apiVersion();
  const results = [];
  for (const group of chunk(changes, COLLECTION_SIZE)) {
    const res = await authedFetch(org, `/services/data/${v}/composite/sobjects`, {
      method: 'PATCH',
      body: {
        allOrNone: false,
        records: group.map(c => ({ attributes: { type: objectName }, id: c.id, ...c.fields })),
      },
      audit: {
        kind: 'update',
        objectName,
        changes: group.map(c => ({ id: c.id, before: c.before, after: c.fields })),
        ...audit,
      },
    });
    group.forEach((c, i) => results.push(collectionResult(c.id, res?.[i])));
  }
  return results;
}

/** Delete many records with the sObject Collections API (200 per request). */
export async function deleteRecords(org, ids, { audit } = {}) {
  const v = await apiVersion();
  const results = [];
  for (const group of chunk(ids, COLLECTION_SIZE)) {
    const res = await authedFetch(
      org,
      `/services/data/${v}/composite/sobjects?allOrNone=false&ids=${group.map(encodeURIComponent).join(',')}`,
      { method: 'DELETE', audit: { kind: 'delete', ids: group, ...audit } }
    );
    group.forEach((id, i) => results.push(collectionResult(id, res?.[i])));
  }
  return results;
}

export async function deleteRecord(org, objectName, id) {
  const v = (await settings()).apiVersion;
  return authedFetch(org, `/services/data/${v}/sobjects/${objectName}/${id}`, {
    method: 'DELETE',
  });
}

// ---------- Org housekeeping ----------
export async function getLimits(org) {
  const v = (await settings()).apiVersion;
  return authedFetch(org, `/services/data/${v}/limits/`);
}

export async function getApiVersions(org) {
  return authedFetch(org, `/services/data/`);
}

export async function whoAmI(org) {
  const tokens = await storage.getTokens(org.id);
  if (!tokens?.identityUrl) return null;
  return authedFetch(org, tokens.identityUrl.replace(tokens.instanceUrl, ''));
}

export { SfApiError, ReadOnlyError, authedFetch };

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

  const vNum = (await apiVersion()).replace(/^v/, '');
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

// ---------- Tooling / Metadata API ----------
export async function executeToolingQuery(org, soql) {
  const v = (await settings()).apiVersion;
  const q = encodeURIComponent(soql);
  return authedFetch(org, `/services/data/${v}/tooling/query/?q=${q}`);
}

export const METADATA_TYPES = [
  // Objects & Data
  { type: 'CustomObject', label: 'Objects', group: 'Data Model', query: null },
  {
    type: 'CustomField',
    label: 'Custom Fields',
    group: 'Data Model',
    query: 'SELECT Id, DeveloperName, NamespacePrefix, TableEnumOrId FROM CustomField',
  },
  {
    type: 'CustomMetadata',
    label: 'Custom Metadata',
    group: 'Data Model',
    query: null /* handled via sobjects describe */,
  },

  // Code
  {
    type: 'ApexClass',
    label: 'Apex Classes',
    group: 'Code',
    query:
      "SELECT Id, Name, NamespacePrefix, CreatedDate, LastModifiedDate FROM ApexClass WHERE ManageableState = 'unmanaged'",
  },
  {
    type: 'ApexTrigger',
    label: 'Apex Triggers',
    group: 'Code',
    query:
      "SELECT Id, Name, NamespacePrefix, CreatedDate FROM ApexTrigger WHERE ManageableState = 'unmanaged'",
  },
  {
    type: 'ApexPage',
    label: 'Visualforce Pages',
    group: 'Code',
    query: "SELECT Id, Name, NamespacePrefix FROM ApexPage WHERE ManageableState = 'unmanaged'",
  },
  {
    type: 'ApexComponent',
    label: 'Visualforce Components',
    group: 'Code',
    query:
      "SELECT Id, Name, NamespacePrefix FROM ApexComponent WHERE ManageableState = 'unmanaged'",
  },
  {
    type: 'LightningComponentBundle',
    label: 'LWC (Lightning Web Components)',
    group: 'Code',
    query:
      "SELECT Id, DeveloperName, NamespacePrefix FROM LightningComponentBundle WHERE ManageableState = 'unmanaged'",
  },
  {
    type: 'AuraDefinitionBundle',
    label: 'Aura Components',
    group: 'Code',
    query:
      "SELECT Id, DeveloperName, NamespacePrefix FROM AuraDefinitionBundle WHERE ManageableState = 'unmanaged'",
  },

  // Automation
  {
    type: 'Flow',
    label: 'Flows',
    group: 'Automation',
    query: 'SELECT Id, DeveloperName, NamespacePrefix FROM FlowDefinition',
  },
  {
    type: 'ValidationRule',
    label: 'Validation Rules',
    group: 'Automation',
    query: 'SELECT Id, ValidationName, EntityDefinitionId FROM ValidationRule',
  },

  // UI
  {
    type: 'FlexiPage',
    label: 'Lightning Pages',
    group: 'UI',
    query:
      "SELECT Id, DeveloperName, NamespacePrefix FROM FlexiPage WHERE ManageableState = 'unmanaged'",
  },
  {
    type: 'Layout',
    label: 'Page Layouts',
    group: 'UI',
    query:
      "SELECT Id, Name, NamespacePrefix, TableEnumOrId FROM Layout WHERE ManageableState = 'unmanaged'",
  },
  { type: 'CustomTab', label: 'Custom Tabs', group: 'UI', query: null }, // Handled via global describe or custom query
  { type: 'CustomApplication', label: 'Apps', group: 'UI', query: null },

  // Config
  { type: 'Profile', label: 'Profiles', group: 'Security', query: 'SELECT Id, Name FROM Profile' },
  {
    type: 'PermissionSet',
    label: 'Permission Sets',
    group: 'Security',
    query: 'SELECT Id, Name, NamespacePrefix FROM PermissionSet WHERE IsOwnedByProfile = false',
  },
  {
    type: 'CustomLabel',
    label: 'Custom Labels',
    group: 'Config',
    query:
      "SELECT Id, Name, NamespacePrefix FROM ExternalString WHERE ManageableState = 'unmanaged'",
  },
  {
    type: 'StaticResource',
    label: 'Static Resources',
    group: 'Config',
    query:
      "SELECT Id, Name, NamespacePrefix FROM StaticResource WHERE ManageableState = 'unmanaged'",
  },
  {
    type: 'EmailTemplate',
    label: 'Email Templates',
    group: 'Config',
    query: 'SELECT Id, Name, NamespacePrefix FROM EmailTemplate',
  },
];

export async function listMetadataItems(org, typeDef) {
  if (typeDef.query) {
    const res = await executeToolingQuery(org, typeDef.query);
    return res.records.map(r => ({
      id: r.Id,
      name: r.DeveloperName || r.Name || r.ValidationName,
      namespace: r.NamespacePrefix || null,
      parent: r.TableEnumOrId || r.EntityDefinitionId || null,
      createdDate: r.CreatedDate,
      lastModifiedDate: r.LastModifiedDate,
    }));
  } else if (typeDef.type === 'CustomObject' || typeDef.type === 'CustomMetadata') {
    // Handled by global describe in the UI level usually, but we can do it here:
    const data = await describeGlobal(org);
    const items = [];
    for (const obj of data.sobjects) {
      if (typeDef.type === 'CustomObject' && obj.custom && !obj.name.endsWith('__mdt')) {
        items.push({ id: obj.name, name: obj.name, label: obj.label });
      } else if (typeDef.type === 'CustomMetadata' && obj.name.endsWith('__mdt')) {
        items.push({ id: obj.name, name: obj.name, label: obj.label });
      } else if (typeDef.type === 'CustomObject' && !obj.custom) {
        // Standard objects
        items.push({ id: obj.name, name: obj.name, label: obj.label, isStandard: true });
      }
    }
    return items;
  }
  return [];
}
