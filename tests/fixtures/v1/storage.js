// Frozen copy of the 1.4.0 vault code, used only to create legacy vaults in migration tests.

// src/lib/storage.js
// Single point of contact with chrome.storage.local. Nothing in this extension
// uses chrome.storage.sync — sync would push data to the user's Google account
// cloud, which violates the "stays on this device" promise.
//
// Schema (all keys live in chrome.storage.local):
//   orgs            : { [orgId]: OrgMeta }            -- no secrets
//   tokenVault      : PlainTokenMap | EncryptedRecord  -- secrets, optionally encrypted
//   vaultMeta       : { enabled, salt, verifier }
//   activeOrgId     : string
//   savedQueries    : { [id]: SavedQuery }
//   history         : QueryHistoryItem[]               -- capped, newest first
//   settings        : Settings
//   metadataCache   : { [orgId]: { global: {...}, sobjects: { [name]: {...} } } }

import {
  encryptWithPassphrase,
  decryptWithPassphrase,
  randomSalt,
  makeVerifier,
  verifyPassphrase,
} from './crypto.js';

const HISTORY_LIMIT = 200;

const DEFAULT_SETTINGS = {
  apiVersion: 'v66.0',
  autoLockMinutes: 15,
  defaultRowLimitWarning: 2000,
  theme: 'dark',
};

// In-memory only — cleared the moment this tab/page is closed or reloaded.
// This is intentional: closing the app is the simplest possible "lock".
const session = {
  unlocked: false, // default to false for safety
  passphrase: null,
  tokens: {}, // orgId -> { accessToken, refreshToken, issuedAt, scope }
  lastActivity: Date.now(),
};

async function syncSession() {
  await new Promise(resolve =>
    chrome.storage.session.set(
      {
        unlocked: session.unlocked,
        passphrase: session.passphrase,
        tokens: session.tokens,
        lastActivity: session.lastActivity,
      },
      resolve
    )
  );
}

export async function loadSession() {
  const data = await new Promise(resolve => chrome.storage.session.get(null, resolve));
  if (data.unlocked !== undefined) {
    session.unlocked = data.unlocked;
    session.passphrase = data.passphrase;
    session.tokens = data.tokens || {};
    if (data.lastActivity !== undefined) session.lastActivity = data.lastActivity;
  } else {
    const meta = await getVaultMeta();
    if (!meta.enabled) {
      session.unlocked = true;
    }
  }
}

function raw_get(key) {
  return new Promise(resolve => {
    chrome.storage.local.get([key], res => resolve(res[key]));
  });
}
function raw_set(key, value) {
  return new Promise(resolve => {
    chrome.storage.local.set({ [key]: value }, () => resolve(true));
  });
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
export async function setSettings(partial) {
  const current = await getSettings();
  const next = { ...current, ...partial };
  await raw_set('settings', next);
  return next;
}

// ---------- Orgs (metadata only, never secrets) ----------
export async function getOrgs() {
  return (await raw_get('orgs')) || {};
}
export async function saveOrg(org) {
  const orgs = await getOrgs();
  orgs[org.id] = org;
  await raw_set('orgs', orgs);
  return org;
}
export async function deleteOrg(orgId) {
  const orgs = await getOrgs();
  delete orgs[orgId];
  await raw_set('orgs', orgs);
  await deleteTokens(orgId);
  const activeId = await getActiveOrgId();
  if (activeId === orgId) await setActiveOrgId(null);
}
export async function getActiveOrgId() {
  return (await raw_get('activeOrgId')) || null;
}
export async function setActiveOrgId(orgId) {
  await raw_set('activeOrgId', orgId);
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

/** Turn on passphrase-at-rest encryption. Re-encrypts whatever tokens currently exist. */
export async function enableVault(passphrase) {
  const salt = randomSalt();
  const verifier = await makeVerifier(passphrase, salt);
  await raw_set('vaultMeta', { enabled: true, salt: verifier.salt, verifier });
  session.passphrase = passphrase;
  session.unlocked = true;
  await persistTokenMap(); // re-write encrypted using the new passphrase
  await syncSession();
}

export async function disableVault(passphrase) {
  const meta = await getVaultMeta();
  if (meta.enabled) {
    const ok = await verifyPassphrase(passphrase, meta.verifier);
    if (!ok) throw new Error('Incorrect passphrase.');
  }
  await raw_set('vaultMeta', { enabled: false });
  await clearBiometricCred();
  session.passphrase = null;
  session.unlocked = true;
  await persistTokenMap(); // re-write in plaintext
  await syncSession();
}

export async function unlockVault(passphrase) {
  const meta = await getVaultMeta();
  if (!meta.enabled) return true;
  const ok = await verifyPassphrase(passphrase, meta.verifier);
  if (!ok) return false;

  const stored = await raw_get('tokenVault');
  if (stored && stored.v === 1) {
    try {
      const decrypted = (await decryptWithPassphrase(stored, passphrase)) || {};
      session.tokens = { ...decrypted, ...session.tokens }; // Merge to preserve ephemeral tokens
    } catch {
      return false;
    }
  }

  session.passphrase = passphrase;
  session.unlocked = true;
  touchActivity();
  await syncSession();
  return true;
}

export async function lockVault() {
  session.unlocked = false;
  session.passphrase = null;
  session.tokens = {};
  await syncSession();
}

async function persistTokenMap() {
  const meta = await getVaultMeta();
  if (meta.enabled && session.passphrase) {
    const salt = new Uint8Array(Uint8Array.from(atob(meta.verifier.salt), c => c.charCodeAt(0)));
    const encrypted = await encryptWithPassphrase(session.tokens, session.passphrase, salt);
    await raw_set('tokenVault', encrypted);
  } else if (!meta.enabled) {
    await raw_set('tokenVault', session.tokens);
  }
}

export async function forceDisableVault() {
  await raw_set('vaultMeta', { enabled: false });
  await raw_set('tokenVault', {});
  await clearBiometricCred();
  session.passphrase = null;
  session.unlocked = true;
  session.tokens = {};
  await syncSession();
}

/** Called once on app boot when no vault is configured, to load plaintext tokens into memory. */
export async function loadUnencryptedTokensIfAny() {
  const meta = await getVaultMeta();
  if (meta.enabled) return; // caller must unlockVault() instead
  const stored = await raw_get('tokenVault');
  const diskTokens = stored && !stored.v ? stored : {};
  session.tokens = { ...diskTokens, ...session.tokens }; // Merge to preserve ephemeral tokens
  session.unlocked = true;
  await syncSession();
}

// ---------- Tokens (secrets) ----------
export async function setEphemeralTokens(orgId, tokenObj) {
  session.tokens[orgId] = tokenObj;
  await syncSession();
}

export async function getTokens(orgId) {
  if (session.tokens[orgId]) return session.tokens[orgId];
  if (!session.unlocked) throw new Error('Vault is locked.');
  return null;
}
export async function setTokens(orgId, tokenObj) {
  if (!session.unlocked) throw new Error('Vault is locked.');
  session.tokens[orgId] = tokenObj;
  await persistTokenMap();
  await syncSession();
}
export async function deleteTokens(orgId) {
  if (!session.unlocked) return;
  delete session.tokens[orgId];
  await persistTokenMap();
  await syncSession();
}

// ---------- Saved queries ----------
export async function getSavedQueries() {
  return (await raw_get('savedQueries')) || {};
}
export async function saveSavedQuery(q) {
  const all = await getSavedQueries();
  all[q.id] = q;
  await raw_set('savedQueries', all);
  return q;
}
export async function deleteSavedQuery(id) {
  const all = await getSavedQueries();
  delete all[id];
  await raw_set('savedQueries', all);
}

// ---------- Draft query (remembers the editor's contents per org) ----------
export async function getDraftQuery(orgId) {
  const all = (await raw_get('drafts')) || {};
  return all[orgId] || '';
}
export async function setDraftQuery(orgId, soql) {
  const all = (await raw_get('drafts')) || {};
  all[orgId] = soql;
  await raw_set('drafts', all);
}

// ---------- Query history ----------
export async function getHistory() {
  return (await raw_get('history')) || [];
}
export async function pushHistory(item) {
  const hist = await getHistory();
  hist.unshift(item);
  if (hist.length > HISTORY_LIMIT) hist.length = HISTORY_LIMIT;
  await raw_set('history', hist);
}
export async function clearHistory() {
  await raw_set('history', []);
}

// ---------- Metadata cache ----------
export async function getMetadataCache(orgId) {
  const all = (await raw_get('metadataCache')) || {};
  return all[orgId] || { global: null, sobjects: {} };
}
export async function setGlobalDescribeCache(orgId, global) {
  const all = (await raw_get('metadataCache')) || {};
  all[orgId] = all[orgId] || { global: null, sobjects: {} };
  all[orgId].global = { data: global, fetchedAt: Date.now() };
  await raw_set('metadataCache', all);
}
export async function setSObjectDescribeCache(orgId, sobjectName, describe) {
  const all = (await raw_get('metadataCache')) || {};
  all[orgId] = all[orgId] || { global: null, sobjects: {} };
  all[orgId].sobjects[sobjectName] = { data: describe, fetchedAt: Date.now() };
  await raw_set('metadataCache', all);
}
export async function clearMetadataCache(orgId) {
  const all = (await raw_get('metadataCache')) || {};
  delete all[orgId];
  await raw_set('metadataCache', all);
}
export async function clearAllMetadataCache() {
  await raw_set('metadataCache', {});
}

// ---------- Nuke everything (panic button) ----------
export async function wipeAllLocalData() {
  await new Promise(resolve => chrome.storage.local.clear(resolve));
  await new Promise(resolve => chrome.storage.session.clear(resolve));
  session.unlocked = true;
  session.passphrase = null;
  session.tokens = {};
  await syncSession();
}

// ---------- Biometrics ----------
export async function getBiometricCred() {
  const data = await new Promise(r => chrome.storage.local.get(['biometricCred'], r));
  return data.biometricCred || null;
}
export async function setBiometricCred(credId, passphrase) {
  await new Promise(r =>
    chrome.storage.local.set({ biometricCred: { id: credId, passphrase } }, r)
  );
}
export async function clearBiometricCred() {
  await new Promise(r => chrome.storage.local.remove(['biometricCred'], r));
}

// ---------- Credentials Vault (Passphrase locked) ----------
export async function getCredentials(orgId) {
  if (await isLocked()) throw new Error('Vault is locked');
  return session.tokens[orgId]?.credentials || null;
}

export async function setCredentials(orgId, username, password, securityToken) {
  if (await isLocked()) throw new Error('Vault is locked');
  if (!session.tokens[orgId]) session.tokens[orgId] = {};
  session.tokens[orgId].credentials = { username, password, securityToken };
  await persistTokenMap();
  await syncSession();
}
