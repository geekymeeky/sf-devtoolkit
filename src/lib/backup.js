// @ts-check
// Settings backup and restore: one JSON file with orgs, saved queries, history,
// templates and settings, optionally encrypted with a passphrase. Tokens (and the AI key,
// which lives in the same token vault) are left out unless the user includes the
// encrypted vault, and then only in its already-encrypted form, so the file can't log
// anyone in without the Recovery Key. Credential-like REST headers are removed.
import { createVaultMeta, unlockVaultKeys, encryptWithKey, decryptWithKey } from './crypto.js';

export const BACKUP_FORMAT = 'sf-devtoolkit-backup';
export const BACKUP_VERSION = 1;

/** chrome.storage.local keys a backup carries. */
export const BACKUP_KEYS = [
  'settings',
  'orgs',
  'savedQueries',
  'importTemplates',
  'drafts',
  'restHistory',
];
const VAULT_KEYS = ['tokenVault', 'vaultMeta'];

/** REST headers that may carry credentials; their values never go into a backup. */
export const SECRET_HEADER = /authorization|cookie|session|token|api[-_]?key|secret|password/i;

/** A REST draft or history item with credential-like headers removed. */
export function scrubRestItem(item) {
  if (!item || !Array.isArray(item.headers)) return item;
  return { ...item, headers: item.headers.filter(h => !SECRET_HEADER.test(String(h?.key || ''))) };
}

/**
 * Build the backup payload.
 * @param {{local: Record<string, any>, history?: object[], includeVault?: boolean,
 *   appVersion?: string, now?: number}} input  `local` is chrome.storage.local contents
 */
export function collectBackup({
  local,
  history = [],
  includeVault = false,
  appVersion = '',
  now = Date.now(),
}) {
  const data = {};
  for (const k of BACKUP_KEYS) if (local[k] !== undefined) data[k] = local[k];
  // REST drafts are stored one key per org.
  for (const [k, v] of Object.entries(local)) if (/^restDraft_/.test(k)) data[k] = scrubRestItem(v);
  if (Array.isArray(data.restHistory)) data.restHistory = data.restHistory.map(scrubRestItem);
  if (data.orgs) {
    // Org metadata only: drop anything that looks like a secret, just in case.
    data.orgs = Object.fromEntries(
      Object.entries(data.orgs).map(([id, o]) => {
        const { accessToken, refreshToken, password, ...rest } = o || {};
        void accessToken;
        void refreshToken;
        void password;
        return [id, rest];
      })
    );
  }
  const vaultOn = !!local.vaultMeta?.enabled;
  if (includeVault && vaultOn) for (const k of VAULT_KEYS) if (local[k]) data[k] = local[k];
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt: new Date(now).toISOString(),
    appVersion,
    encrypted: false,
    includesVault: !!(includeVault && vaultOn),
    data: { ...data, history },
  };
}

/** Encrypt a backup's data with a passphrase (PBKDF2 → AES-GCM, same as the vault). */
export async function encryptBackup(backup, passphrase) {
  if (!passphrase) throw new Error('A passphrase is required to encrypt the backup.');
  const { meta, rawKey } = await createVaultMeta(passphrase);
  const payload = await encryptWithKey(backup.data, rawKey);
  const { data, ...head } = backup;
  void data;
  return {
    ...head,
    encrypted: true,
    kdf: {
      salt: meta.salt,
      iterations: meta.iterations,
      verifier: meta.verifier,
      version: meta.version,
    },
    payload,
  };
}

const codedError = (message, code) => Object.assign(new Error(message), { code });

/**
 * Parse and (if needed) decrypt a backup file's text.
 * @returns {Promise<object>} the backup with plain `data`
 */
export async function readBackup(text, passphrase) {
  let file;
  try {
    file = JSON.parse(text);
  } catch {
    throw new Error("This isn't a DevToolkit backup (not JSON).");
  }
  if (file?.format !== BACKUP_FORMAT) throw new Error("This isn't a DevToolkit backup.");
  if (file.version > BACKUP_VERSION) {
    throw new Error('This backup was made by a newer DevToolkit. Update the extension first.');
  }
  if (!file.encrypted) return file;
  if (!passphrase) {
    throw codedError('This backup is encrypted. Enter its passphrase.', 'NEEDS_PASSPHRASE');
  }
  const rawKey = await unlockVaultKeys(passphrase, file.kdf);
  if (!rawKey) {
    throw codedError('Wrong passphrase for this backup.', 'BAD_PASSPHRASE');
  }
  const data = await decryptWithKey(file.payload, rawKey);
  return { ...file, encrypted: false, data };
}

/** What a restore will bring in, for the confirmation dialog. */
export function summarizeBackup(backup) {
  const d = backup.data || {};
  return {
    orgs: Object.keys(d.orgs || {}).length,
    savedQueries: Object.keys(d.savedQueries || {}).length,
    importTemplates: (d.importTemplates || []).length,
    history: (d.history || []).length,
    restHistory: (d.restHistory || []).length,
    settings: !!d.settings,
    vault: !!(d.tokenVault && d.vaultMeta),
  };
}

/**
 * Merge a backup into current storage. Orgs, saved queries and templates are merged
 * (the backup wins on the same id or name); settings are replaced; the vault is restored
 * only when there's no vault here yet, so a restore can never lock you out of the orgs
 * you have now.
 * @returns {{set: Record<string, any>, history: object[], skippedVault: boolean}}
 */
export function planRestore(current, backup) {
  const d = backup.data || {};
  const set = {};
  if (d.settings) set.settings = { ...(current.settings || {}), ...d.settings };
  if (d.orgs) set.orgs = { ...(current.orgs || {}), ...d.orgs };
  if (d.savedQueries) set.savedQueries = { ...(current.savedQueries || {}), ...d.savedQueries };
  if (d.importTemplates) {
    const byName = new Map((current.importTemplates || []).map(t => [t.name, t]));
    for (const t of d.importTemplates) byName.set(t.name, t);
    set.importTemplates = [...byName.values()];
  }
  if (d.drafts) set.drafts = { ...(current.drafts || {}), ...d.drafts };
  if (d.restHistory) {
    const seen = new Set();
    set.restHistory = [...d.restHistory, ...(current.restHistory || [])]
      .filter(h => {
        const k = h?.id || JSON.stringify(h);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .slice(0, 200);
  }
  for (const [k, v] of Object.entries(d)) if (/^restDraft_/.test(k)) set[k] = v;
  let skippedVault = false;
  if (d.tokenVault && d.vaultMeta) {
    const hasTokens = current.tokenVault && Object.keys(current.tokenVault).length > 0;
    if (current.vaultMeta?.enabled || hasTokens) skippedVault = true;
    else {
      set.tokenVault = d.tokenVault;
      set.vaultMeta = d.vaultMeta;
    }
  }
  return { set, history: d.history || [], skippedVault };
}
