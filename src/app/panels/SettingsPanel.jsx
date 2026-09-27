import React, { useState, useEffect } from 'react';
import { useApp } from '../AppContext.jsx';
import * as storage from '../../lib/storage.js';
import { generateRecoveryKey } from '../../lib/crypto.js';

function Modal({ children, onClose }) {
  useEffect(() => {
    const handleKeyDown = e => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return (
    <div
      className="modal-backdrop"
      onClick={e => {
        if (e.target.className === 'modal-backdrop') onClose();
      }}
    >
      <div className="modal-card" role="dialog" aria-modal="true">
        {children}
      </div>
    </div>
  );
}

export function SettingsPanel() {
  const { toast } = useApp();
  const [settings, setSettings] = useState({});
  const [vaultMeta, setVaultMeta] = useState({});
  const [biometricEnabled, setBiometricEnabled] = useState(false);
  const [loading, setLoading] = useState(true);

  const [passModal, setPassModal] = useState(null); // { title, confirm, onSubmit, onCancel }
  const [wipeModalOpen, setWipeModalOpen] = useState(false);
  const [wipeConfirmText, setWipeConfirmText] = useState('');

  const loadData = async () => {
    setLoading(true);
    setSettings(await storage.getSettings());
    setVaultMeta(await storage.getVaultMeta());
    setBiometricEnabled(!!(await storage.getBiometricCred()));
    setLoading(false);
  };

  useEffect(() => {
    loadData();
  }, []);

  if (loading) return <div style={{ padding: '24px' }}>Loading...</div>;

  const handleApiChange = async e => {
    const val = e.target.value.trim() || 'v66.0';
    await storage.setSettings({ apiVersion: val });
    setSettings(s => ({ ...s, apiVersion: val }));
    toast('API version updated.', 'success');
  };

  const handleClientIdChange = async e => {
    const val = e.target.value.trim();
    await storage.setSettings({ clientId: val });
    setSettings(s => ({ ...s, clientId: val }));
    toast('Client ID updated.', 'success');
  };

  const handleThemeChange = async e => {
    const newTheme = e.target.value;
    await storage.setSettings({ theme: newTheme });
    setSettings(s => ({ ...s, theme: newTheme }));
    document.documentElement.className = 'theme-' + newTheme;
    toast('Theme updated.', 'success');
  };

  const handleAutoLockChange = async e => {
    const v = Math.max(1, Math.min(240, parseInt(e.target.value, 10) || 15));
    await storage.setSettings({ autoLockMinutes: v });
    setSettings(s => ({ ...s, autoLockMinutes: v }));
    toast('Auto-lock updated.', 'success');
  };

  const handleVaultToggle = async e => {
    const checked = e.target.checked;
    if (checked) {
      const newKey = generateRecoveryKey();
      setPassModal({
        title: 'Your Recovery Key',
        isRecoveryGen: true,
        recoveryKey: newKey,
        onSubmit: async () => {
          await storage.enableVault(newKey);
          await loadData();
          toast('Vault encrypted.', 'success');
        },
      });
    } else {
      setPassModal({
        title: 'Enter current Recovery Key to disable',
        confirm: false,
        onSubmit: async pass => {
          try {
            await storage.disableVault(pass);
            await loadData();
            toast('Vault encryption disabled.', 'success');
          } catch (err) {
            toast(err.message, 'error');
          }
        },
      });
    }
  };

  const handleBiometricToggle = async e => {
    if (!e.target.checked) {
      await storage.clearBiometricCred();
      setBiometricEnabled(false);
      toast('Biometric unlock disabled.', 'success');
      return;
    }

    setPassModal({
      title: 'Verify Recovery Key for Touch ID',
      confirm: false,
      onSubmit: async pass => {
        const ok = await storage.unlockVault(pass);
        if (!ok) {
          toast('Incorrect recovery key.', 'error');
          return;
        }

        try {
          const publicKey = {
            challenge: new Uint8Array(32),
            rp: { name: 'SF DevToolkit', id: chrome.runtime.id },
            user: {
              id: new Uint8Array(16),
              name: 'user',
              displayName: 'User',
            },
            pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
            authenticatorSelection: {
              authenticatorAttachment: 'platform',
              userVerification: 'required',
            },
            timeout: 60000,
          };
          window.crypto.getRandomValues(publicKey.challenge);
          window.crypto.getRandomValues(publicKey.user.id);

          const cred = await navigator.credentials.create({ publicKey });
          const credIdBase64 = btoa(String.fromCharCode.apply(null, new Uint8Array(cred.rawId)));

          await storage.setBiometricCred(credIdBase64, pass);
          setBiometricEnabled(true);
          toast('Touch ID enabled!', 'success');
        } catch (err) {
          toast('Touch ID setup failed.', 'error');
        }
      },
    });
  };

  const handleChangePass = () => {
    setPassModal({
      title: 'Enter current Recovery Key',
      confirm: false,
      onSubmit: async currentPass => {
        const ok = await storage.unlockVault(currentPass);
        if (!ok) {
          toast('Incorrect recovery key.', 'error');
          return;
        }
        const newKey = generateRecoveryKey();
        setPassModal({
          title: 'New Recovery Key',
          isRecoveryGen: true,
          recoveryKey: newKey,
          onSubmit: async () => {
            await storage.enableVault(newKey);
            toast('Recovery key updated.', 'success');
          },
        });
      },
    });
  };

  const handleClearCache = async () => {
    const orgs = await storage.getOrgs();
    for (const id of Object.keys(orgs)) await storage.clearMetadataCache(id);
    toast('Metadata cache cleared.', 'success');
  };

  const executeWipe = async () => {
    if (wipeConfirmText !== 'DELETE') {
      toast('Type "DELETE" exactly to confirm.', 'error');
      return;
    }
    await storage.wipeAllLocalData();
    location.reload();
  };

  return (
    <div style={{ paddingRight: '16px', paddingBottom: '40px' }}>
      <div className="panel-header">
        <div>
          <h1 className="panel-title">Settings</h1>
          <div className="panel-subtitle">
            Everything below is stored only in this browser profile.
          </div>
        </div>
      </div>

      <div className="settings-section">
        <h3>General</h3>
        <div className="section-desc">Global app settings and OAuth configuration.</div>
        <div className="settings-row">
          <div>
            <div className="settings-row-label">API version</div>
            <div className="settings-row-sub">
              e.g. v66.0 — bump this as Salesforce ships new releases
            </div>
          </div>
          <input
            style={{ width: '100px', textAlign: 'center' }}
            value={settings.apiVersion || 'v66.0'}
            onChange={e => setSettings({ ...settings, apiVersion: e.target.value })}
            onBlur={handleApiChange}
          />
        </div>
        <div className="settings-row">
          <div>
            <div className="settings-row-label">Salesforce Client ID (Consumer Key)</div>
            <div className="settings-row-sub">Required for connecting orgs via OAuth.</div>
          </div>
          <input
            style={{ width: '250px' }}
            value={settings.clientId || ''}
            onChange={e => setSettings({ ...settings, clientId: e.target.value })}
            onBlur={handleClientIdChange}
            placeholder="3MVG9..."
          />
        </div>
      </div>

      <div className="settings-section">
        <h3>Appearance</h3>
        <div className="section-desc">Customize the look and feel of the app.</div>
        <div className="settings-row">
          <div>
            <div className="settings-row-label">Theme</div>
            <div className="settings-row-sub">Choose your preferred color palette</div>
          </div>
          <select
            style={{ width: '140px' }}
            value={settings.theme || 'dark'}
            onChange={handleThemeChange}
          >
            <option value="linear">Linear (Sleek)</option>
            <option value="dark">Midnight (Default)</option>
            <option value="light">Alabaster Light</option>
            <option value="ocean">Ocean Blue</option>
            <option value="forest">Emerald Forest</option>
            <option value="sunset">Sunset Glow</option>
          </select>
        </div>
      </div>

      <div className="settings-section">
        <h3>Security &amp; vault</h3>
        <div className="section-desc">Optional local encryption for your stored OAuth tokens.</div>

        <div className="settings-row">
          <div>
            <div className="settings-row-label">Encrypt vault with a Recovery Key</div>
            <div className="settings-row-sub">
              AES-256-GCM, key derived with PBKDF2 (150k iterations)
            </div>
          </div>
          <label className="switch">
            <input type="checkbox" checked={!!vaultMeta.enabled} onChange={handleVaultToggle} />
            <span className="slider"></span>
          </label>
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-row-label">Auto-lock after inactivity</div>
            <div className="settings-row-sub">Only applies while the vault is encrypted</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <input
              type="number"
              min="1"
              max="240"
              style={{ width: '70px', textAlign: 'center' }}
              value={settings.autoLockMinutes || 15}
              onChange={e => setSettings({ ...settings, autoLockMinutes: e.target.value })}
              onBlur={handleAutoLockChange}
            />
            <span style={{ color: 'var(--text-dim)', fontSize: '12px' }}>minutes</span>
          </div>
        </div>

        <div
          className="settings-row"
          style={{
            opacity: vaultMeta.enabled ? 1 : 0.5,
            pointerEvents: vaultMeta.enabled ? 'auto' : 'none',
          }}
        >
          <div>
            <div className="settings-row-label">Enable Touch ID / Biometric Unlock</div>
            <div className="settings-row-sub">Quickly unlock vault without typing recovery key</div>
          </div>
          <label className="switch">
            <input
              type="checkbox"
              checked={biometricEnabled}
              onChange={handleBiometricToggle}
              disabled={!vaultMeta.enabled}
            />
            <span className="slider"></span>
          </label>
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-row-label">Regenerate Recovery Key</div>
            <div className="settings-row-sub">Requires your current recovery key</div>
          </div>
          <button
            className="btn btn-sm btn-ghost"
            disabled={!vaultMeta.enabled}
            onClick={handleChangePass}
          >
            Regenerate…
          </button>
        </div>
      </div>

      <div className="settings-section">
        <h3>Data management</h3>
        <div className="section-desc">
          Cached describe metadata is harmless to clear — it just gets refetched.
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-row-label">Clear cached object/field metadata</div>
            <div className="settings-row-sub">For all connected orgs</div>
          </div>
          <button className="btn btn-sm btn-ghost" onClick={handleClearCache}>
            Clear cache
          </button>
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-row-label" style={{ color: 'var(--danger)' }}>
              Wipe all local data
            </div>
            <div className="settings-row-sub">
              Disconnects every org and deletes saved queries, history, and settings. Cannot be
              undone.
            </div>
          </div>
          <button className="btn btn-sm btn-danger" onClick={() => setWipeModalOpen(true)}>
            Wipe everything
          </button>
        </div>
      </div>

      <div className="settings-section" style={{ borderBottom: 'none' }}>
        <h3>How this stays zero-trust</h3>
        <ul
          style={{
            fontSize: '12.5px',
            color: 'var(--text-dim)',
            lineHeight: '1.8',
            paddingLeft: '18px',
            margin: '0',
          }}
        >
          <li>
            Every API call goes straight from this browser tab to your Salesforce instance URL —
            there is no proxy, relay, or analytics server in between.
          </li>
          <li>
            OAuth uses Authorization Code + PKCE against your own Connected App. No client secret
            exists for this extension to leak.
          </li>
          <li>
            Tokens live in <code className="mono">chrome.storage.local</code> only — never{' '}
            <code className="mono">chrome.storage.sync</code>, so nothing is copied to a cloud
            account.
          </li>
          <li>
            Optional passphrase encryption (AES-256-GCM) protects tokens at rest; the passphrase
            itself is never persisted.
          </li>
          <li>
            Closing this tab clears all decrypted secrets from memory — that's the simplest possible
            lock.
          </li>
          <li>
            No telemetry, no error reporting service, no remote fonts or scripts. The extension's
            CSP blocks loading remote code entirely.
          </li>
        </ul>
        <div
          style={{
            marginTop: '14px',
            fontSize: '11px',
            color: 'var(--text-faint)',
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
          }}
        >
          <span>
            SF DevToolkit v{chrome.runtime.getManifest().version} • Built with ❤️ by{' '}
            <a
              href="https://github.com/geekymeeky"
              target="_blank"
              rel="noreferrer"
              style={{ color: 'var(--accent)', textDecoration: 'none' }}
            >
              Srijan (@geekymeeky)
            </a>
          </span>
          <a
            href="https://github.com/sponsors/geekymeeky"
            target="_blank"
            rel="noreferrer"
            className="btn btn-sm btn-ghost"
            style={{
              fontSize: '10px',
              padding: '4px 8px',
              height: 'auto',
              border: '1px solid var(--border)',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            <span>💖 Sponsor</span>
          </a>
        </div>
      </div>

      {passModal && (
        <Modal
          onClose={() => {
            setPassModal(null);
            passModal.onCancel?.();
          }}
        >
          <h2>{passModal.title}</h2>

          {passModal.isRecoveryGen ? (
            <div style={{ marginBottom: '24px' }}>
              <p
                style={{
                  color: 'var(--text-dim)',
                  fontSize: '13px',
                  lineHeight: 1.5,
                  marginBottom: '16px',
                }}
              >
                Please copy and save this Recovery Key in your password manager (e.g. 1Password).
                <br />
                <br />
                <strong style={{ color: 'var(--danger)' }}>
                  If you lose this key and Touch ID fails, your vault cannot be recovered.
                </strong>
              </p>
              <div
                style={{
                  background: 'var(--surface-solid)',
                  padding: '16px',
                  borderRadius: '8px',
                  border: '1px solid var(--border)',
                  textAlign: 'center',
                  fontFamily: 'var(--font-mono)',
                  fontSize: '20px',
                  letterSpacing: '1px',
                  userSelect: 'all',
                }}
              >
                {passModal.recoveryKey}
              </div>
            </div>
          ) : (
            <>
              <div className="form-row">
                <label>Recovery Key</label>
                <input id="passInput" type="password" autoComplete="off" autoFocus />
              </div>
              <div id="passError" className="lock-error" hidden></div>
            </>
          )}

          <div className="modal-actions">
            <button
              className="btn btn-ghost"
              onClick={() => {
                setPassModal(null);
                passModal.onCancel?.();
              }}
            >
              Cancel
            </button>
            <button
              className="btn btn-primary"
              onClick={async () => {
                if (passModal.isRecoveryGen) {
                  setPassModal(null);
                  await passModal.onSubmit();
                } else {
                  const pass = document.getElementById('passInput').value;
                  const errBox = document.getElementById('passError');
                  if (!pass || pass.length < 6) {
                    errBox.hidden = false;
                    errBox.textContent = 'Invalid key length.';
                    return;
                  }
                  setPassModal(null);
                  await passModal.onSubmit(pass);
                }
              }}
            >
              {passModal.isRecoveryGen ? 'I have saved this key' : 'Continue'}
            </button>
          </div>
        </Modal>
      )}

      {wipeModalOpen && (
        <Modal onClose={() => setWipeModalOpen(false)}>
          <h2 style={{ color: 'var(--danger)' }}>Wipe all local data?</h2>
          <p style={{ color: 'var(--text-dim)', fontSize: '12.5px' }}>
            This deletes every connected org, saved query, history entry, and setting in this
            browser. Type <strong>DELETE</strong> to confirm.
          </p>
          <input
            placeholder="DELETE"
            value={wipeConfirmText}
            onChange={e => setWipeConfirmText(e.target.value)}
          />
          <div className="modal-actions">
            <button className="btn btn-ghost" onClick={() => setWipeModalOpen(false)}>
              Cancel
            </button>
            <button className="btn btn-danger" onClick={executeWipe}>
              Wipe everything
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
