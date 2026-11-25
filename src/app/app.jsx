// src/app/app.jsx
import React, { useState, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import * as storage from '../lib/storage.js';
import * as sfClient from '../lib/sfClient.js';
import { scanAndCaptureActiveSession } from '../lib/sessionScanner.js';
import { AppContext } from './AppContext.jsx';
import { unlockWithBiometric } from '../lib/biometric.js';

// Panels
import { OrgsPanel } from './panels/OrgsPanel.jsx';
import { QueryPanel, setPendingQuery } from './panels/QueryPanel.jsx';
import { MetadataPanel } from './panels/MetadataPanel.jsx';
import { SavedPanel } from './panels/SavedPanel.jsx';
import { SettingsPanel } from './panels/SettingsPanel.jsx';
import { RestPanel } from './panels/RestPanel.jsx';
import { ImportPanel } from './panels/ImportPanel.jsx';
import { UsersPanel } from './panels/UsersPanel.jsx';
import { LogsPanel } from './panels/LogsPanel.jsx';

function App() {
  const [routeState, setRouteState] = useState({ route: 'query', param: null });
  const [orgs, setOrgs] = useState({});
  const [activeOrgId, setActiveOrgId] = useState(null);
  const [isLocked, setIsLocked] = useState(false);
  const [vaultEnabled, setVaultEnabled] = useState(false);
  const [loading, setLoading] = useState(true);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    return localStorage.getItem('sf_app_sidebar_collapsed') === 'true';
  });

  const [showOrgMenu, setShowOrgMenu] = useState(false);
  const [apiLimitText, setApiLimitText] = useState('');
  const [apiLimitWarn, setApiLimitWarn] = useState(false);
  const [toasts, setToasts] = useState([]);

  // Lock UI state
  const [unlockInput, setUnlockInput] = useState('');
  const [unlockError, setUnlockError] = useState('');
  const [hasBiometric, setHasBiometric] = useState(false);

  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);

  const loadAppData = async () => {
    const vMeta = await storage.getVaultMeta();
    setVaultEnabled(vMeta.enabled);

    const locked = await storage.isLocked();
    setIsLocked(locked);

    if (!locked) {
      const allOrgs = await storage.getOrgs();
      setOrgs(allOrgs);
      const activeId = await storage.getActiveOrgId();
      setActiveOrgId(activeId);
    }
  };

  const addToast = (message, type = 'info') => {
    const id = Math.random().toString(36).substring(2, 9);
    setToasts(prev => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 4200);
  };

  const navigate = (newRoute, newParam) => {
    window.location.hash = '#/' + newRoute + (newParam ? '/' + newParam : '');
  };

  useEffect(() => {
    const handleHashChange = () => {
      const parts = window.location.hash.replace(/^#\//, '').split('?')[0].split('/');
      const r = parts[0] || 'query';
      const p = parts[1] || null;
      setRouteState({ route: r, param: p });
    };

    window.addEventListener('hashchange', handleHashChange);
    handleHashChange();

    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  useEffect(() => {
    const init = async () => {
      setLoading(true);

      const meta = await storage.getVaultMeta();

      await storage.loadSession();

      const cleaned = await storage.runSecurityMigrations();
      if (cleaned.biometric) {
        addToast('Touch ID unlock was reset for security. Re-enable it in Settings.', 'warning');
      }
      if (cleaned.passwords) {
        addToast(
          `Removed ${cleaned.passwords} saved password(s) that were stored unencrypted. Turn on vault encryption to save passwords.`,
          'warning'
        );
      }

      if (!meta.enabled) {
        await storage.loadUnencryptedTokensIfAny();
      }

      try {
        const newOrgId = await scanAndCaptureActiveSession(true);
        // We will call loadAppData() unconditionally at the end of init(), so no need to call it here.
      } catch (err) {
        console.error(err);
      }

      // Deep links from the in-page menu: #/query?q=<soql>&instance=<https://org host>
      const qs = window.location.hash.split('?')[1];
      if (qs) {
        const params = new URLSearchParams(qs);
        const instance = params.get('instance');
        if (instance) {
          const org = await storage.findOrgByInstanceUrl(instance);
          if (org) await storage.setActiveOrgId(org.id);
          else
            addToast(`No saved connection for ${instance.replace(/^https:\/\//, '')}.`, 'warning');
        }
        const q = params.get('q');
        if (q) setPendingQuery(q);
        history.replaceState(null, '', window.location.hash.split('?')[0]);
      }

      const settings = await storage.getSettings();
      if (settings.theme) {
        const t = settings.theme === 'linear' ? 'dark' : settings.theme;
        document.documentElement.className = 'theme-' + t;
      }

      await loadAppData();
      setLoading(false);
    };

    init();
  }, []);

  // Biometric check when locked
  useEffect(() => {
    if (isLocked) {
      storage.getBiometricCred().then(cred => {
        if (cred) {
          setHasBiometric(true);
          handleBiometricUnlock(cred);
        }
      });
    } else {
      setHasBiometric(false);
    }
  }, [isLocked]);

  const handleBiometricUnlock = async (cred = null) => {
    if (await unlockWithBiometric(cred)) {
      setUnlockError('');
      await loadAppData();
    }
  };

  // Activity & Auto-lock tracking
  useEffect(() => {
    const events = ['click', 'keydown', 'mousemove'];
    const handleActivity = () => storage.touchActivity();

    events.forEach(evt => document.addEventListener(evt, handleActivity, { passive: true }));

    const interval = setInterval(async () => {
      const meta = await storage.getVaultMeta();
      if (!meta.enabled) return;
      const settings = await storage.getSettings();
      const limitMs = (settings.autoLockMinutes || 15) * 60 * 1000;
      const since = await storage.msSinceActivity();
      if (since > limitMs) {
        await storage.lockVault();
        await loadAppData();
      }
    }, 30000);

    return () => {
      events.forEach(evt => document.removeEventListener(evt, handleActivity));
      clearInterval(interval);
    };
  }, []);

  // Global Command Palette Listener
  useEffect(() => {
    const handleKeyDown = e => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(prev => !prev);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  const activeOrg = activeOrgId ? orgs[activeOrgId] || null : null;

  // Sync API limit badge
  useEffect(() => {
    if (!activeOrg) {
      setApiLimitText('');
      return;
    }
    let active = true;
    const fetchLimits = async () => {
      try {
        const limits = await sfClient.getLimits(activeOrg);
        const dr = limits?.DailyApiRequests;
        if (dr && active) {
          const used = dr.Max - dr.Remaining;
          const pct = Math.round((used / dr.Max) * 100);
          setApiLimitText(`API ${used.toLocaleString()}/${dr.Max.toLocaleString()} (${pct}%)`);
          setApiLimitWarn(pct >= 75);
        } else if (active) {
          setApiLimitText('');
        }
      } catch (e) {
        if (active) setApiLimitText('');
      }
    };
    fetchLimits();
    return () => {
      active = false;
    };
  }, [activeOrg]);

  // Click outside org switcher
  useEffect(() => {
    const handler = e => {
      if (!e.target.closest('#orgSwitcher')) {
        setShowOrgMenu(false);
      }
    };
    document.addEventListener('click', handler);
    return () => document.removeEventListener('click', handler);
  }, []);

  const ctx = {
    toast: addToast,
    navigate,
    getActiveOrg: async () => {
      const allOrgs = await storage.getOrgs();
      const activeId = await storage.getActiveOrgId();
      return activeId ? allOrgs[activeId] || null : null;
    },
    refreshOrgSwitcher: loadAppData,
    escapeHtml: s =>
      String(s ?? '').replace(
        /[&<>"']/g,
        c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
      ),
  };

  const handleUnlock = async e => {
    e.preventDefault();
    if (await storage.unlockVault(unlockInput)) {
      setUnlockError('');
      setUnlockInput('');
      await loadAppData();
    } else {
      setUnlockError('Incorrect recovery key.');
    }
  };

  const handleEmergencyReset = async () => {
    if (confirm('This will permanently delete all saved orgs, queries, and settings. Continue?')) {
      await storage.wipeAllLocalData();
      window.location.reload();
    }
  };

  const handleLockNow = async () => {
    const meta = await storage.getVaultMeta();
    if (!meta.enabled) {
      addToast('Set a passphrase under Settings → Security to enable locking.');
      return;
    }
    await storage.lockVault();
    await loadAppData();
  };

  const toggleSidebar = () => {
    setSidebarCollapsed(prev => {
      const next = !prev;
      localStorage.setItem('sf_app_sidebar_collapsed', next);
      return next;
    });
  };

  if (loading) {
    return (
      <div
        style={{
          display: 'flex',
          height: '100vh',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'var(--bg-gradient)',
        }}
      >
        <div style={{ fontSize: '14px', color: 'var(--text-dim)' }}>Initializing DevToolkit...</div>
      </div>
    );
  }

  if (isLocked) {
    return (
      <div className="lock-screen">
        <div className="lock-card">
          <div className="lock-glyph">🔒</div>
          <h1>Vault locked</h1>
          <p>Enter your Recovery Key to decrypt your stored org credentials.</p>
          <form onSubmit={handleUnlock}>
            <input
              type="password"
              placeholder="Recovery Key (e.g. XXXX-XXXX...)"
              value={unlockInput}
              onChange={e => setUnlockInput(e.target.value)}
              autoComplete="off"
              autoFocus
            />
            {unlockError && <div className="lock-error">{unlockError}</div>}
            <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>
              Unlock
            </button>
          </form>

          {hasBiometric && (
            <>
              <div style={{ display: 'flex', alignItems: 'center', margin: '12px 0' }}>
                <div style={{ flex: 1, height: '1px', background: 'var(--border-soft)' }}></div>
                <span style={{ margin: '0 12px', fontSize: '11px', color: 'var(--text-faint)' }}>
                  OR
                </span>
                <div style={{ flex: 1, height: '1px', background: 'var(--border-soft)' }}></div>
              </div>
              <button
                className="btn btn-ghost"
                style={{
                  width: '100%',
                  justifyContent: 'center',
                  border: '1px solid var(--border)',
                }}
                onClick={() => handleBiometricUnlock()}
              >
                👆 Unlock with Touch ID
              </button>
            </>
          )}

          <div className="lock-foot">
            Forgot it? You'll need to reconnect your orgs — nothing can decrypt the vault without
            it.
            <br />
            <br />
            <button
              className="btn btn-sm btn-danger"
              style={{ width: '100%' }}
              onClick={handleEmergencyReset}
            >
              Emergency Reset (Wipes all data)
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Routing render
  const renderActiveRoute = () => {
    const { route, param } = routeState;
    switch (route) {
      case 'query':
        return <QueryPanel key={activeOrgId} />;
      case 'rest':
        return <RestPanel key={activeOrgId} />;
      case 'metadata':
        return <MetadataPanel key={activeOrgId} />;
      case 'import':
        return <ImportPanel key={activeOrgId} />;
      case 'saved':
        return <SavedPanel />;
      case 'orgs':
        return <OrgsPanel param={param} />;
      case 'users':
        return <UsersPanel />;
      case 'logs':
        return <LogsPanel />;
      case 'settings':
        return <SettingsPanel />;
      default:
        return <QueryPanel key={activeOrgId} />;
    }
  };

  const navItems = [
    {
      id: 'query',
      label: 'Query',
      icon: (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <ellipse cx="12" cy="5" rx="9" ry="3"></ellipse>
          <path d="M3 5V19A9 3 0 0 0 21 19V5"></path>
          <path d="M3 12A9 3 0 0 0 21 12"></path>
        </svg>
      ),
    },
    {
      id: 'rest',
      label: 'REST API',
      icon: (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="12" cy="12" r="10"></circle>
          <path d="M2 12h20"></path>
          <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path>
        </svg>
      ),
    },
    {
      id: 'metadata',
      label: 'Metadata',
      icon: (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <polygon points="12 2 2 7 12 12 22 7 12 2"></polygon>
          <polyline points="2 12 12 17 22 12"></polyline>
          <polyline points="2 17 12 22 22 17"></polyline>
        </svg>
      ),
    },
    {
      id: 'import',
      label: 'Import',
      icon: (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
          <polyline points="17 8 12 3 7 8"></polyline>
          <line x1="12" x2="12" y1="3" y2="15"></line>
        </svg>
      ),
    },
    {
      id: 'saved',
      label: 'Saved & History',
      icon: (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path>
        </svg>
      ),
    },
    {
      id: 'orgs',
      label: 'Orgs',
      icon: (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"></path>
        </svg>
      ),
    },
    {
      id: 'users',
      label: 'Users & Impersonation',
      icon: (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path>
          <circle cx="9" cy="7" r="4"></circle>
          <path d="M23 21v-2a4 4 0 0 0-3-3.87"></path>
          <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
        </svg>
      ),
    },
    {
      id: 'logs',
      label: 'Debug Logs',
      icon: (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <polyline points="4 17 10 11 4 5"></polyline>
          <line x1="12" y1="19" x2="20" y2="19"></line>
        </svg>
      ),
    },
    {
      id: 'settings',
      label: 'Settings',
      icon: (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="12" cy="12" r="3"></circle>
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
        </svg>
      ),
    },
  ];

  // Grouping switcher orgs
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

  const isProduction = activeOrg?.env === 'production';

  return (
    <AppContext.Provider value={ctx}>
      <div
        className={`shell ${sidebarCollapsed ? 'collapsed' : ''} ${isProduction ? 'env-production' : ''}`}
      >
        <nav className="sidebar">
          <div className="sidebar-brand">
            <img
              src="../../icons/icon48.png"
              className="brand-glyph"
              alt="Logo"
              width="24"
              height="24"
              style={{
                borderRadius: '6px',
                boxSizing: 'content-box',
                boxShadow: '0 0 10px rgba(56, 189, 248, 0.2)',
              }}
            />
            <span className="brand-name">SF DevToolkit</span>
          </div>

          <div className="nav-group">
            {navItems.map(item => (
              <button
                key={item.id}
                className={`nav-item ${routeState.route === item.id ? 'active' : ''}`}
                data-route={item.id}
                data-tooltip={item.label}
                onClick={() => navigate(item.id)}
              >
                <span className="nav-ic">{item.icon}</span>
                <span className="nav-text">{item.label}</span>
              </button>
            ))}
          </div>

          <div className="sidebar-foot">
            <div className="foot-status">
              <span className="dot dot-live" style={{ animation: 'pulse 2.2s infinite' }}></span>
              <span>Local-only · no telemetry</span>
            </div>
            <button className="sidebar-toggle" title="Toggle Sidebar" onClick={toggleSidebar}>
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect width="18" height="18" x="3" y="3" rx="2" ry="2"></rect>
                <line x1="9" x2="9" y1="3" y2="21"></line>
              </svg>
            </button>
          </div>
        </nav>

        <div className="main">
          <header className="topbar">
            <div className="org-switcher" id="orgSwitcher">
              <button className="org-switcher-btn" onClick={() => setShowOrgMenu(prev => !prev)}>
                <span className={`dot ${activeOrgId ? 'dot-live' : ''}`}></span>
                <span>
                  {activeOrg ? activeOrg.label : ids.length ? 'Select an org' : 'No org connected'}
                </span>
                <span className="caret">▾</span>
              </button>

              {showOrgMenu && (
                <div className="org-switcher-menu">
                  {ids.length === 0 ? (
                    <div className="org-row" style={{ color: 'var(--text-dim)' }}>
                      No orgs yet — add one below.
                    </div>
                  ) : (
                    sortedGroups.map(g => (
                      <React.Fragment key={g}>
                        {(g !== 'Ungrouped' || sortedGroups.length > 1) && (
                          <div
                            style={{
                              padding: '8px 12px 4px 12px',
                              fontSize: '11px',
                              fontWeight: 700,
                              color: 'var(--text-dim)',
                              textTransform: 'uppercase',
                              letterSpacing: '0.5px',
                            }}
                          >
                            {g}
                          </div>
                        )}
                        {groups[g].map(org => (
                          <button
                            key={org.id}
                            className={`org-row ${org.id === activeOrgId ? 'active' : ''}`}
                            onClick={async () => {
                              await storage.setActiveOrgId(org.id);
                              setShowOrgMenu(false);
                              await loadAppData();
                            }}
                          >
                            <span
                              className={`dot ${org.id === activeOrgId ? 'dot-live' : ''}`}
                            ></span>
                            <span
                              style={{
                                flex: 1,
                                minWidth: 0,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                              }}
                            >
                              <div style={{ fontWeight: 600 }}>{org.label}</div>
                              <div style={{ fontSize: '10.5px', color: 'var(--text-faint)' }}>
                                {org.username || ''} · {org.env}
                              </div>
                            </span>
                          </button>
                        ))}
                      </React.Fragment>
                    ))
                  )}
                  <hr />
                  <button
                    className="org-row"
                    onClick={() => {
                      setShowOrgMenu(false);
                      navigate('orgs');
                    }}
                  >
                    + Add another org
                  </button>
                </div>
              )}
            </div>

            <div className="topbar-right">
              {apiLimitText && (
                <span className={`pill ${apiLimitWarn ? 'pill-warn' : ''}`}>{apiLimitText}</span>
              )}
              <button
                className="btn btn-ghost btn-sm"
                title="Lock vault now"
                onClick={handleLockNow}
              >
                🔒
              </button>
            </div>
          </header>

          <main className="route-outlet">{renderActiveRoute()}</main>
        </div>
      </div>

      <div className="toast-host" aria-live="polite">
        {toasts.map(t => (
          <div
            key={t.id}
            className={`toast${t.type === 'error' ? ' toast-error' : t.type === 'success' ? ' toast-success' : ''}`}
          >
            {t.message}
          </div>
        ))}
      </div>

      {commandPaletteOpen && (
        <CommandPalette
          onClose={() => setCommandPaletteOpen(false)}
          navigate={navigate}
          navItems={navItems}
          handleLockNow={handleLockNow}
          orgs={orgs}
          activeOrgId={activeOrgId}
          loadAppData={loadAppData}
          addToast={addToast}
        />
      )}
    </AppContext.Provider>
  );
}

function CommandPalette({
  onClose,
  navigate,
  navItems,
  handleLockNow,
  orgs = {},
  activeOrgId,
  loadAppData,
  addToast,
}) {
  const [search, setSearch] = useState('');
  const inputRef = useRef(null);

  useEffect(() => {
    const handleKeyDown = e => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    setTimeout(() => inputRef.current?.focus(), 10);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  const orgCommands = Object.values(orgs).map(org => ({
    label: `Switch Org: ${org.label} (${org.username || org.env})`,
    category: 'Orgs',
    action: async () => {
      await storage.setActiveOrgId(org.id);
      await loadAppData();
      if (addToast) addToast(`Switched to ${org.label}`, 'success');
    },
  }));

  const commands = [
    ...orgCommands,
    ...navItems.map(nav => ({
      label: `Go to ${nav.label}`,
      category: 'Navigation',
      action: () => navigate(nav.id),
    })),
    {
      label: 'Capture Active Browser Session',
      category: 'Orgs',
      action: async () => {
        const newOrgId = await scanAndCaptureActiveSession(false, addToast);
        if (newOrgId && loadAppData) await loadAppData();
      },
    },
    { label: 'Lock Vault', category: 'Security', action: handleLockNow },
    {
      label: 'Clear Metadata Cache',
      category: 'System',
      action: async () => {
        await storage.clearAllMetadataCache();
        onClose();
        window.location.reload();
      },
    },
  ];

  const filtered = commands.filter(c => c.label.toLowerCase().includes(search.toLowerCase()));

  return (
    <div
      className="modal-backdrop command-palette-backdrop"
      onClick={e => {
        if (e.target.className.includes('modal-backdrop')) onClose();
      }}
    >
      <div className="modal-card command-palette-modal">
        <input
          ref={inputRef}
          type="text"
          placeholder="Search commands or connected orgs... (Esc to close)"
          value={search}
          onChange={e => setSearch(e.target.value)}
          className="command-palette-input"
        />
        <div className="command-palette-list">
          {filtered.length === 0 && <div className="command-palette-empty">No commands found.</div>}
          {filtered.map((cmd, i) => (
            <button
              key={i}
              className="command-palette-item"
              onClick={() => {
                cmd.action();
                onClose();
              }}
            >
              <span>{cmd.label}</span>
              {cmd.category && (
                <span className="pill" style={{ fontSize: '10px', opacity: 0.7 }}>
                  {cmd.category}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

const container = document.getElementById('root');
if (container) {
  const root = createRoot(container);
  root.render(<App />);
}
