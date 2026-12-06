// @ts-check
// Small "what was I doing" memory for the command palette: the last debug log and recently
// inspected records, per org. Kept in this browser's localStorage (extension pages share
// it); no record field values are stored, only Ids, object names and a display label.

const KEY = 'dtk_recents_v1';
const MAX_RECORDS = 8;

/** @param {Storage} [store] */
function read(store = globalThis.localStorage) {
  try {
    return JSON.parse(store?.getItem(KEY) || '{}') || {};
  } catch {
    return {};
  }
}
/** @param {any} data @param {Storage} [store] */
function write(data, store = globalThis.localStorage) {
  try {
    store?.setItem(KEY, JSON.stringify(data));
  } catch {
    /* quota or private mode: recents are a convenience */
  }
}

/**
 * @param {string} orgId
 * @param {{id: string, label?: string}} log
 * @param {Storage} [store]
 */
export function rememberLastLog(orgId, log, store) {
  if (!orgId || !log?.id) return;
  const data = read(store);
  data[orgId] = { ...(data[orgId] || {}), lastLog: { ...log, at: Date.now() } };
  write(data, store);
}

/** @param {string} orgId @param {Storage} [store] */
export function getLastLog(orgId, store) {
  return read(store)[orgId]?.lastLog || null;
}

/**
 * Most recent first, deduped by Id.
 * @param {string} orgId
 * @param {{id: string, object: string, label?: string}} rec
 * @param {Storage} [store]
 */
export function pushRecentRecord(orgId, rec, store) {
  if (!orgId || !rec?.id || !rec.object) return;
  const data = read(store);
  const prev = (data[orgId]?.records || []).filter(r => r.id !== rec.id);
  const records = [{ ...rec, at: Date.now() }, ...prev].slice(0, MAX_RECORDS);
  data[orgId] = { ...(data[orgId] || {}), records };
  write(data, store);
}

/** @param {string} orgId @param {Storage} [store] */
export function getRecentRecords(orgId, store) {
  return read(store)[orgId]?.records || [];
}

/**
 * Recent distinct queries for one org from query history (newest first).
 * @param {Array<{orgId: string, soql: string, ranAt: number, success?: boolean}>} history
 * @param {string} orgId
 * @param {number} [limit]
 */
export function recentQueries(history, orgId, limit = 5) {
  const seen = new Set();
  const out = [];
  for (const h of [...history].sort((a, b) => b.ranAt - a.ranAt)) {
    if (h.orgId !== orgId || h.success === false || !h.soql) continue;
    const key = h.soql.replace(/\s+/g, ' ').trim();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(h);
    if (out.length === limit) break;
  }
  return out;
}

/**
 * Orgs by last use, newest first, without the active one.
 * @param {Record<string, {id: string, lastUsedAt?: number, label: string}>} orgs
 * @param {string | null} activeId
 * @param {number} [limit]
 */
export function recentOrgs(orgs, activeId, limit = 3) {
  return Object.values(orgs)
    .filter(o => o.id !== activeId)
    .sort((a, b) => (b.lastUsedAt || 0) - (a.lastUsedAt || 0) || a.label.localeCompare(b.label))
    .slice(0, limit);
}

/** Drops one org's recents (when the org is removed). @param {string} orgId @param {Storage} [store] */
export function forgetOrgRecents(orgId, store) {
  const data = read(store);
  if (!(orgId in data)) return;
  delete data[orgId];
  write(data, store);
}

/** Every localStorage key DevToolkit keeps (dtk_release_v1 is from 2.2.0's checklist). */
export const LOCAL_KEYS = [KEY, 'dtk_release_v1'];

/** Removes them all ("Wipe everything"). @param {Storage} [store] */
export function clearLocalRecents(store = globalThis.localStorage) {
  for (const k of LOCAL_KEYS) {
    try {
      store?.removeItem(k);
    } catch {
      /* ignore */
    }
  }
}
