// src/lib/crypto.js

export function randomSalt(len = 16) {
  const arr = new Uint8Array(len);
  window.crypto.getRandomValues(arr);
  return arr;
}

function str2buf(str) {
  return new TextEncoder().encode(str);
}
function buf2b64(buf) {
  return btoa(String.fromCharCode.apply(null, new Uint8Array(buf)));
}
function b642buf(b64) {
  return Uint8Array.from(atob(b64), c => c.charCodeAt(0));
}

async function deriveKey(passphrase, saltBuf) {
  const material = await window.crypto.subtle.importKey(
    'raw',
    str2buf(passphrase),
    { name: 'PBKDF2' },
    false,
    ['deriveBits', 'deriveKey']
  );
  return window.crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: saltBuf, iterations: 150000, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function makeVerifier(passphrase, saltBuf) {
  const material = await window.crypto.subtle.importKey(
    'raw',
    str2buf(passphrase),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const hashBits = await window.crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBuf, iterations: 150000, hash: 'SHA-256' },
    material,
    256
  );
  return { salt: buf2b64(saltBuf), hash: buf2b64(hashBits) };
}

export async function verifyPassphrase(passphrase, verifier) {
  const saltBuf = b642buf(verifier.salt);
  const material = await window.crypto.subtle.importKey(
    'raw',
    str2buf(passphrase),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const hashBits = await window.crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBuf, iterations: 150000, hash: 'SHA-256' },
    material,
    256
  );
  return buf2b64(hashBits) === verifier.hash;
}

export async function encryptWithPassphrase(dataObj, passphrase, saltBuf) {
  const key = await deriveKey(passphrase, saltBuf);
  const iv = randomSalt(12);
  const jsonStr = JSON.stringify(dataObj);
  const ciphertextBuf = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv },
    key,
    str2buf(jsonStr)
  );
  return {
    v: 1,
    ciphertext: buf2b64(ciphertextBuf),
    iv: buf2b64(iv),
    salt: buf2b64(saltBuf),
  };
}

export async function decryptWithPassphrase(record, passphrase) {
  const saltBuf = b642buf(record.salt);
  const ivBuf = b642buf(record.iv);
  const key = await deriveKey(passphrase, saltBuf);
  const decryptedBuf = await window.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: ivBuf },
    key,
    b642buf(record.ciphertext)
  );
  const jsonStr = new TextDecoder().decode(decryptedBuf);
  return JSON.parse(jsonStr);
}

// OAuth PKCE
export function randomCodeVerifier() {
  const arr = new Uint8Array(32);
  window.crypto.getRandomValues(arr);
  return btoa(String.fromCharCode.apply(null, arr))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export async function codeChallengeFromVerifier(v) {
  const buf = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(v));
  return btoa(String.fromCharCode.apply(null, new Uint8Array(buf)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

// Recovery Key Generator
export function generateRecoveryKey() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ234567';
  const arr = new Uint8Array(24);
  window.crypto.getRandomValues(arr);
  let key = '';
  for (let i = 0; i < 24; i++) {
    if (i > 0 && i % 4 === 0) key += '-';
    key += chars[arr[i] % chars.length];
  }
  return key;
}
