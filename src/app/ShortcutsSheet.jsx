// Help sheet (?): keyboard shortcuts, then links to the docs and to send feedback.
import React, { useEffect, useRef } from 'react';
import { Icon } from './icons.jsx';
import { useFocusTrap } from './Dialog.jsx';
import { MOD, ALT } from './appearance.js';
import { NAV_ITEMS } from './navItems.js';
import { DOCS_URL, FEEDBACK_URL, ROADMAP_URL, CHANGELOG_URL, extensionVersion } from './links.js';

const labelFor = id => (id === 'settings' ? 'Settings' : NAV_ITEMS.find(n => n.id === id)?.label);

const SHORTCUTS = [
  {
    group: 'Everywhere',
    items: [
      [[MOD, 'K'], 'Command palette'],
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
      [[ALT, '⇧', 'K'], 'DevToolkit: record actions, Setup, objects, fields, records'],
      [[ALT, '⇧', 'F'], 'All fields of this record'],
      [['Esc'], 'Close'],
    ],
  },
];

/** Alt+digit rows for the sidebar sections, in key order (Alt+0 last). */
function sectionGroup(keys) {
  const items = Object.entries(keys)
    .sort(([, a], [, b]) => (a === '0' ? 10 : +a) - (b === '0' ? 10 : +b))
    .map(([id, digit]) => [[ALT, digit], labelFor(id) || id]);
  return { group: 'Sections', items };
}

export function ShortcutsSheet({ onClose, keys = { settings: '0' } }) {
  const groups = [SHORTCUTS[0], sectionGroup(keys), ...SHORTCUTS.slice(1)];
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
        aria-label="Help and keyboard shortcuts"
        style={{ width: 640 }}
      >
        <h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Icon name="keyboard" /> Keyboard shortcuts
        </h2>
        <div className="shortcut-grid">
          {groups.map(g => (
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
        <section className="help-foot" aria-labelledby="help-title">
          <h3 id="help-title">Help and feedback</h3>
          <p className="section-desc">
            DevToolkit {extensionVersion() && `v${extensionVersion()} `}has no telemetry, so
            feedback only reaches us when you send it.
          </p>
          <div className="help-links">
            <a href={DOCS_URL} target="_blank" rel="noreferrer">
              Documentation and recipes
            </a>
            <a href={FEEDBACK_URL} target="_blank" rel="noreferrer">
              Report a bug or suggest a feature
            </a>
            <a href={ROADMAP_URL} target="_blank" rel="noreferrer">
              Roadmap
            </a>
            <a href={CHANGELOG_URL} target="_blank" rel="noreferrer">
              What's new
            </a>
          </div>
        </section>
      </div>
    </div>
  );
}
