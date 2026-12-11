// Sidebar: nine sections in a fixed order (Alt+1…9), Settings in the footer (Alt+0).
// Before the first org connects it shows only Orgs: every other section would be a dead end.
import React, { useState } from 'react';
import { Icon } from './icons.jsx';
import { MOD, ALT } from './appearance.js';
import { NAV_ITEMS, sectionOf, shortcutMap } from './navItems.js';
import { TrustDialog } from './panels/TrustSettings.jsx';

function NavButton({ item, active, digit, onNavigate }) {
  return (
    <button
      className={`nav-item ${active ? 'active' : ''}`}
      data-route={item.id}
      data-tooltip={digit ? `${item.label}  ${ALT}${digit}` : item.label}
      aria-current={active ? 'page' : undefined}
      aria-keyshortcuts={digit ? `Alt+${digit}` : undefined}
      onClick={() => onNavigate(item.id)}
    >
      <span className="nav-ic">
        <Icon name={item.icon} />
      </span>
      <span className="nav-text">{item.label}</span>
      {digit && (
        <span className="kbd nav-kbd">
          {ALT}
          {digit}
        </span>
      )}
    </button>
  );
}

export function Sidebar({ route, navigate, toggleSidebar, hasOrgs = true }) {
  const keys = shortcutMap();
  const activeSection = sectionOf(route)?.id;
  const items = hasOrgs ? NAV_ITEMS : NAV_ITEMS.filter(n => n.id === 'orgs');
  const sections = [...new Set(items.map(n => n.section))];
  const [trustOpen, setTrustOpen] = useState(false);

  return (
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

      <div className="sidebar-scroll">
        {sections.map(section => (
          <React.Fragment key={section}>
            <div className="nav-section">{section}</div>
            <div className="nav-group">
              {items
                .filter(n => n.section === section)
                .map(item => (
                  <NavButton
                    key={item.id}
                    item={item}
                    active={activeSection === item.id}
                    digit={hasOrgs ? keys[item.id] : undefined}
                    onNavigate={navigate}
                  />
                ))}
            </div>
          </React.Fragment>
        ))}
      </div>

      <div className="sidebar-foot">
        <button
          className="foot-status foot-status-btn"
          title="No backend. No telemetry. See how."
          onClick={() => setTrustOpen(true)}
        >
          <Icon name="shield" size={13} />
          <span>Local-only</span>
        </button>
        <div className="foot-actions">
          <button
            className={`sidebar-toggle foot-settings ${route === 'settings' ? 'active' : ''}`}
            data-route="settings"
            title={`Settings (${ALT}0)`}
            aria-label="Settings"
            aria-current={route === 'settings' ? 'page' : undefined}
            onClick={() => navigate('settings')}
          >
            <Icon name="settings" />
          </button>
          <button
            className="sidebar-toggle"
            title={`Toggle sidebar (${MOD}+\\)`}
            aria-label="Toggle sidebar"
            onClick={toggleSidebar}
          >
            <Icon name="panelLeft" />
          </button>
        </div>
      </div>
      {trustOpen && <TrustDialog onClose={() => setTrustOpen(false)} />}
    </nav>
  );
}

/** Tabs for a section's views (Metadata: Components · Relationships · Flows). */
export function ViewTabs({ route, navigate }) {
  const section = sectionOf(route);
  if (!section?.views) return null;
  return (
    <nav className="view-tabs" aria-label={`${section.label} views`}>
      {section.views.map(v => (
        <button
          key={v.id}
          className={`view-tab ${v.id === route ? 'active' : ''}`}
          data-view={v.id}
          aria-current={v.id === route ? 'page' : undefined}
          onClick={() => navigate(v.id)}
        >
          {v.label}
        </button>
      ))}
    </nav>
  );
}
