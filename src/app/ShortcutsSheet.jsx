// Keyboard shortcuts sheet (?).
import React, { useEffect, useRef } from 'react';
import { Icon } from './icons.jsx';
import { useFocusTrap } from './Dialog.jsx';
import { MOD, ALT } from './appearance.js';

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

export function ShortcutsSheet({ onClose }) {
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
