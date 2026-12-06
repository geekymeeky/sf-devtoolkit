// src/lib/storage.js
// Single point of contact with chrome.storage.local. Nothing in this extension
// uses chrome.storage.sync — sync would push data to the user's Google account
// cloud, which violates the "stays on this device" promise.
//
// Schema (all keys live in chrome.storage.local):
//   orgs            : { [orgId]: OrgMeta }            -- no secrets
//   tokenVault      : PlainTokenMap | EncryptedRecord  -- secrets, optionally encrypted
//   vaultMeta       : { enabled, version: 2, salt, iterations, verifier }
//   activeOrgId     : string
//   savedQueries    : { [id]: SavedQuery }
//   history         : QueryHistoryItem[]               -- capped, newest first
//   settings        : Settings
//   metadataCache   : { [orgId]: { global: {...}, sobjects: { [name]: {...} } } }

import { clearLocalRecents, forgetOrgRecents } from './recents.js';
import {
  createVaultMeta,
  unlockVaultKeys,
  encryptWithKey,
  decryptWithKey,
  verifyPassphraseV1,
  decryptV1,
} from './crypto.js';
import * as db from './db.js';

const HISTORY_LIMIT = 200;

const DEFAULT_SETTINGS = {
  apiVersion: 'v66.0',
  autoLockMinutes: 15,
  defaultRowLimitWarning: 2000,
  theme: 'dark',
};

// Unlocked state for this JS context. It is mirrored into chrome.storage.session so
// the popup, service worker and other app tabs share one unlock. chrome.storage.session
// lives in memory only (never written to disk), is cleared when the browser closes, and
// is not readable by content scripts or web pages (TRUSTED_CONTEXTS access level).
//
// What we mirror: the derived vault encryption key and the decrypted tokens. What we
// never store anywhere: the passphrase / recovery key itself.
const session = {
  unlocked: false, // default to false for safety
  vaultKey: null, // base64 raw AES-GCM key, only while unlocked
  tokens: {}, // orgId -> { accessToken, refreshToken, issuedAt, credentials? }  (persisted)
  ephemeral: {}, // orgId -> captured browser-session token (memory only, never persisted)
  lastActivity: Date.now(),
};

try {
  chrome.storage.session.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' });
} catch {
  /* not available in this context */
}

async function syncSession() {
  await new Promise(resolve =>
    chrome.storage.session.set(
      {
        unlocked: session.unlocked,
        vaultKey: session.vaultKey,
        tokens: session.tokens,
        ephemeral: session.ephemeral,
        lastActivity: session.lastActivity,
      },
      resolve
    )
  );
}

export async function loadSession() {
  const data = await new Promise(resolve => chrome.storage.session.get(null, resolve));
  if ('passphrase' in data) {
    // Written by <= 1.4.0. Drop it; never keep the passphrase around.
    chrome.storage.session.remove('passphrase');
  }
  const meta = await getVaultMeta();
  if (data.unlocked !== undefined) {
    session.unlocked = data.unlocked;
    session.vaultKey = data.vaultKey || null;
    session.tokens = data.tokens || {};
    session.ephemeral = data.ephemeral || {};
    if (data.lastActivity !== undefined) session.lastActivity = data.lastActivity;
    // A v1 vault (or a session from <= 1.4.0) has no usable key: force a fresh unlock so
    // the vault gets migrated to v2.
    if (meta.enabled && session.unlocked && (!session.vaultKey || meta.version !== 2)) {
      session.unlocked = false;
      session.vaultKey = null;
      session.tokens = {};
      await syncSession();
    }
  } else if (!meta.enabled) {
    session.unlocked = true;
  }
}

function raw_get(key) {
  return new Promise(resolve => {
    chrome.storage.local.get([key], res => resolve(res[key]));
  });
}
function raw_set(key, value) {
  return new Promise((resolve, reject) => {
    chrome.storage.local.set({ [key]: value }, () => {
      if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
      else resolve(true);
    });
  });
}

/**
 * Serialize read-modify-write updates to one storage key across every extension page
 * and the service worker (Web Locks are shared by all contexts of an extension), so two
 * tabs saving at once can't overwrite each other's changes.
 */
function withLock(name, fn) {
  const locks = globalThis.navigator?.locks;
  return locks ? locks.request(`sfdt:${name}`, fn) : fn();
}

let lastActivitySync = 0;
export function touchActivity() {
  session.lastActivity = Date.now();
  if (Date.now() - lastActivitySync > 5000) {
    lastActivitySync = Date.now();
    chrome.storage.session.set({ lastActivity: session.lastActivity });
  }
}
export async function msSinceActivity() {
  const data = await new Promise(r => chrome.storage.session.get(['lastActivity'], r));
  const globalLast = data.lastActivity || session.lastActivity;
  return Date.now() - Math.max(session.lastActivity, globalLast);
}

// ---------- Settings ----------
export async function getSettings() {
  const s = await raw_get('settings');
  return { ...DEFAULT_SETTINGS, ...(s || {}) };
}
export function setSettings(partial) {
  return withLock('settings', async () => {
    const current = await getSettings();
    const next = { ...current, ...partial };
    await raw_set('settings', next);
    return next;
  });
}

// ---------- Orgs (metadata only, never secrets) ----------
export async function getOrgs() {
  return (await raw_get('orgs')) || {};
}
export function saveOrg(org) {
  return withLock('orgs', async () => {
    const orgs = await getOrgs();
    orgs[org.id] = org;
    await raw_set('orgs', orgs);
    return org;
  });
}
export async function deleteOrg(orgId) {
  await withLock('orgs', async () => {
    const orgs = await getOrgs();
    delete orgs[orgId];
    await raw_set('orgs', orgs);
  });
  await deleteTokens(orgId);
  forgetOrgRecents(orgId);
  const activeId = await getActiveOrgId();
  if (activeId === orgId) await setActiveOrgId(null);
}
export async function getActiveOrgId() {
  return (await raw_get('activeOrgId')) || null;
}
export async function setActiveOrgId(orgId) {
  await raw_set('activeOrgId', orgId);
  if (orgId) await touchOrg(orgId);
}

/** Merge fields into a saved org (no-op if it isn't saved). Safe against stale copies. */
export function patchOrg(orgId, fields) {
  return withLock('orgs', async () => {
    const orgs = await getOrgs();
    if (!orgs[orgId]) return null;
    orgs[orgId] = { ...orgs[orgId], ...fields };
    await raw_set('orgs', orgs);
    return orgs[orgId];
  });
}

/** Remember when an org was last used (Orgs → sort by recently used). */
export function touchOrg(orgId, now = Date.now()) {
  return patchOrg(orgId, { lastUsedAt: now });
}

/** Finds a saved org by its instance URL (origin compare, case-insensitive). */
export async function findOrgByInstanceUrl(instanceUrl) {
  if (!instanceUrl) return null;
  const want = instanceUrl.replace(/\/+$/, '').toLowerCase();
  return (
    Object.values(await getOrgs()).find(
      o => (o.instanceUrl || '').replace(/\/+$/, '').toLowerCase() === want
    ) || null
  );
}

// ---------- Vault (passphrase lock) ----------
export async function getVaultMeta() {
  return (await raw_get('vaultMeta')) || { enabled: false };
}

export async function isLocked() {
  const meta = await getVaultMeta();
  if (!meta.enabled) return false;
  return !session.unlocked;
}

/** Tokens that are allowed to touch disk. */
function persistableTokens(vaultEnabled) {
  const out = {};
  for (const [id, t] of Object.entries(session.tokens)) {
    if (!t) continue;
    if (vaultEnabled) {
      out[id] = t;
    } else {
      // Passwords are only ever stored inside an encrypted vault.
      const { credentials, ...rest } = t;
      out[id] = rest;
    }
  }
  return out;
}

async function persistTokenMap() {
  const meta = await getVaultMeta();
  if (meta.enabled) {
    if (!session.vaultKey) return; // locked: nothing we can safely write
    await raw_set('tokenVault', await encryptWithKey(persistableTokens(true), session.vaultKey));
  } else {
    await raw_set('tokenVault', persistableTokens(false));
  }
}

/** Turn on (or re-key) passphrase-at-rest encryption. */
export async function enableVault(passphrase) {
  const { meta, rawKey } = await createVaultMeta(passphrase);
  session.vaultKey = rawKey;
  session.unlocked = true;
  // Write the re-encrypted vault before the meta, so a crash in between can't leave
  // new meta pointing at data encrypted under the old key.
  await raw_set('tokenVault', await encryptWithKey(persistableTokens(true), rawKey));
  await raw_set('vaultMeta', meta);
  // Any Touch ID enrollment wraps the old key; it's useless now.
  await clearBiometricCred();
  await syncSession();
}

async function checkPassphrase(passphrase, meta) {
  if (meta.version === 2) return !!(await unlockVaultKeys(passphrase, meta));
  return verifyPassphraseV1(passphrase, meta.verifier);
}

export async function disableVault(passphrase) {
  const meta = await getVaultMeta();
  if (meta.enabled) {
    if (!(await checkPassphrase(passphrase, meta))) throw new Error('Incorrect passphrase.');
    if (!session.unlocked && !(await unlockVault(passphrase))) {
      throw new Error('Could not decrypt the vault.');
    }
  }
  // Saved passwords only live inside an encrypted vault: drop them.
  for (const t of Object.values(session.tokens)) if (t) delete t.credentials;
  await raw_set('vaultMeta', { enabled: false });
  await clearBiometricCred();
  session.vaultKey = null;
  session.unlocked = true;
  await persistTokenMap(); // re-write in plaintext (minus passwords)
  await syncSession();
}

async function finishUnlock(rawKey, diskTokens) {
  session.tokens = { ...diskTokens, ...session.tokens };
  session.vaultKey = rawKey;
  session.unlocked = true;
  touchActivity();
  await syncSession();
}

export async function unlockVault(passphrase) {
  const meta = await getVaultMeta();
  if (!meta.enabled) return true;
  const stored = await raw_get('tokenVault');

  if (meta.version === 2) {
    const rawKey = await unlockVaultKeys(passphrase, meta);
    if (!rawKey) return false;
    let disk = {};
    if (stored && stored.v === 2) {
      try {
        disk = (await decryptWithKey(stored, rawKey)) || {};
      } catch {
        return false;
      }
    }
    await finishUnlock(rawKey, disk);
    return true;
  }

  // Legacy v1 vault: verify, decrypt, then migrate to v2 immediately.
  if (!(await verifyPassphraseV1(passphrase, meta.verifier))) return false;
  let disk = {};
  if (stored && stored.v === 1) {
    try {
      disk = (await decryptV1(stored, passphrase)) || {};
    } catch {
      return false;
    }
  }
  session.tokens = { ...disk, ...session.tokens };
  await enableVault(passphrase); // re-encrypts under v2 and writes v2 meta
  touchActivity();
  return true;
}

/** Unlock with the raw vault key (used by Touch ID, which unwraps the key, not a passphrase). */
export async function unlockWithKey(rawKey) {
  const meta = await getVaultMeta();
  if (!meta.enabled) return true;
  if (meta.version !== 2) return false;
  const stored = await raw_get('tokenVault');
  let disk = {};
  if (stored && stored.v === 2) {
    try {
      disk = (await decryptWithKey(stored, rawKey)) || {};
    } catch {
      return false;
    }
  }
  await finishUnlock(rawKey, disk);
  return true;
}

/** Raw vault key while unlocked (for Touch ID enrollment). */
export function getUnlockedVaultKey() {
  return session.unlocked ? session.vaultKey : null;
}

export async function lockVault() {
  session.unlocked = false;
  session.vaultKey = null;
  session.tokens = {};
  session.ephemeral = {};
  await syncSession();
}

export async function forceDisableVault() {
  await raw_set('vaultMeta', { enabled: false });
  await raw_set('tokenVault', {});
  await clearBiometricCred();
  session.vaultKey = null;
  session.unlocked = true;
  session.tokens = {};
  session.ephemeral = {};
  await syncSession();
}

/** Called once on app boot when no vault is configured, to load plaintext tokens into memory. */
export async function loadUnencryptedTokensIfAny() {
  const meta = await getVaultMeta();
  if (meta.enabled) return; // caller must unlockVault() instead
  const stored = await raw_get('tokenVault');
  const diskTokens = stored && !stored.v ? stored : {};
  session.tokens = { ...diskTokens, ...session.tokens };
  session.unlocked = true;
  await syncSession();
}

/**
 * One-time cleanups for data written by <= 1.4.0. Safe to call repeatedly.
 *  - Touch ID records that stored the passphrase in plaintext are deleted.
 *  - Passwords saved while the vault was off (plaintext on disk) are deleted.
 */
export async function runSecurityMigrations() {
  const removed = { biometric: false, passwords: 0 };
  const bio = await raw_get('biometricCred');
  if (bio && (bio.passphrase !== undefined || !bio.wrapped)) {
    await new Promise(r => chrome.storage.local.remove(['biometricCred'], r));
    removed.biometric = true;
  }
  const meta = await getVaultMeta();
  if (!meta.enabled) {
    const stored = await raw_get('tokenVault');
    if (stored && !stored.v) {
      let changed = false;
      for (const t of Object.values(stored)) {
        if (t && t.credentials) {
          delete t.credentials;
          removed.passwords++;
          changed = true;
        }
      }
      if (changed) await raw_set('tokenVault', stored);
    }
  }
  return removed;
}

// ---------- Tokens (secrets) ----------
/** Session-only tokens (captured browser sessions). Never written to disk. */
export async function setEphemeralTokens(orgId, tokenObj) {
  const { credentials, ...rest } = tokenObj || {};
  session.ephemeral[orgId] = { ...rest, ephemeral: true };
  await syncSession();
}

/**
 * Best token for an org: a saved OAuth connection (it can refresh itself) beats a
 * captured browser session, which beats any other saved token.
 */
export async function getTokens(orgId) {
  const saved = session.tokens[orgId];
  const captured = session.ephemeral[orgId];
  if (saved?.accessToken && saved.refreshToken) return saved;
  if (captured) return captured;
  if (saved?.accessToken) return saved;
  if (!session.unlocked) throw new Error('Vault is locked.');
  return saved || null;
}
export async function setTokens(orgId, tokenObj) {
  if (!session.unlocked) throw new Error('Vault is locked.');
  const { ephemeral, ...rest } = tokenObj || {};
  const existing = session.tokens[orgId];
  session.tokens[orgId] = {
    ...rest,
    // Never lose saved credentials when tokens are replaced.
    credentials: rest.credentials ?? existing?.credentials,
  };
  if (!session.tokens[orgId].credentials) delete session.tokens[orgId].credentials;
  await persistTokenMap();
  await syncSession();
}
// ---------- AI assistant key ----------
// Kept in the token vault next to org tokens, so it's encrypted whenever the vault is on.
const AI_KEY_ID = '__ai__';
export async function getAiApiKey() {
  if (!session.unlocked) throw new Error('Vault is locked.');
  return session.tokens[AI_KEY_ID]?.apiKey || null;
}
export async function setAiApiKey(apiKey) {
  if (!session.unlocked) throw new Error('Vault is locked.');
  const key = String(apiKey || '').trim();
  if (key) session.tokens[AI_KEY_ID] = { apiKey: key };
  else delete session.tokens[AI_KEY_ID];
  await persistTokenMap();
}

export async function deleteTokens(orgId) {
  delete session.ephemeral[orgId];
  if (!session.unlocked) {
    await syncSession();
    return;
  }
  delete session.tokens[orgId];
  await persistTokenMap();
  await syncSession();
}

// ---------- Import templates (object + operation + mapping) ----------
export async function getImportTemplates() {
  return (await raw_get('importTemplates')) || [];
}
export function saveImportTemplate(tpl) {
  return withLock('importTemplates', async () => {
    const list = (await getImportTemplates()).filter(t => t.name !== tpl.name);
    list.push({ ...tpl, savedAt: Date.now() });
    await raw_set('importTemplates', list);
    return list;
  });
}
export function deleteImportTemplate(name) {
  return withLock('importTemplates', async () => {
    const list = (await getImportTemplates()).filter(t => t.name !== name);
    await raw_set('importTemplates', list);
    return list;
  });
}

// ---------- Saved queries ----------
export async function getSavedQueries() {
  return (await raw_get('savedQueries')) || {};
}
export function saveSavedQuery(q) {
  return withLock('savedQueries', async () => {
    const all = await getSavedQueries();
    all[q.id] = q;
    await raw_set('savedQueries', all);
    return q;
  });
}
export function deleteSavedQuery(id) {
  return withLock('savedQueries', async () => {
    const all = await getSavedQueries();
    delete all[id];
    await raw_set('savedQueries', all);
  });
}

// ---------- Draft query (remembers the editor's contents per org) ----------
export async function getDraftQuery(orgId) {
  const all = (await raw_get('drafts')) || {};
  return all[orgId] || '';
}
export function setDraftQuery(orgId, soql) {
  return withLock('drafts', async () => {
    const all = (await raw_get('drafts')) || {};
    all[orgId] = soql;
    await raw_set('drafts', all);
  });
}

// ---------- Query history (IndexedDB) ----------
// Lived in chrome.storage.local up to 1.4.x; moved on first access.
async function migrateLegacyHistory() {
  const legacy = await raw_get('history');
  if (Array.isArray(legacy) && legacy.length) {
    for (const item of legacy.slice().reverse()) {
      await db.logAdd(
        'history',
        { ...item, id: item.id || crypto.randomUUID() },
        HISTORY_LIMIT,
        'ranAt'
      );
    }
  }
  if (legacy !== undefined) await new Promise(r => chrome.storage.local.remove(['history'], r));
}
let historyMigrated = null;
const ensureHistory = () => (historyMigrated ??= migrateLegacyHistory().catch(() => {}));

export async function getHistory() {
  await ensureHistory();
  return db.logList('history', 'ranAt', { limit: HISTORY_LIMIT });
}
export async function pushHistory(item) {
  await ensureHistory();
  await db.logAdd(
    'history',
    { ...item, id: item.id || crypto.randomUUID() },
    HISTORY_LIMIT,
    'ranAt'
  );
}
export async function clearHistory() {
  await ensureHistory();
  await db.logClear('history');
}

// ---------- Metadata cache (IndexedDB) ----------
// Keys: "<orgId>|global" and "<orgId>|sobject|<Name>". Values: { data, fetchedAt }.
export async function getMetadataCache(orgId) {
  const out = { global: null, sobjects: {} };
  try {
    out.global = (await db.kvGet(`${orgId}|global`)) || null;
  } catch (e) {
    console.warn('Describe cache unavailable:', e);
  }
  return out; // per-object describes: getSObjectDescribeCache()
}
export async function getSObjectDescribeCache(orgId, sobjectName) {
  try {
    return (await db.kvGet(`${orgId}|sobject|${sobjectName}`)) || null;
  } catch {
    return null;
  }
}
export async function setGlobalDescribeCache(orgId, global) {
  await db
    .kvSet(`${orgId}|global`, { data: global, fetchedAt: Date.now() })
    .catch(e => console.warn('Describe cache not saved:', e));
}
export async function setSObjectDescribeCache(orgId, sobjectName, describe) {
  await db
    .kvSet(`${orgId}|sobject|${sobjectName}`, { data: describe, fetchedAt: Date.now() })
    .catch(e => console.warn('Describe cache not saved:', e));
}
export async function clearMetadataCache(orgId) {
  await db.kvDeletePrefix(`${orgId}|`).catch(() => {});
}
export async function clearAllMetadataCache() {
  await db.kvClear().catch(() => {});
  // Leftover from <= 1.4.x
  await new Promise(r => chrome.storage.local.remove(['metadataCache'], r));
}

// ---------- Write audit log (IndexedDB) ----------
// Every create/update/delete the extension sends is recorded here, locally, so you
// can see what changed and undo inline edits.
const AUDIT_LIMIT = 2000;
export async function addAudit(entry) {
  const item = { id: crypto.randomUUID(), ts: Date.now(), ...entry };
  await db.logAdd('audit', item, AUDIT_LIMIT, 'ts').catch(e => console.warn('Audit not saved:', e));
  return item;
}
export const getAudit = (opts = {}) => db.logList('audit', 'ts', { limit: 1000, ...opts });
export const getAuditEntry = id => db.logGet('audit', id);
export const updateAuditEntry = item => db.logPut('audit', item);
export const clearAudit = () => db.logClear('audit');

// ---------- Nuke everything (panic button) ----------
export async function wipeAllLocalData() {
  clearLocalRecents();
  await new Promise(resolve => chrome.storage.local.clear(resolve));
  await db.wipeDb();
  await new Promise(resolve => chrome.storage.session.clear(resolve));
  session.unlocked = true;
  session.vaultKey = null;
  session.tokens = {};
  session.ephemeral = {};
  await syncSession();
}

// ---------- Biometrics (Touch ID) ----------
// Stored shape: { id, prfSalt, wrapped: { iv, ciphertext } }. `wrapped` is the vault key
// encrypted under a key derived from the authenticator's WebAuthn PRF output, which only
// the authenticator can produce after user verification. No passphrase is stored.
export async function getBiometricCred() {
  const cred = await raw_get('biometricCred');
  if (!cred) return null;
  if (cred.passphrase !== undefined || !cred.wrapped) {
    await clearBiometricCred(); // legacy plaintext record from <= 1.4.0
    return null;
  }
  return cred;
}
export async function setBiometricCred(cred) {
  await raw_set('biometricCred', cred);
}
export async function clearBiometricCred() {
  await new Promise(r => chrome.storage.local.remove(['biometricCred'], r));
}

// ---------- Credentials Vault (only inside an encrypted vault) ----------
export async function getCredentials(orgId) {
  if (await isLocked()) throw new Error('Vault is locked');
  return session.tokens[orgId]?.credentials || null;
}

export async function setCredentials(orgId, username, password, securityToken) {
  if (await isLocked()) throw new Error('Vault is locked');
  const meta = await getVaultMeta();
  const clearing = !username && !password;
  if (!meta.enabled && !clearing) {
    throw new Error('Turn on vault encryption (Settings → Security) to save passwords.');
  }
  if (!session.tokens[orgId]) {
    if (clearing) return;
    session.tokens[orgId] = {};
  }
  if (clearing) delete session.tokens[orgId].credentials;
  else session.tokens[orgId].credentials = { username, password, securityToken };
  await persistTokenMap();
  await syncSession();
}

// ---------- Backup and restore ----------
/** Everything in chrome.storage.local, for a backup. */
export function getAllLocal() {
  return new Promise(resolve => chrome.storage.local.get(null, r => resolve(r || {})));
}
/** Write keys planned by backup.planRestore, then add the history items. */
export async function applyRestore({ set, history = [] }) {
  await new Promise(resolve => chrome.storage.local.set(set, resolve));
  const have = new Set((await getHistory()).map(h => h.id));
  for (const h of history.slice().reverse()) if (!h.id || !have.has(h.id)) await pushHistory(h);
}
