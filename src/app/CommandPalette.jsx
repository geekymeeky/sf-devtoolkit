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

/** Fuzzy-ish match: every whitespace-separated term must appear, in any order. */
function matches(text, query) {
  const t = text.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every(term => t.includes(term));
}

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
}) {
  const [search, setSearch] = useState('');
  const [sel, setSel] = useState(0);
  const [objects, setObjects] = useState([]);
  const [importTemplates, setImportTemplates] = useState([]);
  useEffect(() => {
    storage.getImportTemplates().then(setImportTemplates);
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
