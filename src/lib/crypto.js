// src/lib/crypto.js
// Vault crypto. Uses globalThis.crypto so it works in extension pages AND the MV3
// service worker (which has no `window`).
//
// Vault v2 key schedule:
//   master   = PBKDF2-SHA256(passphrase, salt, VAULT_ITERATIONS) -> 256 bits
//   encKey   = HKDF-SHA256(master, info="sfdt/vault/enc/v2")     -> AES-GCM-256 key
//   verifier = HKDF-SHA256(master, info="sfdt/vault/verify/v2")  -> 256 bits (stored)
// The verifier and the encryption key are independent HKDF outputs, so the stored
// verifier can't be used to decrypt the vault.
//
// Vault v1 (<= 1.4.0) used the same PBKDF2 output for both the verifier and the AES
// key, which meant the stored verifier WAS the encryption key. The v1 helpers are kept
// only so existing vaults can be unlocked once and migrated to v2.

const subtle = () => globalThis.crypto.subtle;

export const VAULT_ITERATIONS = 600000;
const V1_ITERATIONS = 150000;
const INFO_ENC = 'sfdt/vault/enc/v2';
const INFO_VERIFY = 'sfdt/vault/verify/v2';

export function randomBytes(len = 16) {
  const arr = new Uint8Array(len);
  globalThis.crypto.getRandomValues(arr);
  return arr;
}
// Back-compat alias.
export const randomSalt = randomBytes;

function str2buf(str) {
  return new TextEncoder().encode(str);
}
export function buf2b64(buf) {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}
export function b642buf(b64) {
  return Uint8Array.from(atob(b64), c => c.charCodeAt(0));
}

function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// ---------- v2 ----------

async function pbkdf2Master(passphrase, saltBuf, iterations) {
  const material = await subtle().importKey('raw', str2buf(passphrase), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await subtle().deriveBits(
    { name: 'PBKDF2', salt: saltBuf, iterations, hash: 'SHA-256' },
    material,
    256
  );
  return subtle().importKey('raw', bits, 'HKDF', false, ['deriveBits']);
}

async function hkdfBits(masterKey, info) {
  return subtle().deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: str2buf(info) },
    masterKey,
    256
  );
}

/**
 * Derives the vault encryption key (raw bytes, base64) and the verifier from a passphrase.
 * The raw key is what gets kept in chrome.storage.session while unlocked; the passphrase
 * itself is never stored anywhere.
 */
export async function deriveVaultKeys(passphrase, saltB64, iterations = VAULT_ITERATIONS) {
  const master = await pbkdf2Master(passphrase, b642buf(saltB64), iterations);
  const [encBits, verifyBits] = await Promise.all([
    hkdfBits(master, INFO_ENC),
    hkdfBits(master, INFO_VERIFY),
  ]);
  return { rawKey: buf2b64(encBits), verifier: buf2b64(verifyBits) };
}

/** Builds fresh v2 vault metadata for a passphrase. */
export async function createVaultMeta(passphrase) {
  const salt = buf2b64(randomBytes(16));
  const { rawKey, verifier } = await deriveVaultKeys(passphrase, salt);
  return {
    meta: { enabled: true, version: 2, salt, iterations: VAULT_ITERATIONS, verifier },
    rawKey,
  };
}

/** Returns the raw encryption key if the passphrase matches v2 meta, else null. */
export async function unlockVaultKeys(passphrase, meta) {
  const { rawKey, verifier } = await deriveVaultKeys(
    passphrase,
    meta.salt,
    meta.iterations || VAULT_ITERATIONS
  );
  return constantTimeEqual(verifier, meta.verifier) ? rawKey : null;
}

async function importAesKey(rawKeyB64) {
  return subtle().importKey('raw', b642buf(rawKeyB64), 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function encryptWithKey(dataObj, rawKeyB64) {
  const key = await importAesKey(rawKeyB64);
  const iv = randomBytes(12);
  const ct = await subtle().encrypt({ name: 'AES-GCM', iv }, key, str2buf(JSON.stringify(dataObj)));
  return { v: 2, iv: buf2b64(iv), ciphertext: buf2b64(ct) };
}

export async function decryptWithKey(record, rawKeyB64) {
  const key = await importAesKey(rawKeyB64);
  const pt = await subtle().decrypt(
    { name: 'AES-GCM', iv: b642buf(record.iv) },
    key,
    b642buf(record.ciphertext)
  );
  return JSON.parse(new TextDecoder().decode(pt));
}

// ---------- v1 (legacy, read-only for migration) ----------

async function v1Bits(passphrase, saltBuf) {
  const material = await subtle().importKey('raw', str2buf(passphrase), 'PBKDF2', false, [
    'deriveBits',
  ]);
  return subtle().deriveBits(
    { name: 'PBKDF2', salt: saltBuf, iterations: V1_ITERATIONS, hash: 'SHA-256' },
    material,
    256
  );
}

export async function verifyPassphraseV1(passphrase, verifier) {
  const bits = await v1Bits(passphrase, b642buf(verifier.salt));
  return constantTimeEqual(buf2b64(bits), verifier.hash);
}

export async function decryptV1(record, passphrase) {
  const bits = await v1Bits(passphrase, b642buf(record.salt));
  const key = await subtle().importKey('raw', bits, 'AES-GCM', false, ['decrypt']);
  const pt = await subtle().decrypt(
    { name: 'AES-GCM', iv: b642buf(record.iv) },
    key,
    b642buf(record.ciphertext)
  );
  return JSON.parse(new TextDecoder().decode(pt));
}

// ---------- WebAuthn PRF key wrapping (Touch ID) ----------

/** Turns a 32-byte PRF output into an AES-GCM wrapping key. */
async function prfToKey(prfOutput) {
  const base = await subtle().importKey('raw', prfOutput, 'HKDF', false, ['deriveKey']);
  return subtle().deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: new Uint8Array(32),
      info: str2buf('sfdt/biometric-wrap/v1'),
    },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function wrapWithPrf(prfOutput, rawKeyB64) {
  const key = await prfToKey(prfOutput);
  const iv = randomBytes(12);
  const ct = await subtle().encrypt({ name: 'AES-GCM', iv }, key, str2buf(rawKeyB64));
  return { iv: buf2b64(iv), ciphertext: buf2b64(ct) };
}

export async function unwrapWithPrf(prfOutput, wrapped) {
  const key = await prfToKey(prfOutput);
  const pt = await subtle().decrypt(
    { name: 'AES-GCM', iv: b642buf(wrapped.iv) },
    key,
    b642buf(wrapped.ciphertext)
  );
  return new TextDecoder().decode(pt);
}

// ---------- OAuth PKCE ----------
export function randomCodeVerifier() {
  return buf2b64(randomBytes(32)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function codeChallengeFromVerifier(v) {
  const buf = await subtle().digest('SHA-256', new TextEncoder().encode(v));
  return buf2b64(buf).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// ---------- Recovery key generator ----------
export function generateRecoveryKey() {
  // 32-char alphabet so `byte % 32` has no modulo bias (5 bits x 24 chars = 120 bits).
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const arr = randomBytes(24);
  let key = '';
  for (let i = 0; i < 24; i++) {
    if (i > 0 && i % 4 === 0) key += '-';
    key += chars[arr[i] % chars.length];
  }
  return key;
}
