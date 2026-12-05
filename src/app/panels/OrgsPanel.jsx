import React, { useState, useEffect } from 'react';
import { useApp } from '../AppContext.jsx';
import { Icon, EnvBadge } from '../icons.jsx';
import * as storage from '../../lib/storage.js';
import { unlockWithBiometric } from '../../lib/biometric.js';
import * as oauth from '../../lib/oauth.js';
import * as sfClient from '../../lib/sfClient.js';
import { scanAndCaptureActiveSession } from '../../lib/sessionScanner.js';
import { Dialog as Modal } from '../Dialog.jsx';
import { sortOrgs } from '../../lib/orgSort.js';
import { OrgEditDialog } from './OrgEditDialog.jsx';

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
  const [sortBy, setSortBy] = useState(() => localStorage.getItem('sf_orgs_sort') || 'recent');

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
  for (const g of Object.keys(groups)) groups[g] = sortOrgs(groups[g], sortBy);

  const toggleFavorite = async org => {
    await storage.saveOrg({ ...org, favorite: !org.favorite });
    await loadData();
    await refreshOrgSwitcher();
  };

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
          <>
            <div className="orgs-sort">
              <label>
                Sort{' '}
                <select
                  aria-label="Sort orgs"
                  value={sortBy}
                  onChange={e => {
                    setSortBy(e.target.value);
                    localStorage.setItem('sf_orgs_sort', e.target.value);
                  }}
                >
                  <option value="recent">Recently used</option>
                  <option value="name">Name</option>
                </select>
              </label>
              <span className="sec-dim">Favorites first</span>
            </div>
            {sortedGroups.map(g => (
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
                          background:
                            org.id === activeId ? 'var(--surface-solid)' : 'var(--surface)',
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
                              <button
                                className={`fav-btn ${org.favorite ? 'on' : ''}`}
                                aria-pressed={!!org.favorite}
                                aria-label={
                                  org.favorite ? 'Remove from favorites' : 'Add to favorites'
                                }
                                title={org.favorite ? 'Favorite' : 'Add to favorites'}
                                onClick={() => toggleFavorite(org)}
                              >
                                {org.favorite ? '★' : '☆'}
                              </button>{' '}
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

                        {org.notes && (
                          <p className="org-notes" title={org.notes}>
                            {org.notes}
                          </p>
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
                            {org.lastUsedAt
                              ? ` · used ${new Date(org.lastUsedAt).toLocaleDateString()}`
                              : ''}
                            {org.apiVersion ? ` · API ${org.apiVersion}` : ''}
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
            ))}
          </>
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
        <OrgEditDialog
          editOrg={editOrg}
          setEditOrg={setEditOrg}
          editCreds={editCreds}
          vaultEnabled={vaultEnabled}
          loadData={loadData}
          toast={toast}
          navigate={navigate}
        />
      )}
    </>
  );
}
