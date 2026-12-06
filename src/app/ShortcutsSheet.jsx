// Keyboard shortcuts sheet (?).
import React, { useEffect, useRef } from 'react';
import { Icon } from './icons.jsx';
import { useFocusTrap } from './Dialog.jsx';
import { MOD, ALT } from './appearance.js';
import { NAV_ITEMS } from './navItems.js';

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
      [[ALT, '⇧', 'S'], 'Open the DevToolkit menu'],
      [[ALT, '⇧', 'K'], 'Search Setup, objects, fields, records'],
      [[ALT, '⇧', 'F'], 'All fields of this record'],
      [['Esc'], 'Close the menu'],
    ],
  },
];

/** Alt+digit rows for the pinned sections, in key order (Alt+0 last). */
function sectionGroup(keys) {
  const items = Object.entries(keys)
    .sort(([, a], [, b]) => (a === '0' ? 10 : +a) - (b === '0' ? 10 : +b))
    .map(([id, digit]) => [[ALT, digit], NAV_ITEMS.find(n => n.id === id)?.label || id]);
  return { group: 'Sections (pin more from the sidebar)', items };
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
        aria-label="Keyboard shortcuts"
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
      </div>
    </div>
  );
}
