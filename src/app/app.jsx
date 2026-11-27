// src/app/app.jsx
import React, { useState, useEffect, useRef, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import * as storage from '../lib/storage.js';
import * as sfClient from '../lib/sfClient.js';
import { scanAndCaptureActiveSession } from '../lib/sessionScanner.js';
import { AppContext } from './AppContext.jsx';
import { unlockWithBiometric } from '../lib/biometric.js';
import { Icon, EnvBadge } from './icons.jsx';
import { ErrorBoundary } from './ErrorBoundary.jsx';
import { useFocusTrap } from './Dialog.jsx';
import { hasSiteAccess, requestSiteAccess } from '../lib/siteAccess.js';
import { DOCS_URL, FEEDBACK_URL } from './links.js';
import { ConfirmWriteModal, needsTypedConfirm } from './ConfirmWrite.jsx';
import { applyAppearance, MOD, ALT } from './appearance.js';

// Panels. Query is the default route, so it ships with the app; the rest load the
// first time they're opened, which keeps startup parsing small.
import { QueryPanel, setPendingQuery } from './panels/QueryPanel.jsx';

const named = (load, name) => lazy(() => load().then(m => ({ default: m[name] })));
const OrgsPanel = named(() => import('./panels/OrgsPanel.jsx'), 'OrgsPanel');
const MetadataPanel = named(() => import('./panels/MetadataPanel.jsx'), 'MetadataPanel');
const RestPanel = named(() => import('./panels/RestPanel.jsx'), 'RestPanel');
const ImportPanel = named(() => import('./panels/ImportPanel.jsx'), 'ImportPanel');
const LogsPanel = named(() => import('./panels/LogsPanel.jsx'), 'LogsPanel');
const ChangesPanel = named(() => import('./panels/ChangesPanel.jsx'), 'ChangesPanel');
const SavedPanel = named(() => import('./panels/SavedPanel.jsx'), 'SavedPanel');
const SettingsPanel = named(() => import('./panels/SettingsPanel.jsx'), 'SettingsPanel');
const UsersPanel = named(() => import('./panels/UsersPanel.jsx'), 'UsersPanel');
const TestsPanel = named(() => import('./panels/TestsPanel.jsx'), 'TestsPanel');
const SecurityPanel = named(() => import('./panels/SecurityPanel.jsx'), 'SecurityPanel');
const SchemaPanel = named(() => import('./panels/SchemaPanel.jsx'), 'SchemaPanel');
const FlowsPanel = named(() => import('./panels/FlowsPanel.jsx'), 'FlowsPanel');
const EventsPanel = named(() => import('./panels/EventsPanel.jsx'), 'EventsPanel');

function PanelLoading() {
  return (
    <div className="panel-loading" role="status" aria-live="polite">
      Loading…
    </div>
  );
}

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
  const [apiUsage, setApiUsage] = useState(null); // { used, max, pct }
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [showHints, setShowHints] = useState(false);
  const [toasts, setToasts] = useState([]);

  // Lock UI state
  const [unlockInput, setUnlockInput] = useState('');
  const [unlockError, setUnlockError] = useState('');
  const [hasBiometric, setHasBiometric] = useState(false);

  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [confirmReq, setConfirmReq] = useState(null);
  const [siteAccess, setSiteAccess] = useState(true);
  useEffect(() => {
    hasSiteAccess().then(setSiteAccess);
  }, []);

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
    // Keep at most 3 on screen; errors stay longer so they can be read.
    setToasts(prev => [...prev.slice(-2), { id, message, type }]);
    setTimeout(
      () => setToasts(prev => prev.filter(t => t.id !== id)),
      type === 'error' ? 7000 : type === 'warning' ? 5000 : 2600
    );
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

      // Independent reads: theme first so the page doesn't flash the wrong one.
      const [meta, settings] = await Promise.all([
        storage.getVaultMeta(),
        storage.getSettings(),
        storage.loadSession(),
      ]);
      applyAppearance(settings);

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

      // Pick up sessions from open Salesforce tabs in the background. It probes every
      // logged-in org over the network, so the app opens on the saved orgs right away and
      // refreshes the list when the scan finds something.
      const scan = scanAndCaptureActiveSession(true).catch(err => {
        console.error(err);
        return null;
      });

      // Deep links from the in-page menu: #/query?q=<soql>&instance=<https://org host>
      const qs = window.location.hash.split('?')[1];
      if (qs) {
        const params = new URLSearchParams(qs);
        const instance = params.get('instance');
        if (instance) {
          // Only an org that isn't saved yet has to wait for the scan to capture it.
          let org = await storage.findOrgByInstanceUrl(instance);
          if (!org) {
            await scan;
            org = await storage.findOrgByInstanceUrl(instance);
          }
          if (org) await storage.setActiveOrgId(org.id);
          else
            addToast(`No saved connection for ${instance.replace(/^https:\/\//, '')}.`, 'warning');
        }
        const q = params.get('q');
        if (q) setPendingQuery(q);
        history.replaceState(null, '', window.location.hash.split('?')[0]);
      }

      scan.then(newOrgId => newOrgId && loadAppData());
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

  // Global keyboard shortcuts
  //   Mod+K        command palette
  //   Alt+0..9     jump to section (hold Alt to see the numbers)
  //   ?            shortcut sheet (outside text fields; the Query panel has its own)
  //   Mod+\        toggle sidebar
  useEffect(() => {
    const isTyping = el =>
      el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
    const handleKeyDown = e => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(prev => !prev);
        return;
      }
      if (mod && e.key === '\\') {
        e.preventDefault();
        toggleSidebar();
        return;
      }
      if (e.altKey && !mod && /^Digit[0-9]$/.test(e.code)) {
        const item = NAV_ITEMS.find(n => n.key === e.code.slice(5));
        if (item) {
          e.preventDefault();
          navigate(item.id);
        }
        return;
      }
      if (e.key === 'Alt') setShowHints(true);
      if (
        e.key === '?' &&
        !mod &&
        !isTyping(e.target) &&
        !window.location.hash.startsWith('#/query')
      ) {
        e.preventDefault();
        setShortcutsOpen(prev => !prev);
      }
    };
    const handleKeyUp = e => {
      if (e.key === 'Alt') setShowHints(false);
    };
    const clearHints = () => setShowHints(false);
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', clearHints);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', clearHints);
    };
  }, []);

  const activeOrg = activeOrgId ? orgs[activeOrgId] || null : null;

  // API usage meter
  useEffect(() => {
    if (!activeOrg) {
      setApiUsage(null);
      return;
    }
    let active = true;
    sfClient
      .getLimits(activeOrg)
      .then(limits => {
        const dr = limits?.DailyApiRequests;
        if (!active) return;
        if (!dr?.Max) return setApiUsage(null);
        const used = dr.Max - dr.Remaining;
        setApiUsage({ used, max: dr.Max, pct: Math.round((used / dr.Max) * 100) });
      })
      .catch(() => active && setApiUsage(null));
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
    /**
     * Ask before changing data. Production orgs require typing the org name; other
     * orgs pass straight through unless `always` is set. Read-only orgs are refused.
     * @returns {Promise<boolean>}
     */
    confirmWrite: opts =>
      new Promise(resolve => {
        if (opts.org?.readOnly) {
          addToast(
            `${opts.org.label} is read-only in DevToolkit. Turn that off in Orgs → Edit.`,
            'warning'
          );
          return resolve(false);
        }
        if (!needsTypedConfirm(opts.org, opts.always)) return resolve(true);
        setConfirmReq({ ...opts, resolve });
      }),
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
      addToast('Turn on vault encryption under Settings → Security to enable locking.');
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
          <div className="lock-glyph">
            <Icon name="lock" size={28} />
          </div>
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
                Unlock with Touch ID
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
        return <MetadataPanel key={activeOrgId} param={param} />;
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
      case 'changes':
        return <ChangesPanel key={activeOrgId} />;
      case 'tests':
        return <TestsPanel key={activeOrgId} />;
      case 'security':
        return <SecurityPanel key={activeOrgId} />;
      case 'flows':
        return <FlowsPanel key={activeOrgId} />;
      case 'events':
        return <EventsPanel key={activeOrgId} />;
      case 'schema':
        return <SchemaPanel key={`${activeOrgId}|${param || ''}`} param={param} />;
      default:
        return <QueryPanel key={activeOrgId} />;
    }
  };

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
  const currentNav = NAV_ITEMS.find(n => n.id === routeState.route) || NAV_ITEMS[0];
  const navSections = [...new Set(NAV_ITEMS.map(n => n.section))];

  return (
    <AppContext.Provider value={ctx}>
      <div
        className={`shell ${sidebarCollapsed ? 'collapsed' : ''} ${isProduction ? 'env-production' : ''} ${showHints ? 'show-hints' : ''}`}
      >
        <nav className="sidebar" aria-label="Sections">
          <div className="sidebar-brand">
            <img
              src="../../icons/icon48.png"
              className="brand-glyph"
              alt=""
              width="20"
              height="20"
              style={{ borderRadius: '5px' }}
            />
            <span className="brand-name">SF DevToolkit</span>
          </div>

          {navSections.map(section => (
            <React.Fragment key={section}>
              <div className="nav-section">{section}</div>
              <div className="nav-group">
                {NAV_ITEMS.filter(n => n.section === section).map(item => (
                  <button
                    key={item.id}
                    className={`nav-item ${routeState.route === item.id ? 'active' : ''}`}
                    data-route={item.id}
                    data-tooltip={item.key ? `${item.label}  ${ALT}${item.key}` : item.label}
                    aria-current={routeState.route === item.id ? 'page' : undefined}
                    onClick={() => navigate(item.id)}
                  >
                    <span className="nav-ic">
                      <Icon name={item.icon} />
                    </span>
                    <span className="nav-text">{item.label}</span>
                    {item.key && (
                      <span className="kbd nav-kbd">
                        {ALT}
                        {item.key}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </React.Fragment>
          ))}

          <div className="sidebar-foot">
            <div className="foot-status" title="No backend. No telemetry.">
              <Icon name="shield" size={13} />
              <span>Local-only</span>
            </div>
            <button
              className="sidebar-toggle"
              title={`Toggle sidebar (${MOD}+\\)`}
              onClick={toggleSidebar}
            >
              <Icon name="panelLeft" />
            </button>
          </div>
        </nav>

        <div className="main">
          <header className="topbar">
            <div className="topbar-left">
              <span className="topbar-title">{currentNav.label}</span>
              <span className="topbar-sep">/</span>
              <div className="org-switcher" id="orgSwitcher">
                <button
                  className="org-switcher-btn"
                  onClick={() => setShowOrgMenu(prev => !prev)}
                  title={
                    activeOrg ? `${activeOrg.username || ''} · ${activeOrg.instanceUrl || ''}` : ''
                  }
                >
                  {activeOrg && <EnvBadge env={activeOrg.env} compact />}
                  {activeOrg?.readOnly && (
                    <span className="readonly-badge" title="Changes to data are blocked">
                      <Icon name="lock" size={10} /> Read-only
                    </span>
                  )}
                  <span className="org-switcher-label">
                    {activeOrg
                      ? activeOrg.label
                      : ids.length
                        ? 'Select an org'
                        : 'No org connected'}
                  </span>
                  <Icon name="chevronDown" size={14} />
                </button>

                {showOrgMenu && (
                  <div className="org-switcher-menu" role="menu">
                    {ids.length === 0 ? (
                      <div className="org-row" style={{ color: 'var(--text-dim)' }}>
                        No orgs yet.
                      </div>
                    ) : (
                      sortedGroups.map(g => (
                        <React.Fragment key={g}>
                          {(g !== 'Ungrouped' || sortedGroups.length > 1) && (
                            <div className="command-palette-group">{g}</div>
                          )}
                          {groups[g].map(org => (
                            <button
                              key={org.id}
                              role="menuitem"
                              className={`org-row ${org.id === activeOrgId ? 'active' : ''}`}
                              onClick={async () => {
                                await storage.setActiveOrgId(org.id);
                                setShowOrgMenu(false);
                                await loadAppData();
                              }}
                            >
                              <EnvBadge env={org.env} compact />
                              <span
                                style={{
                                  flex: 1,
                                  minWidth: 0,
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                }}
                              >
                                <div style={{ fontWeight: 500 }}>{org.label}</div>
                                <div style={{ fontSize: '11px', color: 'var(--text-faint)' }}>
                                  {org.username || org.instanceUrl}
                                </div>
                              </span>
                              {org.id === activeOrgId && <Icon name="check" size={14} />}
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
                      <Icon name="plus" size={14} /> Add or manage orgs
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="topbar-right">
              {apiUsage && (
                <span
                  className={`api-meter ${apiUsage.pct >= 75 ? 'warn' : ''}`}
                  title={`Daily API requests: ${apiUsage.used.toLocaleString()} of ${apiUsage.max.toLocaleString()} used`}
                >
                  API
                  <span className="api-meter-bar">
                    <span
                      className="api-meter-fill"
                      style={{ width: `${Math.min(100, apiUsage.pct)}%` }}
                    />
                  </span>
                  {apiUsage.pct}%
                </span>
              )}
              <button
                className="icon-btn search-trigger"
                onClick={() => setCommandPaletteOpen(true)}
                title="Command palette"
              >
                <Icon name="search" size={14} />
                <span>Search or jump to…</span>
                <span className="kbd">{MOD}K</span>
              </button>
              <button
                className="icon-btn"
                title="Keyboard shortcuts (?)"
                onClick={() => setShortcutsOpen(true)}
              >
                <Icon name="keyboard" />
              </button>
              {vaultEnabled && (
                <button className="icon-btn" title="Lock vault now" onClick={handleLockNow}>
                  <Icon name="lock" />
                </button>
              )}
            </div>
          </header>

          {!siteAccess && (
            <div className="site-access-banner" role="alert">
              <span>
                DevToolkit needs permission to reach Salesforce sites before it can connect to your
                orgs.
              </span>
              <button
                className="btn btn-sm btn-primary"
                onClick={async () => setSiteAccess(await requestSiteAccess())}
              >
                Allow access to Salesforce sites
              </button>
            </div>
          )}
          <main className="route-outlet">
            <ErrorBoundary name={currentNav.label} resetKey={`${routeState.route}|${activeOrgId}`}>
              <Suspense fallback={<PanelLoading />}>{renderActiveRoute()}</Suspense>
            </ErrorBoundary>
          </main>
        </div>
      </div>

      <div className="toast-host" aria-live="polite">
        {toasts.map(t => (
          <div
            key={t.id}
            className={`toast toast-${t.type}`}
            role={t.type === 'error' ? 'alert' : undefined}
          >
            <span>{t.message}</span>
          </div>
        ))}
      </div>

      {commandPaletteOpen && (
        <CommandPalette
          onClose={() => setCommandPaletteOpen(false)}
          navigate={navigate}
          handleLockNow={handleLockNow}
          orgs={orgs}
          activeOrg={activeOrg}
          loadAppData={loadAppData}
          addToast={addToast}
          toggleSidebar={toggleSidebar}
          openShortcuts={() => setShortcutsOpen(true)}
          vaultEnabled={vaultEnabled}
        />
      )}

      {shortcutsOpen && <ShortcutsSheet onClose={() => setShortcutsOpen(false)} />}

      {confirmReq && (
        <ConfirmWriteModal
          request={confirmReq}
          onResolve={ok => {
            confirmReq.resolve(ok);
            setConfirmReq(null);
          }}
        />
      )}
    </AppContext.Provider>
  );
}

const NAV_ITEMS = [
  { id: 'query', label: 'Query', icon: 'database', section: 'Data', key: '1' },
  { id: 'import', label: 'Import', icon: 'upload', section: 'Data', key: '2' },
  { id: 'saved', label: 'Saved', icon: 'bookmark', section: 'Data', key: '3' },
  { id: 'rest', label: 'REST Explorer', icon: 'globe', section: 'Develop', key: '4' },
  { id: 'logs', label: 'Debug Logs', icon: 'terminal', section: 'Develop', key: '5' },
  { id: 'tests', label: 'Apex Tests', icon: 'flask', section: 'Develop', key: null },
  { id: 'metadata', label: 'Metadata', icon: 'layers', section: 'Develop', key: '6' },
  { id: 'schema', label: 'Schema', icon: 'share', section: 'Develop', key: null },
  { id: 'users', label: 'Users', icon: 'users', section: 'Org', key: '7' },
  { id: 'security', label: 'Security', icon: 'key', section: 'Org', key: null },
  { id: 'flows', label: 'Flows', icon: 'workflow', section: 'Org', key: null },
  { id: 'events', label: 'Events', icon: 'radio', section: 'Org', key: null },
  { id: 'orgs', label: 'Orgs', icon: 'cloud', section: 'Org', key: '8' },
  { id: 'changes', label: 'Change log', icon: 'history', section: 'Org', key: '9' },
  { id: 'settings', label: 'Settings', icon: 'settings', section: 'Org', key: '0' },
];

/** Fuzzy-ish match: every whitespace-separated term must appear, in any order. */
function matches(text, query) {
  const t = text.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every(term => t.includes(term));
}

function CommandPalette({
  onClose,
  navigate,
  handleLockNow,
  orgs = {},
  activeOrg,
  loadAppData,
  addToast,
  toggleSidebar,
  openShortcuts,
  vaultEnabled,
}) {
  const [search, setSearch] = useState('');
  const [sel, setSel] = useState(0);
  const [objects, setObjects] = useState([]);
  useEffect(() => {
    if (!activeOrg) return;
    storage
      .getMetadataCache(activeOrg.id)
      .then(c => setObjects((c.global?.data?.sobjects || []).filter(o => o.queryable !== false)));
  }, [activeOrg]);
  const inputRef = useRef(null);
  const listRef = useRef(null);
  const cardRef = useRef(null);
  useFocusTrap(cardRef, { initialFocus: inputRef });

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const setSetting = async partial => {
    const next = await storage.setSettings(partial);
    applyAppearance(next);
    return next;
  };

  const commands = [
    ...NAV_ITEMS.map(nav => ({
      label: `Go to ${nav.label}`,
      group: 'Navigate',
      icon: nav.icon,
      hint: nav.key ? [ALT, nav.key] : undefined,
      action: () => navigate(nav.id),
    })),
    ...Object.values(orgs).map(org => ({
      label: `Switch to ${org.label}`,
      sub: org.username || org.instanceUrl,
      group: 'Orgs',
      icon: 'cloud',
      env: org.env,
      action: async () => {
        await storage.setActiveOrgId(org.id);
        await loadAppData();
      },
    })),
    ...(activeOrg
      ? [
          {
            label: `Open ${activeOrg.label} in browser`,
            group: 'Orgs',
            icon: 'external',
            action: async () => {
              try {
                const how = await sfClient.smartLaunch(activeOrg.id);
                if (how === 'login-page') addToast('No active session — opened the login page.');
              } catch (e) {
                addToast(e.message, 'error');
              }
            },
          },
          {
            label: `Open ${activeOrg.label} in incognito`,
            group: 'Orgs',
            icon: 'eyeOff',
            action: async () => {
              try {
                await sfClient.smartLaunch(activeOrg.id, true);
              } catch (e) {
                addToast(e.message, 'error');
              }
            },
          },
          {
            label: 'Copy instance URL',
            group: 'Orgs',
            icon: 'copy',
            action: async () => {
              await navigator.clipboard.writeText(activeOrg.instanceUrl || '');
              addToast('Instance URL copied.', 'success');
            },
          },
        ]
      : []),
    {
      label: 'Capture sessions from open Salesforce tabs',
      group: 'Orgs',
      icon: 'zap',
      action: async () => {
        const newOrgId = await scanAndCaptureActiveSession(false, addToast);
        if (newOrgId) await loadAppData();
      },
    },
    {
      label: 'Toggle light / dark theme',
      group: 'View',
      icon: 'sliders',
      action: async () => {
        const isLight = document.documentElement.classList.contains('theme-light');
        await setSetting({ theme: isLight ? 'dark' : 'light' });
      },
    },
    {
      label: 'Toggle compact density',
      group: 'View',
      icon: 'sliders',
      action: async () => {
        const s = await storage.getSettings();
        await setSetting({ density: s.density === 'compact' ? 'comfortable' : 'compact' });
      },
    },
    {
      label: 'Toggle sidebar',
      group: 'View',
      icon: 'panelLeft',
      hint: [MOD, '\\'],
      action: toggleSidebar,
    },
    {
      label: 'Send feedback or report a bug',
      group: 'Help',
      icon: 'help',
      action: () => window.open(FEEDBACK_URL, '_blank', 'noopener'),
    },
    {
      label: 'Documentation and recipes',
      group: 'Help',
      icon: 'fileText',
      action: () => window.open(DOCS_URL, '_blank', 'noopener'),
    },
    {
      label: 'Keyboard shortcuts',
      group: 'Help',
      icon: 'keyboard',
      hint: ['?'],
      action: openShortcuts,
    },
    ...(vaultEnabled
      ? [{ label: 'Lock vault', group: 'Security', icon: 'lock', action: handleLockNow }]
      : []),
    {
      label: 'Clear metadata cache',
      group: 'Maintenance',
      icon: 'history',
      action: async () => {
        await storage.clearAllMetadataCache();
        window.location.reload();
      },
    },
  ];

  // Objects are only offered once you type, so the default list stays short.
  const objectCommands =
    search.trim().length >= 2
      ? objects
          .filter(o => matches(`${o.name} ${o.label}`, search))
          .slice(0, 8)
          .map(o => ({
            label: `${o.label} (${o.name})`,
            group: 'Objects',
            icon: 'layers',
            sub: 'fields',
            action: () => navigate('metadata', o.name),
          }))
      : [];
  const filtered = search.trim()
    ? [
        ...commands.filter(c => matches(`${c.label} ${c.sub || ''} ${c.group}`, search)),
        ...objectCommands,
      ]
    : commands;
  const selIndex = Math.min(sel, Math.max(0, filtered.length - 1));

  useEffect(() => {
    listRef.current?.querySelector('.command-palette-item.selected')?.scrollIntoView({
      block: 'nearest',
    });
  }, [selIndex, search]);

  const run = cmd => {
    if (!cmd) return;
    onClose();
    cmd.action();
  };

  const onKeyDown = e => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSel(i => (i + 1) % Math.max(1, filtered.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSel(i => (i - 1 + filtered.length) % Math.max(1, filtered.length));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      run(filtered[selIndex]);
    }
  };

  let lastGroup = null;
  return (
    <div
      className="modal-backdrop command-palette-backdrop"
      onMouseDown={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={cardRef}
        className="modal-card command-palette-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
      >
        <input
          ref={inputRef}
          type="text"
          placeholder="Type a command, section, or org…"
          value={search}
          onChange={e => {
            setSearch(e.target.value);
            setSel(0);
          }}
          onKeyDown={onKeyDown}
          className="command-palette-input"
          aria-label="Search commands"
          aria-activedescendant={`cp-${selIndex}`}
        />
        <div className="command-palette-list" ref={listRef} role="listbox" aria-label="Commands">
          {filtered.length === 0 && <div className="command-palette-empty">No matches.</div>}
          {filtered.map((cmd, i) => {
            const header =
              !search.trim() && cmd.group !== lastGroup ? (
                <div className="command-palette-group">{cmd.group}</div>
              ) : null;
            lastGroup = cmd.group;
            return (
              <React.Fragment key={cmd.group + cmd.label}>
                {header}
                <button
                  id={`cp-${i}`}
                  role="option"
                  aria-selected={i === selIndex}
                  className={`command-palette-item ${i === selIndex ? 'selected' : ''}`}
                  onMouseMove={() => i !== selIndex && setSel(i)}
                  onClick={() => run(cmd)}
                >
                  <Icon name={cmd.icon || 'arrowRight'} />
                  <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {cmd.label}
                    {cmd.sub && (
                      <span style={{ color: 'var(--text-faint)', marginLeft: 8, fontSize: 12 }}>
                        {cmd.sub}
                      </span>
                    )}
                  </span>
                  <span className="cp-hint">
                    {cmd.env && <EnvBadge env={cmd.env} compact />}
                    {cmd.hint?.map(k => (
                      <span key={k} className="kbd">
                        {k}
                      </span>
                    ))}
                    {search.trim() && !cmd.hint && !cmd.env && <span>{cmd.group}</span>}
                  </span>
                </button>
              </React.Fragment>
            );
          })}
        </div>
        <div className="command-palette-foot">
          <span>
            <span className="kbd">↑</span>
            <span className="kbd">↓</span> navigate
          </span>
          <span>
            <span className="kbd">↵</span> run
          </span>
          <span>
            <span className="kbd">esc</span> close
          </span>
        </div>
      </div>
    </div>
  );
}

const SHORTCUTS = [
  {
    group: 'Everywhere',
    items: [
      [[MOD, 'K'], 'Command palette'],
      [[ALT, '0–9'], 'Jump to a section'],
      [[MOD, '\\'], 'Toggle sidebar'],
      [['?'], 'This sheet'],
    ],
  },
  {
    group: 'Query editor',
    items: [
      [[MOD, '↵'], 'Run query (or the selected statement)'],
      [[MOD, '⇧', 'F'], 'Format SOQL'],
      [[MOD, 'F'], 'Find in editor'],
      [[MOD, '/'], 'Toggle comment'],
      [['Tab'], 'Indent (Esc, then Tab, leaves the editor)'],
      [['Ctrl', 'Space'], 'Autocomplete'],
      [[MOD, 'S'], 'Save pending edits'],
      [['Space'], 'Inspect selected row'],
      [[ALT, 'Click'], 'Copy a cell value'],
    ],
  },
  {
    group: 'Salesforce pages',
    items: [
      [[ALT, '⇧', 'S'], 'Open the DevToolkit menu'],
      [[ALT, '⇧', 'K'], 'Search Setup, objects, fields, records'],
      [[ALT, '⇧', 'F'], 'All fields of this record'],
      [['Esc'], 'Close the menu'],
    ],
  },
];

function ShortcutsSheet({ onClose }) {
  const cardRef = useRef(null);
  useFocusTrap(cardRef);
  useEffect(() => {
    const onKey = e => {
      if (e.key === 'Escape' || e.key === '?') {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div
      className="modal-backdrop"
      onMouseDown={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={cardRef}
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        style={{ width: 640 }}
      >
        <h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Icon name="keyboard" /> Keyboard shortcuts
        </h2>
        <div className="shortcut-grid">
          {SHORTCUTS.map(g => (
            <React.Fragment key={g.group}>
              <div className="shortcut-group-title">{g.group}</div>
              {g.items.map(([keys, desc]) => (
                <div className="shortcut-row" key={desc}>
                  <span>{desc}</span>
                  <span className="shortcut-keys">
                    {keys.map(k => (
                      <span key={k} className="kbd">
                        {k}
                      </span>
                    ))}
                  </span>
                </div>
              ))}
            </React.Fragment>
          ))}
        </div>
      </div>
    </div>
  );
}

const container = document.getElementById('root');
if (container) {
  const root = createRoot(container);
  root.render(
    <ErrorBoundary name="DevToolkit">
      <App />
    </ErrorBoundary>
  );
}
