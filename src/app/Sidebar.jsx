// Sidebar: pinned sections first (they own Alt+1…9), then the rest in their usual sections.
import React from 'react';
import { Icon } from './icons.jsx';
import { MOD, ALT } from './appearance.js';
import { NAV_ITEMS } from './navItems.js';
import { shortcutMap, togglePin, MAX_PINS } from '../lib/navPins.js';

function NavButton({ item, active, digit, pinned, canPin, onNavigate, onTogglePin }) {
  return (
    <div className={`nav-row ${pinned ? 'is-pinned' : ''}`}>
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
      {(pinned || canPin) && (
        <button
          className="nav-pin"
          aria-label={pinned ? `Unpin ${item.label}` : `Pin ${item.label}`}
          title={pinned ? 'Unpin' : `Pin to the top (gets an ${ALT}+number shortcut)`}
          aria-pressed={pinned}
          onClick={() => onTogglePin(item.id)}
        >
          <Icon name="pin" size={12} />
        </button>
      )}
    </div>
  );
}

export function Sidebar({ route, pins, setPins, navigate, toggleSidebar }) {
  const keys = shortcutMap(pins);
  const pinnedItems = pins.map(id => NAV_ITEMS.find(n => n.id === id)).filter(Boolean);
  const rest = NAV_ITEMS.filter(n => !pins.includes(n.id));
  const sections = [...new Set(rest.map(n => n.section))];
  const canPin = pins.length < MAX_PINS;
  const onTogglePin = id => setPins(togglePin(pins, id));
  const row = (item, pinned) => (
    <NavButton
      key={item.id}
      item={item}
      active={route === item.id}
      digit={keys[item.id]}
      pinned={pinned}
      canPin={canPin}
      onNavigate={navigate}
      onTogglePin={onTogglePin}
    />
  );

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
        {pinnedItems.length > 0 && (
          <>
            <div className="nav-section">Pinned</div>
            <div className="nav-group">{pinnedItems.map(item => row(item, true))}</div>
          </>
        )}
        {sections.map(section => (
          <React.Fragment key={section}>
            <div className="nav-section">{section}</div>
            <div className="nav-group">
              {rest.filter(n => n.section === section).map(item => row(item, false))}
            </div>
          </React.Fragment>
        ))}
      </div>

      <div className="sidebar-foot">
        <div className="foot-status" title="No backend. No telemetry.">
          <Icon name="shield" size={13} />
          <span>Local-only</span>
        </div>
        <button
          className="sidebar-toggle"
          title={`Toggle sidebar (${MOD}+\\)`}
          aria-label="Toggle sidebar"
          onClick={toggleSidebar}
        >
          <Icon name="panelLeft" />
        </button>
      </div>
    </nav>
  );
}
