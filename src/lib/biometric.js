// src/lib/biometric.js
// Touch ID / platform-authenticator unlock built on the WebAuthn PRF extension.
//
// The authenticator derives a secret (PRF output) from a per-enrollment salt, but only
// after user verification (fingerprint). We use that secret to wrap the vault key, so
// what sits on disk is useless without the authenticator. Earlier versions stored the
// passphrase itself in plaintext, which defeated the vault encryption entirely.

import * as storage from './storage.js';
import { randomBytes, buf2b64, b642buf, wrapWithPrf, unwrapWithPrf } from './crypto.js';

const NOT_SUPPORTED =
  "This device's authenticator doesn't support the WebAuthn PRF extension, which Touch ID " +
  'unlock needs to protect your vault. Use your recovery key instead.';

function prfFirst(credential) {
  const res = credential?.getClientExtensionResults?.()?.prf?.results?.first;
  return res ? new Uint8Array(res) : null;
}

async function evalPrf(credIdB64, prfSaltB64) {
  const assertion = await navigator.credentials.get({
    publicKey: {
      challenge: randomBytes(32),
      rpId: chrome.runtime.id,
      allowCredentials: [{ id: b642buf(credIdB64), type: 'public-key' }],
      userVerification: 'required',
      timeout: 60000,
      extensions: { prf: { eval: { first: b642buf(prfSaltB64) } } },
    },
  });
  return prfFirst(assertion);
}

/** Enroll Touch ID for the currently unlocked vault. Throws with a readable message. */
export async function enableBiometric() {
  const rawKey = storage.getUnlockedVaultKey();
  if (!rawKey) throw new Error('Unlock the vault first.');

  const prfSalt = buf2b64(randomBytes(32));
  const cred = await navigator.credentials.create({
    publicKey: {
      challenge: randomBytes(32),
      rp: { name: 'SF DevToolkit', id: chrome.runtime.id },
      user: { id: randomBytes(16), name: 'user', displayName: 'SF DevToolkit vault' },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'required',
        residentKey: 'discouraged',
      },
      timeout: 60000,
      extensions: { prf: { eval: { first: b642buf(prfSalt) } } },
    },
  });

  const ext = cred.getClientExtensionResults?.() || {};
  if (!ext.prf || ext.prf.enabled === false) throw new Error(NOT_SUPPORTED);

  const credId = buf2b64(cred.rawId);
  // Some authenticators return the PRF output at creation; others only on assertion.
  let secret = prfFirst(cred);
  if (!secret) secret = await evalPrf(credId, prfSalt);
  if (!secret) throw new Error(NOT_SUPPORTED);

  const wrapped = await wrapWithPrf(secret, rawKey);
  await storage.setBiometricCred({ id: credId, prfSalt, wrapped });
}

/**
 * Prompt for Touch ID and unlock the vault.
 * @returns {Promise<boolean>} true if unlocked; false if cancelled or failed.
 */
export async function unlockWithBiometric(cred = null) {
  try {
    if (!cred) cred = await storage.getBiometricCred();
    if (!cred) return false;
    const secret = await evalPrf(cred.id, cred.prfSalt);
    if (!secret) return false;
    const rawKey = await unwrapWithPrf(secret, cred.wrapped);
    return await storage.unlockWithKey(rawKey);
  } catch (err) {
    console.warn('Biometric unlock cancelled or failed', err);
    return false;
  }
}
