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
  recordUsage(org.id, res);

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

export const DEFAULT_API_VERSION = 'v66.0';

/** "v66.0" → 66. Unparseable → NaN. */
const versionNumber = v => Number(String(v || '').replace(/^v/i, ''));

/**
 * Picks the version to use for an org: the newest the org supports, capped at the
 * app's configured version (the newest DevToolkit is tested against). Older orgs, such
 * as a sandbox still on the previous release, get their own latest instead of 404s.
 * @param {{version: string}[]} versions  body of GET /services/data
 * @param {string} ceiling  e.g. "v66.0"
 */
export function pickApiVersion(versions, ceiling = DEFAULT_API_VERSION) {
  const max = versionNumber(ceiling);
  const supported = (Array.isArray(versions) ? versions : [])
    .map(v => versionNumber(v?.version))
    .filter(n => Number.isFinite(n) && n > 0 && (!Number.isFinite(max) || n <= max));
  if (!supported.length) return ceiling;
  return `v${Math.max(...supported).toFixed(1)}`;
}

const detectedVersions = new Map(); // orgId -> Promise<string>

/** Forget detected versions (tests, or after the setting changes). */
export function resetApiVersionCache() {
  detectedVersions.clear();
}

/**
 * API version for an org, e.g. "v66.0". With no org, or when Settings pins the version,
 * this is the configured version. Otherwise it is detected once per org per session from
 * `/services/data` (one cheap call) and capped at the configured version.
 * Use this instead of hardcoding versions.
 */
export async function apiVersion(org) {
  const s = await settings();
  const configured = s.apiVersion || DEFAULT_API_VERSION;
  if (!org?.id || s.apiVersionPinned) return configured;
  if (org.apiVersion && versionNumber(org.apiVersion) <= versionNumber(configured)) {
    return org.apiVersion;
  }
  const key = `${org.id}|${configured}`;
  if (!detectedVersions.has(key)) {
    detectedVersions.set(
      key,
      authedFetch(org, '/services/data/', { retries: 1 })
        .then(list => {
          const v = pickApiVersion(list, configured);
          // Remember it on the saved org, so later sessions skip the lookup.
          storage.patchOrg?.(org.id, { apiVersion: v })?.catch?.(() => {});
          return v;
        })
        .catch(() => {
          detectedVersions.delete(key); // try again next time
          return configured;
        })
    );
  }
  return detectedVersions.get(key);
}

/** "/services/data/<version><sub>" using the org's API version. */
export async function dataPath(sub = '/', org) {
  return `/services/data/${await apiVersion(org)}${sub}`;
}

// ---------- API usage meter ----------
// Salesforce reports the org's daily API usage on every REST response in the
// `Sforce-Limit-Info` header ("api-usage=25/15000"). We keep the latest value per org
// and count the calls this extension made today, so the UI can show both.
const usage = new Map(); // orgId -> { used, max, mine, day, updatedAt }
const usageListeners = new Set();
const today = () => new Date().toISOString().slice(0, 10);

/** Parse "api-usage=25/15000" (other entries may follow, comma-separated). */
export function parseLimitInfo(header) {
  const m = /(?:^|[\s,])api-usage=(\d+)\/(\d+)/.exec(header || '');
  return m ? { used: Number(m[1]), max: Number(m[2]) } : null;
}

function recordUsage(orgId, res) {
  if (!orgId) return;
  const day = today();
  const prev = usage.get(orgId);
  const next = prev && prev.day === day ? { ...prev } : { used: null, max: null, mine: 0, day };
  next.mine += 1;
  const info = parseLimitInfo(res?.headers?.get?.('Sforce-Limit-Info'));
  if (info) Object.assign(next, info);
  next.updatedAt = Date.now();
  usage.set(orgId, next);
  usageListeners.forEach(fn => {
    try {
      fn(orgId, next);
    } catch {
      /* listener errors must not break requests */
    }
  });
}

/** Latest known API usage for an org: { used, max, mine, day } or null. */
export function getApiUsage(orgId) {
  const u = usage.get(orgId);
  return u && u.day === today() ? u : null;
}

/** Subscribe to usage updates. Returns an unsubscribe function. */
export function onApiUsage(fn) {
  usageListeners.add(fn);
  return () => usageListeners.delete(fn);
}

/**
 * Would spending `calls` more API calls take this org past `share` (default 1%) of its
 * daily limit? Unknown limits count as "no" (we can't tell).
 */
export function exceedsApiBudget(orgId, calls, share = 0.01) {
  const u = getApiUsage(orgId);
  if (!u?.max) return false;
  return calls > u.max * share;
}

// ---------- SOQL / SOSL ----------
export async function query(org, soql, { tooling = false, includeDeleted = false, signal } = {}) {
  const v = await apiVersion(org);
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
  const v = await apiVersion(org);
  return authedFetch(org, `/services/data/${v}/query/?explain=${encodeURIComponent(soql)}`);
}

// ---------- Metadata / describe ----------
export async function describeGlobal(org) {
  const v = await apiVersion(org);
  return authedFetch(org, `/services/data/${v}/sobjects/`);
}

const describesInFlight = new Map(); // "orgId|name" -> Promise

/** Describe an object. Concurrent requests for the same org + object share one call. */
export async function describeSObject(org, sobjectName) {
  const key = `${org?.id}|${String(sobjectName).toLowerCase()}`;
  if (describesInFlight.has(key)) return describesInFlight.get(key);
  const p = (async () => {
    const v = await apiVersion(org);
    return authedFetch(org, `/services/data/${v}/sobjects/${sobjectName}/describe/`);
  })().finally(() => describesInFlight.delete(key));
  describesInFlight.set(key, p);
  return p;
}

// ---------- Data Editing ----------
export async function updateRecord(org, objectName, id, data) {
  const v = await apiVersion(org);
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
  const v = await apiVersion(org);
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
  const v = await apiVersion(org);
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
  const v = await apiVersion(org);
  return authedFetch(org, `/services/data/${v}/sobjects/${objectName}/${id}`, {
    method: 'DELETE',
  });
}

// ---------- Org housekeeping ----------
export async function getLimits(org) {
  const v = await apiVersion(org);
  return authedFetch(org, `/services/data/${v}/limits/`);
}

/** Record counts per object (`/limits/recordCount`), largest first. */
export async function getRecordCounts(org) {
  const res = await authedFetch(org, await dataPath('/limits/recordCount', org));
  return (res.sObjects || []).slice().sort((a, b) => b.count - a.count);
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

// The client is split by area; everything is re-exported here so imports don't change.
export * from './client/bulk.js';
export * from './client/auth.js';
export * from './client/tooling.js';
