import React, { useState, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import * as storage from "../lib/storage.js";
import { smartLaunch } from "../lib/sfClient.js";
import { scanAndCaptureActiveSession } from "../lib/sessionScanner.js";
import { CommandPalette } from "../components/CommandPalette.jsx";

function PopupApp() {
  const [orgs, setOrgs] = useState({});
  const [activeOrgId, setActiveOrgId] = useState(null);
  const [isLocked, setIsLocked] = useState(false);
  const [vaultMeta, setVaultMeta] = useState({ enabled: false });
  const [loading, setLoading] = useState(true);
  const [launchingId, setLaunchingId] = useState(null);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);

  const loadData = async () => {
    await storage.loadSession();
    const meta = await storage.getVaultMeta();
    setVaultMeta(meta);
    const locked = await storage.isLocked();
    setIsLocked(locked);

    if (!meta.enabled) {
      await storage.loadUnencryptedTokensIfAny();
    } else if (locked) {
      scanAndCaptureActiveSession(true).then(async (newOrgId) => {
        if (newOrgId) {
          setOrgs(await storage.getOrgs());
          setActiveOrgId(await storage.getActiveOrgId());
        }
      }).catch(console.error);
    }

    const allOrgs = await storage.getOrgs();
    setOrgs(allOrgs);
    setActiveOrgId(await storage.getActiveOrgId());
  };

  useEffect(() => {
    loadData().finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(prev => !prev);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  const openApp = (hash = "") => {
    chrome.tabs.create({ url: chrome.runtime.getURL("src/app/app.html") + hash });
  };

  const handleNavigateFromCommandPalette = (route, param) => {
    const hash = "#/" + route + (param ? "/" + param : "");
    openApp(hash);
    window.close();
  };

  const handleLaunch = async (id, e) => {
    e.stopPropagation();
    try {
      setLaunchingId(id);
      await smartLaunch(id);
      window.close();
    } catch (err) {
      setLaunchingId(null);
      if (err.message && err.message.includes("Vault is locked")) {
        openApp();
        window.close();
      } else {
        alert(err.message);
      }
    }
  };

  const handleOrgClick = async (id) => {
    await storage.setActiveOrgId(id);
    openApp("#/query");
    window.close();
  };

  const [popupFilter, setPopupFilter] = useState("");
  const ids = Object.keys(orgs);
  const filteredIds = ids.filter(id => {
    if (!popupFilter.trim()) return true;
    const q = popupFilter.toLowerCase();
    const org = orgs[id];
    return (org.label || "").toLowerCase().includes(q) || (org.username || "").toLowerCase().includes(q) || (org.env || "").toLowerCase().includes(q);
  });

  const navItems = [
    { id: "query", label: "Query Workbench" },
    { id: "rest", label: "REST Explorer" },
    { id: "metadata", label: "Metadata Explorer" },
    { id: "import", label: "CSV Importer" },
    { id: "saved", label: "Saved & History" },
    { id: "settings", label: "Settings" }
  ];

  if (loading) {
    return (
      <div className="popup" style={{ height: '180px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ color: 'var(--text-dim)', fontSize: '12px' }}>Loading orgs…</div>
      </div>
    );
  }

  return (
    <div className="popup">
      <header className="popup-head">
        <div className="brand">
          <span className="brand-glyph">&gt;_</span>
          <span className="brand-name">SF DevToolkit</span>
        </div>
        {vaultMeta.enabled && (
          <span className="lock-pill">{isLocked ? "🔒 Locked" : "🔓 Unlocked"}</span>
        )}
      </header>

      {ids.length >= 3 && (
        <div style={{ padding: '8px 12px 0 12px' }}>
          <input
            type="text"
            placeholder="Search orgs..."
            value={popupFilter}
            onChange={(e) => setPopupFilter(e.target.value)}
            style={{ width: '100%', padding: '4px 8px', fontSize: '11.5px', borderRadius: '4px', border: '1px solid var(--border)', background: 'var(--bg)' }}
          />
        </div>
      )}

      <div className="org-list">
        {isLocked && (
          <div 
            className="org-row" 
            style={{ color: 'var(--warn)', fontSize: '11.5px', cursor: 'pointer' }}
            onClick={() => { openApp("#/orgs"); window.close(); }}
          >
            🔒 Vault is locked. Click here to unlock.
          </div>
        )}

        {!isLocked && ids.length === 0 && (
          <div className="empty-hint" style={{ lineHeight: '1.5', padding: '12px 20px' }}>
            Connect your first org to run blazing-fast SOQL queries and explore metadata. Everything stays securely on your machine.
          </div>
        )}

        {!isLocked && filteredIds.map(id => {
          const org = orgs[id];
          const isActive = id === activeOrgId;
          const isLaunching = launchingId === id;

          return (
            <div 
              key={id}
              className={`org-row ${isActive ? 'active' : ''}`}
              style={{ cursor: 'pointer' }}
              onClick={() => handleOrgClick(id)}
            >
              <span className={`dot ${isActive ? 'dot-live' : ''}`} style={isActive ? { animation: 'pulse 2.2s infinite' } : {}}></span>
              <div className="org-meta">
                <div className="org-label">{org.label}</div>
                <div className="org-sub">{org.username || ""} · {org.env}</div>
              </div>
              <button 
                className="org-launch-btn"
                title="Launch Org in Browser"
                disabled={launchingId !== null}
                onClick={(e) => handleLaunch(id, e)}
              >
                {isLaunching ? "…" : "↗"}
              </button>
            </div>
          );
        })}
      </div>

      <div className="popup-actions">
        {ids.length === 0 ? (
          <button className="btn btn-primary" style={{ width: '100%' }} onClick={() => { openApp("#/orgs"); window.close(); }}>⚡ Connect an Org</button>
        ) : (
          <>
            <button className="btn btn-ghost" onClick={() => { openApp("#/orgs"); window.close(); }}>Manage Orgs</button>
            <button className="btn btn-primary" onClick={() => { openApp("#/query"); window.close(); }}>Open DevToolkit</button>
          </>
        )}
      </div>

      <footer className="popup-foot">
        <span className="dot dot-live" aria-hidden="true" style={{ animation: 'pulse 2.2s infinite' }}></span>
        Runs 100% locally — nothing leaves your browser
      </footer>

      {commandPaletteOpen && (
        <CommandPalette
          onClose={() => setCommandPaletteOpen(false)}
          navigate={handleNavigateFromCommandPalette}
          navItems={navItems}
          orgs={orgs}
          activeOrgId={activeOrgId}
          loadAppData={loadData}
        />
      )}
    </div>
  );
}

const container = document.getElementById('root');
if (container) {
  const root = createRoot(container);
  root.render(<PopupApp />);
}
