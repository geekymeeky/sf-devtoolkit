// src/popup/popup.jsx
import React, { useState, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import * as storage from '../lib/storage.js';
import { smartLaunch } from '../lib/sfClient.js';
import { scanAndCaptureActiveSession } from '../lib/sessionScanner.js';
import { Icon, EnvBadge } from '../app/icons.jsx';
import { ErrorBoundary } from '../app/ErrorBoundary.jsx';
import { applyAppearance, MOD } from '../app/appearance.js';
import { hasSiteAccess, requestSiteAccess } from '../lib/siteAccess.js';

function PopupApp() {
  const [orgs, setOrgs] = useState({});
  const [siteAccess, setSiteAccess] = useState(true);
  useEffect(() => {
    hasSiteAccess().then(setSiteAccess);
  }, []);
  const [activeOrgId, setActiveOrgId] = useState(null);
  const [isLocked, setIsLocked] = useState(false);
  const [vaultMeta, setVaultMeta] = useState({ enabled: false });
  const [loading, setLoading] = useState(true);
  const [launchingId, setLaunchingId] = useState(null);

  const loadData = async () => {
    applyAppearance(await storage.getSettings());
    await storage.loadSession();
    const meta = await storage.getVaultMeta();
    setVaultMeta(meta);
    const locked = await storage.isLocked();
    setIsLocked(locked);

    if (!meta.enabled) {
      await storage.loadUnencryptedTokensIfAny();
    } else if (locked) {
      scanAndCaptureActiveSession(true)
        .then(async newOrgId => {
          if (newOrgId) {
            setOrgs(await storage.getOrgs());
            setActiveOrgId(await storage.getActiveOrgId());
          }
        })
        .catch(console.error);
    }

    const allOrgs = await storage.getOrgs();
    setOrgs(allOrgs);
    setActiveOrgId(await storage.getActiveOrgId());
  };

  useEffect(() => {
    loadData().finally(() => setLoading(false));
  }, []);

  const openApp = (hash = '') => {
    chrome.tabs.create({ url: chrome.runtime.getURL('src/app/app.html') + hash });
  };

  const handleLaunch = async (id, e) => {
    e.stopPropagation();
    try {
      setLaunchingId(id);
      await smartLaunch(id);
      window.close();
    } catch (err) {
      setLaunchingId(null);
      if (err.message && err.message.includes('Vault is locked')) {
        openApp();
        window.close();
      } else {
        alert(err.message);
      }
    }
  };

  const handleOrgClick = async id => {
    await storage.setActiveOrgId(id);
    openApp('#/query');
    window.close();
  };

  const [popupFilter, setPopupFilter] = useState('');
  const [sel, setSel] = useState(0);
  const ids = Object.keys(orgs).sort((a, b) => {
    // Active org first, then alphabetical.
    if (a === activeOrgId) return -1;
    if (b === activeOrgId) return 1;
    return (orgs[a].label || '').localeCompare(orgs[b].label || '');
  });
  const filteredIds = ids.filter(id => {
    if (!popupFilter.trim()) return true;
    const q = popupFilter.toLowerCase();
    const org = orgs[id];
    return (
      (org.label || '').toLowerCase().includes(q) ||
      (org.username || '').toLowerCase().includes(q) ||
      (org.env || '').toLowerCase().includes(q)
    );
  });

  if (loading) {
    return (
      <div
        className="popup"
        style={{ height: '180px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
      >
        <div style={{ color: 'var(--text-dim)', fontSize: '12px' }}>Loading orgs…</div>
      </div>
    );
  }

  const selIndex = Math.min(sel, Math.max(0, filteredIds.length - 1));

  // Keyboard: type to filter, ↑/↓ to pick, Enter opens Query on it, ⌘/Ctrl+Enter logs in.
  const onKeyDown = e => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSel(i => Math.min(i + 1, filteredIds.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSel(i => Math.max(i - 1, 0));
    } else if (e.key === 'Enter' && filteredIds[selIndex]) {
      e.preventDefault();
      const id = filteredIds[selIndex];
      if (e.metaKey || e.ctrlKey) handleLaunch(id, e);
      else handleOrgClick(id);
    }
  };

  return (
    <div className="popup" onKeyDown={onKeyDown}>
      <header className="popup-head">
        <div className="brand">
          <img
            src="../../icons/icon48.png"
            alt=""
            width="18"
            height="18"
            style={{ borderRadius: 4 }}
          />
          <span className="brand-name">SF DevToolkit</span>
        </div>
        {vaultMeta.enabled && (
          <span className="pill" style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
            <Icon name="lock" size={11} /> {isLocked ? 'Locked' : 'Unlocked'}
          </span>
        )}
      </header>

      {!isLocked && ids.length > 0 && (
        <label className="popup-search">
          <Icon name="search" size={13} />
          <input
            type="text"
            autoFocus
            placeholder="Find an org…"
            value={popupFilter}
            onChange={e => {
              setPopupFilter(e.target.value);
              setSel(0);
            }}
            aria-label="Filter orgs"
          />
        </label>
      )}

      {!siteAccess && (
        <div className="site-access-banner" role="alert">
          <span>Allow DevToolkit to reach Salesforce sites to connect your orgs.</span>
          <button
            className="btn btn-sm btn-primary"
            onClick={async () => setSiteAccess(await requestSiteAccess())}
          >
            Allow access
          </button>
        </div>
      )}
      <div className="org-list" role="listbox" aria-label="Orgs">
        {isLocked && (
          <div
            className="org-row"
            style={{ color: 'var(--warn)', fontSize: '12px' }}
            onClick={() => {
              openApp('#/orgs');
              window.close();
            }}
          >
            <Icon name="lock" size={14} /> Vault is locked. Click to unlock.
          </div>
        )}

        {!isLocked && ids.length === 0 && (
          <div className="empty-hint" style={{ lineHeight: '1.5', padding: '12px 14px' }}>
            Connect an org, or log in to Salesforce in this browser and DevToolkit will pick up the
            session. Everything stays on this machine.
          </div>
        )}

        {!isLocked && ids.length > 0 && filteredIds.length === 0 && (
          <div className="empty-hint" style={{ padding: '10px 14px' }}>
            No orgs match “{popupFilter}”.
          </div>
        )}

        {!isLocked &&
          filteredIds.map((id, i) => {
            const org = orgs[id];
            const isActive = id === activeOrgId;
            const isLaunching = launchingId === id;
            return (
              <div key={id} className="org-item" role="presentation">
                <div
                  role="option"
                  aria-selected={i === selIndex}
                  className={`org-row ${isActive ? 'active' : ''} ${i === selIndex ? 'sel' : ''} ${org.env === 'production' ? 'is-prod' : ''}`}
                  onMouseMove={() => i !== selIndex && setSel(i)}
                  onClick={() => handleOrgClick(id)}
                  title="Open Query on this org"
                  aria-keyshortcuts={`${MOD === '⌘' ? 'Meta' : 'Control'}+Enter`}
                >
                  <EnvBadge env={org.env} compact />
                  <div className="org-meta" style={{ flex: 1, minWidth: 0 }}>
                    <div className="org-label">
                      <span
                        style={{
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {org.label}
                      </span>
                      {isActive && <span className="current">· current</span>}
                      {isActive && org.env === 'production' && (
                        <span className="current prod-note">· production</span>
                      )}
                    </div>
                    <div className="org-sub">{org.username || org.instanceUrl}</div>
                  </div>
                </div>
                {/* Mouse shortcut only: keyboard and screen-reader users get Mod+Enter on the
                    selected option, so the button stays out of the listbox's accessibility tree. */}
                <button
                  className="org-launch-btn"
                  title={`Log in to this org in a new tab (${MOD}+Enter)`}
                  tabIndex={-1}
                  aria-hidden="true"
                  disabled={launchingId !== null}
                  onClick={e => handleLaunch(id, e)}
                >
                  {isLaunching ? '…' : <Icon name="external" size={14} />}
                </button>
              </div>
            );
          })}
      </div>

      <div className="popup-actions">
        {ids.length === 0 ? (
          <button
            className="btn btn-primary"
            style={{ width: '100%' }}
            onClick={() => {
              openApp('#/orgs');
              window.close();
            }}
          >
            Connect an org
          </button>
        ) : (
          <>
            <button
              className="btn btn-ghost"
              onClick={() => {
                openApp('#/orgs');
                window.close();
              }}
            >
              Manage orgs
            </button>
            <button
              className="btn btn-primary"
              onClick={() => {
                openApp('#/query');
                window.close();
              }}
            >
              Open DevToolkit
            </button>
          </>
        )}
      </div>

      <footer className="popup-foot">
        <span>
          <span className="kbd">↑</span>
          <span className="kbd">↓</span> pick · <span className="kbd">↵</span> query ·{' '}
          <span className="kbd">{MOD}↵</span> log in
        </span>
        <span title="No backend, no telemetry">
          <Icon name="shield" size={11} /> Local-only
        </span>
      </footer>
    </div>
  );
}

const container = document.getElementById('root');
if (container) {
  const root = createRoot(container);
  root.render(
    <ErrorBoundary name="Popup">
      <PopupApp />
    </ErrorBoundary>
  );
}
