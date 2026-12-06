// Settings: pinned sidebar sections (they own Alt+1…9) and work-style presets; and the
// section index with a filter that sits beside the settings.
import React, { useEffect, useState } from 'react';
import { useApp } from '../AppContext.jsx';
import * as storage from '../../lib/storage.js';
import { ALT } from '../appearance.js';
import { Icon } from '../icons.jsx';
import { NAV_ITEMS } from '../navItems.js';
import { LEGACY_PINS, MAX_PINS, PRESETS, movePin, togglePin } from '../../lib/navPins.js';

export function SidebarSettings() {
  const { navPins = [], setNavPins } = useApp();
  const [persona, setPersona] = useState(null);
  useEffect(() => {
    storage.getSettings().then(s => setPersona(s.persona || null));
  }, []);
  const unpinned = NAV_ITEMS.filter(n => !navPins.includes(n.id));
  const label = id => NAV_ITEMS.find(n => n.id === id)?.label || id;

  return (
    <div className="settings-section">
      <h3>Sidebar and shortcuts</h3>
      <div className="section-desc">
        Pinned sections sit at the top of the sidebar and get {ALT}+1…{MAX_PINS} in this order.{' '}
        {ALT}+0 is always Settings.
      </div>

      <div className="settings-row" style={{ alignItems: 'flex-start' }}>
        <div>
          <div className="settings-row-label">Work style</div>
          <div className="settings-row-sub">Picks a set of pins. You can change them after.</div>
        </div>
        <div className="segmented" role="radiogroup" aria-label="Work style">
          {Object.entries(PRESETS).map(([key, p]) => (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={persona === key}
              className={persona === key ? 'on' : ''}
              title={p.sub}
              onClick={async () => {
                setPersona(key);
                await storage.setSettings({ persona: key });
                await setNavPins(p.pins);
              }}
            >
              {p.label.replace(/^I (mostly )?/, '')}
            </button>
          ))}
        </div>
      </div>

      <div className="settings-row" style={{ alignItems: 'flex-start' }}>
        <div>
          <div className="settings-row-label">Pinned sections</div>
          <div className="settings-row-sub">
            {navPins.length} of {MAX_PINS}.{' '}
            <button className="link-btn" onClick={() => setNavPins(LEGACY_PINS)}>
              Use the old shortcuts
            </button>
          </div>
        </div>
        <div className="pin-list" aria-label="Pinned sections">
          {navPins.map((id, i) => (
            <div className="pin-list-row" key={id}>
              <span className="kbd">
                {ALT}
                {i + 1}
              </span>
              <span>{label(id)}</span>
              <span className="spacer" />
              <button
                className="icon-btn"
                aria-label={`Move ${label(id)} up`}
                disabled={i === 0}
                onClick={() => setNavPins(movePin(navPins, id, -1))}
              >
                <Icon name="chevronUp" size={12} />
              </button>
              <button
                className="icon-btn"
                aria-label={`Move ${label(id)} down`}
                disabled={i === navPins.length - 1}
                onClick={() => setNavPins(movePin(navPins, id, 1))}
              >
                <Icon name="chevronDown" size={12} />
              </button>
              <button
                className="icon-btn"
                aria-label={`Unpin ${label(id)}`}
                onClick={() => setNavPins(togglePin(navPins, id))}
              >
                <Icon name="x" size={12} />
              </button>
            </div>
          ))}
          {navPins.length < MAX_PINS && unpinned.length > 0 && (
            <select
              aria-label="Pin a section"
              value=""
              onChange={e => e.target.value && setNavPins(togglePin(navPins, e.target.value))}
            >
              <option value="">Pin a section…</option>
              {unpinned.map(n => (
                <option key={n.id} value={n.id}>
                  {n.label}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>
    </div>
  );
}

const slug = t =>
  'set-' +
  t
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/**
 * Sticky list of the settings sections plus a filter over their text. Works on the rendered
 * sections (each `.settings-section` with an `h3`), so new sections show up on their own.
 */
export function SettingsIndex() {
  const [sections, setSections] = useState([]);
  const [q, setQ] = useState('');

  useEffect(() => {
    const collect = () => {
      const els = [...document.querySelectorAll('.settings-body .settings-section')];
      setSections(
        els
          .map(el => {
            const h = el.querySelector('h3');
            if (!h) return null;
            el.id ||= slug(h.textContent);
            return { id: el.id, title: h.textContent };
          })
          .filter(Boolean)
      );
    };
    collect();
    // Some sections render after their data loads.
    const t = setTimeout(collect, 400);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    const term = q.trim().toLowerCase();
    for (const el of document.querySelectorAll('.settings-body .settings-section')) {
      const title = (el.querySelector('h3')?.textContent || '').toLowerCase();
      const rows = [...el.querySelectorAll('.settings-row')];
      if (!term || title.includes(term)) {
        el.classList.remove('settings-hidden');
        rows.forEach(r => r.classList.remove('settings-hidden'));
        continue;
      }
      let any = false;
      for (const r of rows) {
        const hit = r.textContent.toLowerCase().includes(term);
        r.classList.toggle('settings-hidden', !hit);
        any ||= hit;
      }
      if (!rows.length) any = el.textContent.toLowerCase().includes(term);
      el.classList.toggle('settings-hidden', !any);
    }
  }, [q]);

  return (
    <nav className="settings-index" aria-label="Settings sections">
      <input
        className="input"
        type="search"
        placeholder="Find a setting…"
        aria-label="Find a setting"
        value={q}
        onChange={e => setQ(e.target.value)}
      />
      {sections.map(s => (
        <a
          key={s.id}
          href={`#${s.id}`}
          onClick={e => {
            e.preventDefault();
            document.getElementById(s.id)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
          }}
        >
          {s.title}
        </a>
      ))}
    </nav>
  );
}
