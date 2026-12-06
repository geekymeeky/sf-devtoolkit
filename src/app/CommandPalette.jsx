// Command palette (Ctrl/Cmd+K): sections, org actions, objects and import templates.
import React, { useState, useEffect, useRef } from 'react';
import * as storage from '../lib/storage.js';
import * as sfClient from '../lib/sfClient.js';
import { scanAndCaptureActiveSession } from '../lib/sessionScanner.js';
import { Icon, EnvBadge } from './icons.jsx';
import { useFocusTrap } from './Dialog.jsx';
import { DOCS_URL, FEEDBACK_URL } from './links.js';
import { applyAppearance, MOD, ALT } from './appearance.js';
import { NAV_ITEMS } from './navItems.js';
import { rankItems } from '../lib/paletteRank.js';
import { shortcutMap, togglePin, MAX_PINS } from '../lib/navPins.js';
import { getLastLog, getRecentRecords, recentQueries, recentOrgs } from '../lib/recents.js';
import { openInQuery } from './panels/query/shared.js';

const oneLine = soql => soql.replace(/\s+/g, ' ').trim();
const ago = ts => {
  const m = Math.round((Date.now() - ts) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
};

export function CommandPalette({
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
  navPins = [],
  setNavPins,
}) {
  const [search, setSearch] = useState('');
  const [sel, setSel] = useState(0);
  const [objects, setObjects] = useState([]);
  const [importTemplates, setImportTemplates] = useState([]);
  const [history, setHistory] = useState([]);
  useEffect(() => {
    storage.getImportTemplates().then(setImportTemplates);
    storage
      .getHistory()
      .then(setHistory)
      .catch(() => {});
  }, []);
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

  const keys = shortcutMap(navPins);
  const route = (window.location.hash.replace(/^#\//, '').split(/[/?]/)[0] || 'query').trim();
  const routeNav = NAV_ITEMS.find(n => n.id === route);
  const switchTo = org => async () => {
    await storage.setActiveOrgId(org.id);
    await storage.touchOrg(org.id);
    await loadAppData();
  };

  // What you were doing: shown first when the search is empty.
  const lastLog = activeOrg ? getLastLog(activeOrg.id) : null;
  const contextual = [
    ...(lastLog
      ? [
          {
            label: `Continue: ${lastLog.label}`,
            sub: `debug log · ${ago(lastLog.at)}`,
            group: 'Continue',
            icon: 'terminal',
            action: () => navigate('logs', lastLog.id),
          },
        ]
      : []),
    ...(activeOrg ? recentQueries(history, activeOrg.id, 5) : []).map(h => ({
      label: oneLine(h.soql).slice(0, 90),
      sub: `${h.rowCount ?? '?'} rows · ${ago(h.ranAt)}`,
      group: 'Recent queries',
      icon: 'database',
      mono: true,
      action: () => openInQuery(h.soql, navigate),
    })),
    ...(activeOrg ? getRecentRecords(activeOrg.id).slice(0, 4) : []).map(r => ({
      label: `${r.object} ${r.id}`,
      sub: `record · ${ago(r.at)}`,
      group: 'Recent records',
      icon: 'fileText',
      mono: true,
      action: () =>
        openInQuery(`SELECT FIELDS(ALL) FROM ${r.object} WHERE Id = '${r.id}' LIMIT 1`, navigate),
    })),
    ...recentOrgs(orgs, activeOrg?.id || null, 3).map(org => ({
      label: `Switch to ${org.label}`,
      sub: org.username || org.instanceUrl,
      group: 'Switch org',
      icon: 'cloud',
      env: org.env,
      action: switchTo(org),
    })),
  ];

  // Sections: pinned ones first (they have Alt keys), then the rest in sidebar order.
  const navOrder = [
    ...navPins.map(id => NAV_ITEMS.find(n => n.id === id)).filter(Boolean),
    ...NAV_ITEMS.filter(n => !navPins.includes(n.id)),
  ];

  const commands = [
    ...navOrder.map(nav => ({
      label: `Go to ${nav.label}`,
      group: 'Go to',
      icon: nav.icon,
      hint: keys[nav.id] ? [ALT, keys[nav.id]] : undefined,
      action: () => navigate(nav.id),
    })),
    ...(routeNav && setNavPins
      ? [
          navPins.includes(route)
            ? {
                label: `Unpin ${routeNav.label} from the sidebar`,
                group: 'View',
                icon: 'pin',
                action: () => setNavPins(togglePin(navPins, route)),
              }
            : {
                label: `Pin ${routeNav.label} to the sidebar`,
                sub:
                  navPins.length >= MAX_PINS
                    ? 'nine are pinned already'
                    : `gets ${ALT}${navPins.length + 1}`,
                group: 'View',
                icon: 'pin',
                action: () => setNavPins(togglePin(navPins, route)),
              },
        ]
      : []),
    {
      label: 'Release checklist',
      sub: 'compare → package → validate → test → deploy',
      group: 'Go to',
      icon: 'check',
      action: () => navigate('release'),
      searchOnly: true,
    },
    ...Object.values(orgs).map(org => ({
      label: `Switch to ${org.label}`,
      sub: org.username || org.instanceUrl,
      group: 'Orgs',
      icon: 'cloud',
      env: org.env,
      searchOnly: true,
      action: switchTo(org),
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
    ...importTemplates.map(t => ({
      label: `Run import template: ${t.name}`,
      sub: t.object ? `${t.operation || 'insert'} ${t.object}` : undefined,
      group: 'Data',
      icon: 'upload',
      action: () => navigate('import', `tpl:${encodeURIComponent(t.name)}`),
    })),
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
      ? rankItems(
          objects.map(o => ({ ...o, label: o.label, name: o.name })),
          search,
          8
        ).map(o => ({
          label: `${o.label} (${o.name})`,
          group: 'Objects',
          icon: 'layers',
          sub: 'fields',
          action: () => navigate('metadata', o.name),
        }))
      : [];
  // Empty search: what you were doing, then sections. Typing: one ranked list (same
  // ranking as the palette on Salesforce pages).
  const filtered = search.trim()
    ? [
        ...rankItems(
          [...contextual, ...commands].map(c => ({ ...c, keywords: c.group })),
          search,
          40
        ),
        ...objectCommands,
      ]
    : [...contextual, ...commands.filter(c => !c.searchOnly)];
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
          placeholder="Search queries, records, sections, orgs, commands…"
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
              <React.Fragment key={`${cmd.group}-${i}-${cmd.label}`}>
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
                  <span
                    className={cmd.mono ? 'mono' : undefined}
                    style={{
                      minWidth: 0,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      fontSize: cmd.mono ? 12 : undefined,
                    }}
                  >
                    {cmd.label}
                    {cmd.sub && (
                      <span style={{ color: 'var(--text-dim)', marginLeft: 8, fontSize: 12 }}>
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
