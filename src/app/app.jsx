// src/app/app.jsx
import React, { useState, useEffect, useRef, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import * as storage from '../lib/storage.js';
import { scanAndCaptureActiveSession } from '../lib/sessionScanner.js';
import { AppContext } from './AppContext.jsx';
import { unlockWithBiometric } from '../lib/biometric.js';
import { Icon } from './icons.jsx';
import { ErrorBoundary } from './ErrorBoundary.jsx';
import { hasSiteAccess, requestSiteAccess } from '../lib/siteAccess.js';
import { ConfirmWriteModal, needsTypedConfirm } from './ConfirmWrite.jsx';
import { applyAppearance, MOD, ALT } from './appearance.js';

import { setPendingQuery } from './panels/QueryPanel.jsx';
import { ActivePanel } from './ActivePanel.jsx';
import { ApiMeter } from './ApiMeter.jsx';
import { NAV_ITEMS, NAV_IDS } from './navItems.js';
import { normalizePins, sectionForDigit, shortcutMap, LEGACY_PINS } from '../lib/navPins.js';
import { Sidebar } from './Sidebar.jsx';
import { EnvBand } from './EnvBand.jsx';
import { CommandPalette } from './CommandPalette.jsx';
import { ShortcutsSheet } from './ShortcutsSheet.jsx';
import { LockScreen } from './LockScreen.jsx';
import { OrgSwitcher } from './OrgSwitcher.jsx';

const Welcome = lazy(() => import('./Welcome.jsx'));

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
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [showHints, setShowHints] = useState(false);
  const [toasts, setToasts] = useState([]);
  // Pinned sidebar sections; Alt+1…9 follow them. Kept in a ref too for the key handler.
  const [navPins, setNavPinsState] = useState(() => normalizePins(undefined, NAV_IDS));
  const pinsRef = useRef(navPins);
  pinsRef.current = navPins;
  const setNavPins = async pins => {
    const next = normalizePins(pins, NAV_IDS);
    setNavPinsState(next);
    await storage.setSettings({ navPins: next });
  };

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

  /** @param {{label: string, onClick: () => void}} [action] an optional button, e.g. Undo */
  const addToast = (message, type = 'info', action = null) => {
    const id = Math.random().toString(36).substring(2, 9);
    // Keep at most 3 on screen; errors stay longer so they can be read.
    setToasts(prev => [...prev.slice(-2), { id, message, type, action }]);
    setTimeout(
      () => setToasts(prev => prev.filter(t => t.id !== id)),
      action ? 10000 : type === 'error' ? 7000 : type === 'warning' ? 5000 : 2600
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
      const pins = normalizePins(settings.navPins, NAV_IDS);
      setNavPinsState(pins);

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

      // Shortcuts used to follow list position. Tell existing users once, with an Undo;
      // first-run users just get the defaults saved (no map to undo).
      const hadOrgs = Object.keys(await storage.getOrgs()).length > 0;
      if (settings.navPins === undefined && !hadOrgs) {
        await storage.setSettings({ navPins: pins });
      } else if (settings.navPins === undefined) {
        await storage.setSettings({ navPins: pins });
        const names = pins
          .slice(0, 4)
          .map((id, i) => `${ALT}${i + 1} ${NAV_ITEMS.find(n => n.id === id)?.label}`)
          .join(', ');
        addToast(
          `Shortcuts now follow your pinned sections: ${names}… Pin or unpin from the sidebar.`,
          'info',
          { label: 'Undo', onClick: () => setNavPins(LEGACY_PINS) }
        );
      }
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
        const id = sectionForDigit(pinsRef.current, e.code.slice(5));
        if (id) {
          e.preventDefault();
          navigate(id);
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
    navPins,
    setNavPins,
    orgCount: Object.keys(orgs).length,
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
      <LockScreen
        unlockInput={unlockInput}
        setUnlockInput={setUnlockInput}
        unlockError={unlockError}
        onUnlock={handleUnlock}
        hasBiometric={hasBiometric}
        onBiometricUnlock={() => handleBiometricUnlock()}
        onEmergencyReset={handleEmergencyReset}
      />
    );
  }

  // Routing render

  const isProduction = activeOrg?.env === 'production';
  const currentNav = NAV_ITEMS.find(n => n.id === routeState.route) || NAV_ITEMS[0];
  // First run: no orgs yet. Orgs and Settings stay reachable; everything else needs an org.
  const showWelcome =
    Object.keys(orgs).length === 0 && !['orgs', 'settings'].includes(routeState.route);

  return (
    <AppContext.Provider value={ctx}>
      <div
        className={`shell ${sidebarCollapsed ? 'collapsed' : ''} ${isProduction ? `env-production ${activeOrg.quietProdBand ? 'has-quiet-band' : 'has-band'}` : ''} ${showHints ? 'show-hints' : ''}`}
      >
        <Sidebar
          route={routeState.route}
          pins={navPins}
          setPins={setNavPins}
          navigate={navigate}
          toggleSidebar={toggleSidebar}
        />

        <div className="main">
          <EnvBand org={activeOrg} />
          <header className="topbar">
            <div className="topbar-left">
              <span className="topbar-title">{currentNav.label}</span>
              <span className="topbar-sep">/</span>
              <OrgSwitcher
                orgs={orgs}
                activeOrg={activeOrg}
                activeOrgId={activeOrgId}
                open={showOrgMenu}
                setOpen={setShowOrgMenu}
                onSelect={async id => {
                  await storage.setActiveOrgId(id);
                  setShowOrgMenu(false);
                  await loadAppData();
                }}
                onManage={() => {
                  setShowOrgMenu(false);
                  navigate('orgs');
                }}
              />
            </div>

            <div className="topbar-right">
              <ApiMeter org={activeOrg} />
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
              {showWelcome ? (
                <Suspense fallback={null}>
                  <Welcome
                    onConnected={loadAppData}
                    addToast={addToast}
                    navigate={navigate}
                    setNavPins={setNavPins}
                  />
                </Suspense>
              ) : (
                <ActivePanel
                  route={routeState.route}
                  param={routeState.param}
                  orgId={activeOrgId}
                />
              )}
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
            {t.action && (
              <button
                className="toast-action"
                onClick={() => {
                  t.action.onClick();
                  setToasts(prev => prev.filter(x => x.id !== t.id));
                }}
              >
                {t.action.label}
              </button>
            )}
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
          navPins={navPins}
          setNavPins={setNavPins}
        />
      )}

      {shortcutsOpen && (
        <ShortcutsSheet onClose={() => setShortcutsOpen(false)} keys={shortcutMap(navPins)} />
      )}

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

const container = document.getElementById('root');
if (container) {
  const root = createRoot(container);
  root.render(
    <ErrorBoundary name="DevToolkit">
      <App />
    </ErrorBoundary>
  );
}
