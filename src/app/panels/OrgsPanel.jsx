import React, { useState, useEffect } from 'react';
import { useApp } from '../AppContext.jsx';
import { Icon, EnvBadge } from '../icons.jsx';
import * as storage from '../../lib/storage.js';
import { unlockWithBiometric } from '../../lib/biometric.js';
import * as oauth from '../../lib/oauth.js';
import * as sfClient from '../../lib/sfClient.js';
import { scanAndCaptureActiveSession } from '../../lib/sessionScanner.js';

// Basic Modal Components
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

export function OrgsPanel({ param }) {
  const { toast, navigate, refreshOrgSwitcher } = useApp();
  const [orgs, setOrgs] = useState({});
  const [activeId, setActiveId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showAddModal, setShowAddModal] = useState(param === 'new');
  const [editOrg, setEditOrg] = useState(null);
  const [disconnectOrg, setDisconnectOrg] = useState(null);
  const [vaultEnabled, setVaultEnabled] = useState(false);
  const [editCreds, setEditCreds] = useState(null);
  const [isLocked, setIsLocked] = useState(false);
  const [unlockError, setUnlockError] = useState('');
  const [hasBiometric, setHasBiometric] = useState(false);

  const loadData = async () => {
    setLoading(true);
    const locked = await storage.isLocked();
    setIsLocked(locked);
    if (!locked) {
      setOrgs(await storage.getOrgs());
      const vMeta = await storage.getVaultMeta();
      setVaultEnabled(vMeta.enabled);
      setActiveId(await storage.getActiveOrgId());
    }
    setLoading(false);
  };

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    if (isLocked) {
      storage.getBiometricCred().then(cred => {
        if (cred) {
          setHasBiometric(true);
          // Auto-trigger biometric unlock on load
          handleBiometricUnlock(cred);
        }
      });
    }
  }, [isLocked]);

  const handleBiometricUnlock = async (cred = null) => {
    if (await unlockWithBiometric(cred)) {
      setUnlockError('');
      loadData();
      refreshOrgSwitcher();
    }
  };

  const handleSetActive = async (id, label) => {
    await storage.setActiveOrgId(id);
    await refreshOrgSwitcher();
    await loadData();
    toast(`Switched to ${label}`, 'success');
  };

  const handleQuery = async id => {
    await storage.setActiveOrgId(id);
    await refreshOrgSwitcher();
    navigate('query');
  };

  const handleDisconnect = async () => {
    if (!disconnectOrg) return;
    try {
      const tokens = await storage.getTokens(disconnectOrg.id);
      if (tokens)
        await oauth.revoke({ loginHost: tokens.loginHost, accessToken: tokens.accessToken });
    } catch {}
    await storage.deleteOrg(disconnectOrg.id);
    await storage.clearMetadataCache(disconnectOrg.id);
    await refreshOrgSwitcher();
    await loadData();
    toast(`Disconnected ${disconnectOrg.label}`);
    setDisconnectOrg(null);
  };

  const captureActiveSessions = async () => {
    await scanAndCaptureActiveSession(false, toast);
    await refreshOrgSwitcher();
    await loadData();
  };

  const ids = Object.keys(orgs);
  const groups = {};
  for (const id of ids) {
    const org = orgs[id];
    const g = org.group || 'Ungrouped';
    if (!groups[g]) groups[g] = [];
    groups[g].push(org);
  }

  const sortedGroups = Object.keys(groups).sort((a, b) => {
    if (a === 'Ungrouped') return 1;
    if (b === 'Ungrouped') return -1;
    return a.localeCompare(b);
  });

  const handleUnlock = async e => {
    e.preventDefault();
    const pass = e.target.elements.passphrase.value;
    if (await storage.unlockVault(pass)) {
      setUnlockError('');
      loadData();
      refreshOrgSwitcher();
    } else {
      setUnlockError('Incorrect recovery key.');
    }
  };

  if (isLocked) {
    return (
      <div
        style={{ padding: '60px 20px', textAlign: 'center', maxWidth: '340px', margin: '0 auto' }}
      >
        <h2 style={{ fontSize: '18px', marginBottom: '8px' }}>Vault is locked</h2>
        <p style={{ color: 'var(--text-dim)', marginBottom: '24px', fontSize: '13px' }}>
          Enter your Recovery Key to manage your saved orgs.
        </p>
        <form
          onSubmit={handleUnlock}
          style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}
        >
          <input
            type="password"
            name="passphrase"
            placeholder="Recovery Key (e.g. XXXX-XXXX...)"
            autoFocus
            required
          />
          {unlockError && (
            <div style={{ color: 'var(--warn)', fontSize: '12px' }}>{unlockError}</div>
          )}
          <button type="submit" className="btn btn-primary" style={{ justifyContent: 'center' }}>
            Unlock Vault
          </button>

          {hasBiometric && (
            <>
              <div style={{ display: 'flex', alignItems: 'center', margin: '8px 0' }}>
                <div style={{ flex: 1, height: '1px', background: 'var(--border-soft)' }}></div>
                <span style={{ margin: '0 12px', fontSize: '12px', color: 'var(--text-faint)' }}>
                  OR
                </span>
                <div style={{ flex: 1, height: '1px', background: 'var(--border-soft)' }}></div>
              </div>
              <button
                type="button"
                className="btn btn-ghost"
                style={{ justifyContent: 'center', border: '1px solid var(--border)' }}
                onClick={() => handleBiometricUnlock()}
              >
                Unlock with Touch ID
              </button>
            </>
          )}
        </form>
      </div>
    );
  }

  return (
    <>
      <div className="panel-header">
        <div>
          <h1 className="panel-title">Orgs</h1>
          <div className="panel-subtitle">
            Connect via OAuth 2.0 PKCE, or capture your active browser session.
          </div>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button className="btn btn-ghost" onClick={captureActiveSessions}>
            Capture Active Session
          </button>
          <button
            className="btn btn-primary"
            onClick={async () => {
              if (vaultEnabled) setEditCreds({});
              setEditOrg({
                isNew: true,
                label: '',
                env: 'sandbox',
                tags: [],
                id: 'new_' + Date.now(),
              });
            }}
          >
            + Add org
          </button>
        </div>
      </div>

      <div id="orgCardGrid">
        {loading ? (
          <div style={{ padding: '24px' }}>Loading...</div>
        ) : ids.length === 0 ? (
          <div className="empty-state">
            <h3>No orgs connected</h3>
            <p
              style={{
                maxWidth: '400px',
                margin: '0 auto',
                lineHeight: '1.5',
                marginBottom: '24px',
              }}
            >
              Connect your first Salesforce org to start running queries, browsing metadata, and
              exporting data. Everything stays securely on your machine.
            </p>
            <div style={{ display: 'flex', gap: '12px', justifyContent: 'center' }}>
              <button
                className="btn btn-primary"
                onClick={captureActiveSessions}
                style={{ padding: '10px 20px', fontSize: '14px' }}
              >
                <Icon name="zap" size={14} /> Capture active session
              </button>
              <button
                className="btn btn-ghost"
                onClick={async () => {
                  if (vaultEnabled) setEditCreds({});
                  setEditOrg({
                    isNew: true,
                    label: '',
                    env: 'sandbox',
                    tags: [],
                    id: 'new_' + Date.now(),
                  });
                }}
              >
                Connect via OAuth
              </button>
            </div>
          </div>
        ) : (
          sortedGroups.map(g => (
            <div key={g} style={{ marginBottom: '24px' }}>
              <h2 style={{ marginBottom: '12px', fontSize: '15px', color: 'var(--text)' }}>
                {g === 'Ungrouped' ? 'Other Orgs' : g}
              </h2>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(450px, 1fr))',
                  gap: '12px',
                }}
              >
                {groups[g].map(org => {
                  return (
                    <div
                      key={org.id}
                      style={{
                        position: 'relative',
                        display: 'flex',
                        flexDirection: 'column',
                        background: org.id === activeId ? 'var(--surface-solid)' : 'var(--surface)',
                        borderRadius: 'var(--radius-lg)',
                        padding: '20px',
                        border: `1px solid ${org.id === activeId ? 'var(--accent)' : 'var(--border-soft)'}`,
                        boxShadow:
                          org.id === activeId ? 'var(--shadow-pop)' : 'var(--shadow-glass)',
                        transition: 'all 0.2s ease',
                        overflow: 'hidden',
                      }}
                    >
                      {org.id === activeId && (
                        <div
                          style={{
                            position: 'absolute',
                            top: 0,
                            left: 0,
                            right: 0,
                            height: '3px',
                            background: 'var(--accent)',
                          }}
                        />
                      )}

                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'flex-start',
                          gap: '12px',
                        }}
                      >
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div
                            style={{
                              fontWeight: 600,
                              fontSize: '15px',
                              color: 'var(--text)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {org.label}
                          </div>
                          <div
                            style={{
                              fontSize: '12.5px',
                              color: 'var(--text-dim)',
                              marginTop: '4px',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {org.username || 'Active Session'}
                          </div>
                        </div>
                        <EnvBadge env={org.env} />
                      </div>

                      {org.tags && org.tags.length > 0 && (
                        <div
                          style={{
                            display: 'flex',
                            flexWrap: 'wrap',
                            gap: '6px',
                            marginTop: '12px',
                          }}
                        >
                          {org.tags.map(t => (
                            <span
                              key={t}
                              className="pill"
                              style={{
                                background: 'transparent',
                                color: 'var(--text-dim)',
                                border: '1px solid var(--border-soft)',
                                fontSize: '10.5px',
                                padding: '2px 8px',
                              }}
                            >
                              {t}
                            </span>
                          ))}
                        </div>
                      )}

                      <div style={{ flex: 1 }}></div>

                      <div
                        style={{
                          marginTop: '16px',
                          paddingTop: '16px',
                          borderTop: '1px solid var(--border-soft)',
                        }}
                      >
                        <div
                          style={{
                            fontFamily: 'var(--font-mono)',
                            fontSize: '11px',
                            color: 'var(--text-dim)',
                            wordBreak: 'break-all',
                            marginBottom: '4px',
                          }}
                        >
                          {org.instanceUrl ? org.instanceUrl.replace(/^https?:\/\//, '') : ''}
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--text-faint)' }}>
                          Connected {new Date(org.createdAt).toLocaleDateString()}
                        </div>
                      </div>

                      <div
                        style={{
                          display: 'flex',
                          gap: '8px',
                          marginTop: '16px',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                        }}
                      >
                        <div style={{ display: 'flex', gap: '8px' }}>
                          {org.id === activeId ? (
                            <span
                              className="pill"
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                height: '26px',
                                background: 'var(--accent)',
                                color: 'white',
                                border: 'none',
                              }}
                            >
                              <Icon name="check" size={12} /> Active
                            </span>
                          ) : (
                            <button
                              className="btn btn-sm btn-ghost"
                              style={{ border: '1px solid var(--border)' }}
                              onClick={() => handleSetActive(org.id, org.label)}
                            >
                              Set active
                            </button>
                          )}
                          <button
                            className="btn btn-sm btn-ghost"
                            style={{ border: '1px solid var(--border-soft)' }}
                            onClick={() => handleQuery(org.id)}
                          >
                            Query →
                          </button>
                          <button
                            className="btn btn-sm btn-ghost"
                            style={{ border: '1px solid var(--border-soft)' }}
                            onClick={async () => {
                              try {
                                toast('Launching...', 'success');
                                const how = await sfClient.smartLaunch(org.id);
                                if (how === 'login-page')
                                  toast('No active session — opened the login page.', 'info');
                              } catch (e) {
                                toast(e.message, 'error');
                              }
                            }}
                          >
                            Launch ↗
                          </button>
                          <button
                            className="btn btn-sm btn-ghost"
                            style={{ border: '1px solid var(--border-soft)' }}
                            onClick={async () => {
                              try {
                                toast('Launching incognito...', 'success');
                                const how = await sfClient.smartLaunch(org.id, true);
                                if (how === 'login-page')
                                  toast('No active session — opened the login page.', 'info');
                              } catch (e) {
                                toast(e.message, 'error');
                              }
                            }}
                            title="Launch in Incognito"
                          >
                            <Icon name="eyeOff" size={14} />
                          </button>
                        </div>
                        <div style={{ display: 'flex', gap: '6px' }}>
                          <button
                            className="btn btn-sm btn-ghost"
                            style={{ padding: '5px 10px' }}
                            onClick={async () => {
                              if (vaultEnabled) {
                                const c = await storage.getCredentials(org.id);
                                setEditCreds(c || {});
                              } else {
                                setEditCreds({});
                              }
                              setEditOrg(org);
                            }}
                          >
                            Edit
                          </button>
                          <button
                            className="btn btn-sm btn-danger"
                            style={{ padding: '5px 10px', background: 'transparent' }}
                            onClick={() => setDisconnectOrg(org)}
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>

      {disconnectOrg && (
        <Modal onClose={() => setDisconnectOrg(null)}>
          <h2>Disconnect "{disconnectOrg.label}"?</h2>
          <p style={{ color: 'var(--text-dim)', fontSize: '12.5px' }}>
            This revokes the token with Salesforce and deletes everything stored locally for this
            org.
          </p>
          <div className="modal-actions">
            <button className="btn btn-ghost" onClick={() => setDisconnectOrg(null)}>
              Cancel
            </button>
            <button className="btn btn-danger" onClick={handleDisconnect}>
              Disconnect
            </button>
          </div>
        </Modal>
      )}

      {editOrg && (
        <Modal onClose={() => setEditOrg(null)}>
          <h2>{editOrg.isNew ? 'Add Org' : 'Edit Org'}</h2>
          <div
            key={editOrg.id || 'new'}
            style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '16px' }}
          >
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <span style={{ fontSize: '12px', color: 'var(--text-dim)', fontWeight: 600 }}>
                Alias / Label
              </span>
              <input type="text" defaultValue={editOrg.label} id="editOrgLabel" />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <span style={{ fontSize: '12px', color: 'var(--text-dim)', fontWeight: 600 }}>
                Group
              </span>
              <input
                type="text"
                defaultValue={editOrg.group || ''}
                id="editOrgGroup"
                placeholder="e.g. Acme Corp"
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <span style={{ fontSize: '12px', color: 'var(--text-dim)', fontWeight: 600 }}>
                Environment
              </span>
              <select defaultValue={editOrg.env} id="editOrgEnv">
                <option value="production">Production</option>
                <option value="sandbox">Sandbox</option>
                <option value="scratch">Scratch Org</option>
                <option value="custom">Custom</option>
              </select>
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <span style={{ fontSize: '12px', color: 'var(--text-dim)', fontWeight: 600 }}>
                Tags (comma separated)
              </span>
              <input
                type="text"
                defaultValue={(editOrg.tags || []).join(', ')}
                id="editOrgTags"
                placeholder="e.g. dev, core"
              />
            </label>

            <label
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 10,
                marginTop: 12,
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                id="editOrgReadOnly"
                defaultChecked={!!editOrg.readOnly}
                style={{ marginTop: 2 }}
              />
              <span>
                <span style={{ fontWeight: 600 }}>Read-only</span>
                <span style={{ display: 'block', fontSize: 11.5, color: 'var(--text-dim)' }}>
                  Block every change to data and metadata from DevToolkit (edits, imports, deletes,
                  anonymous Apex, deploys). Queries and exports still work.
                </span>
              </span>
            </label>

            {vaultEnabled && (
              <div
                style={{
                  marginTop: '12px',
                  padding: '12px',
                  background: 'var(--surface)',
                  borderRadius: '6px',
                  border: '1px solid var(--border)',
                }}
              >
                <h3 style={{ fontSize: '13px', margin: '0 0 8px 0' }}>
                  Credentials Vault (Optional)
                </h3>
                <p style={{ fontSize: '11.5px', color: 'var(--text-dim)', marginBottom: '12px' }}>
                  Stored in encrypted vault for Smart Launch fallback.
                </p>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <input
                    type="text"
                    id="editOrgUsername"
                    defaultValue={editCreds?.username || ''}
                    placeholder="Username"
                  />
                  <input
                    type="password"
                    id="editOrgPassword"
                    defaultValue={editCreds?.password || ''}
                    placeholder="Password"
                  />
                  <input
                    type="password"
                    id="editOrgSecToken"
                    defaultValue={editCreds?.securityToken || ''}
                    placeholder="Security Token (if required)"
                  />
                </div>
              </div>
            )}
          </div>
          <div className="modal-actions" style={{ marginTop: '24px' }}>
            <button className="btn btn-ghost" onClick={() => setEditOrg(null)}>
              Cancel
            </button>
            <button
              className="btn btn-primary"
              onClick={async () => {
                const settings = await storage.getSettings();
                const clientId = settings.clientId;

                if (editOrg.isNew && !clientId) {
                  toast('Please configure your Client ID in Settings first.', 'error');
                  setEditOrg(null);
                  navigate('settings');
                  return;
                }

                const updated = {
                  ...editOrg,
                  label: document.getElementById('editOrgLabel').value.trim() || editOrg.label,
                  group: document.getElementById('editOrgGroup').value.trim() || null,
                  env: document.getElementById('editOrgEnv').value,

                  tags: document
                    .getElementById('editOrgTags')
                    .value.split(',')
                    .map(s => s.trim())
                    .filter(Boolean),
                  readOnly: document.getElementById('editOrgReadOnly').checked,
                };

                let newTokens = null;

                if (editOrg.isNew) {
                  try {
                    toast('Opening Salesforce login...', 'info');
                    newTokens = await oauth.login({ env: updated.env, clientId });
                    updated.id = Math.random().toString(36).slice(2);
                    updated.createdAt = Date.now();
                    updated.instanceUrl = newTokens.instanceUrl;

                    try {
                      const identity = await oauth.fetchIdentity(
                        newTokens.identityUrl,
                        newTokens.accessToken
                      );
                      if (identity) updated.username = identity.username;

                      const orgRes = await fetch(
                        `${newTokens.instanceUrl}${await sfClient.dataPath(`/query/?q=${encodeURIComponent('SELECT Id, Name, IsSandbox FROM Organization LIMIT 1')}`)}`,
                        {
                          headers: { Authorization: `Bearer ${newTokens.accessToken}` },
                        }
                      );
                      if (orgRes.ok) {
                        const orgData = await orgRes.json();
                        const first = orgData.records?.[0];
                        if (first?.Name && (!updated.label || updated.label === 'New Org')) {
                          updated.label = first.Name;
                        }
                      }
                    } catch (e) {}

                    delete updated.isNew;
                  } catch (e) {
                    toast(e.message, 'error');
                    return;
                  }
                }

                await storage.saveOrg(updated);

                if (newTokens) {
                  await storage.setTokens(updated.id, newTokens);
                }

                if (vaultEnabled) {
                  const u = document.getElementById('editOrgUsername')?.value.trim();
                  const p = document.getElementById('editOrgPassword')?.value;
                  const s = document.getElementById('editOrgSecToken')?.value;
                  if (u || p) {
                    await storage.setCredentials(updated.id, u, p, s);
                  } else if (!editOrg.isNew) {
                    await storage.setCredentials(updated.id, null, null, null); // clear
                  }
                }

                setEditOrg(null);

                await loadData();
                toast(editOrg.isNew ? 'Org connected via OAuth' : 'Org updated', 'success');
              }}
            >
              Save Changes
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
