// Vault crypto, migration from 1.4.0, token persistence rules.
import { describe, it, expect, vi, beforeAll } from 'vitest';

const local = () => chrome.storage.local;
const sess = () => chrome.storage.session;

/** A fresh copy of storage.js, like a separate extension page (tab, popup, worker). */
async function freshContext() {
  vi.resetModules();
  return import('../src/lib/storage.js');
}

const PASS = 'ABCD-EFGH-JKLM-NPQR-STUV-WXYZ';
const TOKENS = {
  org1: {
    accessToken: 'AT1',
    refreshToken: 'RT1',
    instanceUrl: 'https://a.my.salesforce.com',
    credentials: { username: 'u', password: 'p&<>', securityToken: 't' },
  },
};

describe('vault migration from 1.4.0', () => {
  beforeAll(() => {
    local()._reset();
    sess()._reset();
  });

  it('documents the 1.4.0 bug: the stored verifier was the AES key', async () => {
    const old = await import('./fixtures/v1/storage.js');
    await old.loadSession();
    await old.loadUnencryptedTokensIfAny();
    for (const [id, t] of Object.entries(TOKENS)) await old.setTokens(id, t);
    await old.enableVault(PASS);
    const { vaultMeta, tokenVault } = local()._data();
    const b = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
    const key = await crypto.subtle.importKey('raw', b(vaultMeta.verifier.hash), 'AES-GCM', false, [
      'decrypt',
    ]);
    const pt = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: b(tokenVault.iv) },
      key,
      b(tokenVault.ciphertext)
    );
    expect(JSON.parse(new TextDecoder().decode(pt)).org1.accessToken).toBe('AT1');
    await old.setBiometricCred('credid', PASS);
    expect(local()._data().biometricCred.passphrase).toBe(PASS);
    expect(sess()._data().passphrase).toBe(PASS);
  });

  it('forces a re-lock of a 1.4.0 session and drops the stored passphrase', async () => {
    const s = await freshContext();
    await s.loadSession();
    expect(await s.isLocked()).toBe(true);
    expect('passphrase' in sess()._data()).toBe(false);
  });

  it('deletes legacy Touch ID records', async () => {
    const s = await freshContext();
    expect((await s.runSecurityMigrations()).biometric).toBe(true);
    expect(local()._data().biometricCred).toBeUndefined();
  });

  it('rejects a wrong passphrase without migrating', async () => {
    sess()._reset();
    const s = await freshContext();
    await s.loadSession();
    expect(await s.unlockVault('WRONG-KEY')).toBe(false);
    expect(local()._data().vaultMeta.version).toBeUndefined();
  });

  it('migrates v1 to v2 on unlock and keeps tokens', async () => {
    sess()._reset();
    const s = await freshContext();
    await s.loadSession();
    expect(await s.unlockVault(PASS)).toBe(true);
    const { vaultMeta, tokenVault } = local()._data();
    expect(vaultMeta.version).toBe(2);
    expect(vaultMeta.iterations).toBe(600000);
    expect(tokenVault.v).toBe(2);
    expect((await s.getTokens('org1')).refreshToken).toBe('RT1');
    // The 1.4.0 vault held a saved Salesforce password: unlocking removes it.
    expect((await s.getTokens('org1')).credentials).toBeUndefined();
    expect(JSON.stringify(sess()._data())).not.toContain('p&<>');
    const sd = sess()._data();
    expect(sd.vaultKey).toBeTruthy();
    expect(JSON.stringify(sd)).not.toContain(PASS);
    expect(JSON.stringify(local()._data())).not.toContain(PASS);
    expect(vaultMeta.verifier).not.toBe(sd.vaultKey);
  });

  it('cannot decrypt the vault with the stored v2 verifier', async () => {
    const { vaultMeta, tokenVault } = local()._data();
    const c = await import('../src/lib/crypto.js');
    await expect(c.decryptWithKey(tokenVault, vaultMeta.verifier)).rejects.toThrow();
  });

  it('shares an unlock across contexts and persists from any of them', async () => {
    const s = await freshContext();
    await s.loadSession();
    await s.lockVault();
    sess()._reset();
    const s2 = await freshContext();
    await s2.loadSession();
    expect(await s2.isLocked()).toBe(true);
    expect(await s2.unlockVault('nope')).toBe(false);
    expect(await s2.unlockVault(PASS)).toBe(true);
    const s3 = await freshContext();
    await s3.loadSession();
    expect(await s3.isLocked()).toBe(false);
    await s3.setTokens('org2', { accessToken: 'AT2', refreshToken: 'RT2' });
    sess()._reset();
    const s4 = await freshContext();
    await s4.loadSession();
    expect(await s4.unlockVault(PASS)).toBe(true);
    expect((await s4.getTokens('org2')).accessToken).toBe('AT2');
  });

  it('unlocks with the raw key (Touch ID path) and rejects a wrong key', async () => {
    const key = sess()._data().vaultKey;
    sess()._reset();
    const s = await freshContext();
    await s.loadSession();
    const c = await import('../src/lib/crypto.js');
    expect(await s.unlockWithKey(c.buf2b64(c.randomBytes(32)))).toBe(false);
    expect(await s.unlockWithKey(key)).toBe(true);
  });

  it('round-trips PRF key wrapping', async () => {
    const c = await import('../src/lib/crypto.js');
    const prf = c.randomBytes(32);
    const w = await c.wrapWithPrf(prf, 'SECRETKEY');
    expect(await c.unwrapWithPrf(prf, w)).toBe('SECRETKEY');
    await expect(c.unwrapWithPrf(c.randomBytes(32), w)).rejects.toThrow();
  });

  it('never persists captured sessions or lets them shadow OAuth tokens', async () => {
    const s = await freshContext();
    await s.loadSession();
    await s.setEphemeralTokens('org1', { accessToken: 'SID' });
    await s.setEphemeralTokens('orgS', { accessToken: 'SID2' });
    await s.setTokens('org3', { accessToken: 'AT3', refreshToken: 'RT3' });
    const c = await import('../src/lib/crypto.js');
    const disk = await c.decryptWithKey(local()._data().tokenVault, sess()._data().vaultKey);
    expect(disk.orgS).toBeUndefined();
    expect(disk.org3).toBeTruthy();
    sess()._reset();
    const s2 = await freshContext();
    await s2.loadSession();
    await s2.setEphemeralTokens('org1', { accessToken: 'SID-again' });
    expect(await s2.unlockVault(PASS)).toBe(true);
    expect((await s2.getTokens('org1')).refreshToken).toBe('RT1');
  });

  it('clears Touch ID enrollment when re-keying', async () => {
    const s = await freshContext();
    await s.loadSession();
    await s.setBiometricCred({ id: 'x', prfSalt: 'y', wrapped: { iv: 'a', ciphertext: 'b' } });
    expect(await s.getBiometricCred()).toBeTruthy();
    await s.enableVault('NEW-KEY-1234');
    expect(await s.getBiometricCred()).toBeNull();
    expect(await s.unlockVault('NEW-KEY-1234')).toBe(true);
  });

  it('drops passwords when the vault is turned off', async () => {
    const s = await freshContext();
    await s.loadSession();
    await s.disableVault('NEW-KEY-1234');
    const disk = local()._data().tokenVault;
    expect(disk.v).toBeUndefined();
    expect(disk.org1.refreshToken).toBe('RT1');
    expect(disk.org1.credentials).toBeUndefined();
    expect(JSON.stringify(disk)).not.toContain('p&<>');
  });

  it('has no way to save a password, and never persists one passed with tokens', async () => {
    const s = await freshContext();
    await s.loadSession();
    expect(s.setCredentials).toBeUndefined();
    expect(s.getCredentials).toBeUndefined();
    await s.setTokens('org2', { accessToken: 'AT2', credentials: { password: 'nope' } });
    expect((await s.getTokens('org2')).credentials).toBeUndefined();
    expect(JSON.stringify(local()._data())).not.toContain('nope');
  });

  it('migration strips plaintext passwords left by older versions', async () => {
    const s = await freshContext();
    await s.loadSession();
    const raw = local()._data().tokenVault;
    raw.org1.credentials = { username: 'u', password: 'leak' };
    raw.pwOnly = { credentials: { username: 'u', password: 'leak2' } };
    await local().set({ tokenVault: raw });
    expect((await s.runSecurityMigrations()).passwords).toBe(2);
    const after = local()._data().tokenVault;
    expect(after.org1.refreshToken).toBe('RT1');
    expect(after.pwOnly).toBeUndefined();
    expect(JSON.stringify(local()._data())).not.toContain('leak');
  });

  it('strips a password from an encrypted vault the next time it is unlocked', async () => {
    let s = await freshContext();
    await s.loadSession();
    await s.enableVault('KEY-2222-3333');
    // Put a password into the encrypted vault the way 2.2.1 could.
    const { encryptWithKey, decryptWithKey } = await import('../src/lib/crypto.js');
    const key = s.getUnlockedVaultKey();
    const inner = await decryptWithKey(local()._data().tokenVault, key);
    inner.org1.credentials = { username: 'u', password: 'vaulted' };
    await local().set({ tokenVault: await encryptWithKey(inner, key) });
    await s.lockVault();

    s = await freshContext();
    await s.loadSession();
    expect(await s.unlockVault('KEY-2222-3333')).toBe(true);
    const disk = await decryptWithKey(local()._data().tokenVault, s.getUnlockedVaultKey());
    expect(disk.org1.accessToken).toBe('AT1');
    expect(disk.org1.credentials).toBeUndefined();
    expect(JSON.stringify(sess()._data())).not.toContain('vaulted');
  });
});
