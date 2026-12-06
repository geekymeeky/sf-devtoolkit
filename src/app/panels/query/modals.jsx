// Query panel dialogs: save query, review pending changes, shortcuts.
import React, { useState } from 'react';
import { useApp } from '../../AppContext.jsx';
import * as storage from '../../../lib/storage.js';
import * as exportUtils from '../../../lib/exportUtils.js';
import { Icon } from '../../icons.jsx';
import { Dialog as Modal } from '../../Dialog.jsx';

export { Modal };

// ---------------- Save Modal ----------------
export function SaveModal({ soql, org, onClose, onSuccess }) {
  const { toast } = useApp();
  const [name, setName] = useState('');
  const [tags, setTags] = useState('');

  const handleSave = async () => {
    if (!name.trim()) {
      toast('Give the query a name first.', 'error');
      return;
    }
    const tagArray = tags
      .split(',')
      .map(t => t.trim())
      .filter(Boolean);
    await storage.saveSavedQuery({
      id: crypto.randomUUID(),
      name: name.trim(),
      soql,
      orgId: org.id,
      tags: tagArray,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    toast('Query saved.', 'success');
    onSuccess();
  };

  return (
    <Modal onClose={onClose}>
      <h2>Save query</h2>
      <div className="form-row">
        <label>Name</label>
        <input
          placeholder="e.g. Accounts created this week"
          autoFocus
          value={name}
          onChange={e => setName(e.target.value)}
        />
      </div>
      <div className="form-row">
        <label>Tags (comma separated, optional)</label>
        <input
          placeholder="reporting, accounts"
          value={tags}
          onChange={e => setTags(e.target.value)}
        />
      </div>
      <div className="form-row">
        <label>SOQL</label>
        <textarea
          className="soql-editor mono"
          style={{ minHeight: '80px' }}
          readOnly
          value={soql}
        />
      </div>
      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose}>
          Cancel
        </button>
        <button className="btn btn-primary" onClick={handleSave}>
          Save
        </button>
      </div>
    </Modal>
  );
}

// ---------------- Pending Edits Diff Modal ----------------
export function PendingDiffModal({ tab, onCommit, onClose, running }) {
  const { pendingEdits, pendingDeletes, records } = tab.state;
  const flatRecords = exportUtils.flattenRecords(records, true);

  const diffs = [];

  for (const [id, changes] of Object.entries(pendingEdits)) {
    const orig = flatRecords.find(r => r.Id === id) || {};
    for (const [field, newVal] of Object.entries(changes)) {
      diffs.push({
        id,
        field,
        oldVal: orig[field] === undefined || orig[field] === null ? '—' : String(orig[field]),
        newVal: newVal === null ? '—' : String(newVal),
        type: 'UPDATE',
      });
    }
  }

  for (const id of Array.from(pendingDeletes)) {
    const orig = flatRecords.find(r => r.Id === id) || {};
    diffs.push({
      id,
      field: 'RECORD',
      oldVal: orig.Name || orig.Subject || orig.Id || id,
      newVal: 'DELETED',
      type: 'DELETE',
    });
  }

  return (
    <Modal onClose={onClose}>
      <h2 style={{ fontSize: '16px', margin: '0 0 12px 0' }}>
        Review Pending Changes ({diffs.length})
      </h2>
      <p style={{ fontSize: '12px', color: 'var(--text-dim)', margin: '0 0 16px 0' }}>
        Review exact modifications below before committing them to Salesforce.
      </p>
      <div
        style={{
          maxHeight: '350px',
          overflowY: 'auto',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-md)',
          marginBottom: '16px',
        }}
      >
        <table className="results-table" style={{ width: '100%', fontSize: '12px' }}>
          <thead>
            <tr>
              <th>Type</th>
              <th>Record ID</th>
              <th>Field</th>
              <th>Original Value</th>
              <th>New Value</th>
            </tr>
          </thead>
          <tbody>
            {diffs.map((d, i) => (
              <tr key={i}>
                <td>
                  <span
                    className={`pill ${d.type === 'DELETE' ? 'pill-warn' : ''}`}
                    style={
                      d.type === 'UPDATE'
                        ? { background: 'var(--accent-bg)', color: 'var(--accent)' }
                        : {}
                    }
                  >
                    {d.type}
                  </span>
                </td>
                <td className="mono" style={{ fontSize: '11px' }}>
                  {d.id}
                </td>
                <td className="mono" style={{ fontWeight: 600 }}>
                  {d.field}
                </td>
                <td
                  style={{
                    color: 'var(--text-dim)',
                    textDecoration: d.type === 'DELETE' ? 'line-through' : 'none',
                  }}
                >
                  {d.oldVal}
                </td>
                <td
                  style={{
                    fontWeight: 600,
                    color: d.type === 'DELETE' ? 'var(--danger)' : 'var(--success)',
                  }}
                >
                  {d.newVal}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose} disabled={running}>
          Cancel
        </button>
        <button
          className="btn btn-primary"
          onClick={() => {
            onCommit();
            onClose();
          }}
          disabled={running}
        >
          {running ? 'Saving...' : 'Confirm & Save to Salesforce'}
        </button>
      </div>
    </Modal>
  );
}

// ---------------- Shortcuts Modal ----------------
export function ShortcutsModal({ onClose, isMac }) {
  const mod = isMac ? '⌘' : 'Ctrl';
  const shortcuts = [
    { key: `${mod} + Enter`, desc: 'Execute active SOQL query' },
    { key: `${mod} + S`, desc: 'Commit pending row edits/deletions' },
    { key: `${mod} + Shift + F`, desc: 'Format SOQL' },
    { key: `${mod} + K`, desc: 'Open Global Command Palette' },
    { key: 'Space', desc: 'Toggle Record Inspector Quick Look' },
    { key: 'Ctrl + Space', desc: 'Trigger SOQL autocomplete suggestions' },
    { key: 'Delete / ⌘+Backspace', desc: 'Mark selected row for deletion' },
    { key: 'Esc', desc: 'Close active popups, modals, or Record Inspector' },
    { key: `${isMac ? '⌥' : 'Alt'} + Click`, desc: 'Copy a cell value' },
    { key: 'Double-click', desc: 'Edit a cell (or copy, if read-only)' },
    { key: `${mod} + F`, desc: 'Find in the editor (Enter for the next match)' },
    { key: `${mod} + /`, desc: 'Comment or uncomment the selected lines' },
    { key: 'Tab / Shift + Tab', desc: 'Indent or outdent (press Esc first to Tab out)' },
    { key: `${isMac ? '⌥' : 'Alt'} + 1–9`, desc: 'Jump to a pinned section (Alt + 0: Settings)' },
    { key: '?', desc: 'Open Keyboard Shortcuts cheat sheet' },
  ];

  return (
    <Modal onClose={onClose}>
      <h2
        style={{
          fontSize: '16px',
          margin: '0 0 16px 0',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
        }}
      >
        <Icon name="keyboard" /> Keyboard shortcuts
      </h2>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: '10px 16px',
          fontSize: '12.5px',
          marginBottom: '20px',
        }}
      >
        {shortcuts.map((s, i) => (
          <div
            key={i}
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '6px 8px',
              background: 'var(--surface-solid)',
              borderRadius: '6px',
              border: '1px solid var(--border-soft)',
            }}
          >
            <span style={{ color: 'var(--text-dim)' }}>{s.desc}</span>
            <kbd
              style={{
                background: 'var(--bg)',
                border: '1px solid var(--border)',
                padding: '2px 6px',
                borderRadius: '4px',
                fontFamily: 'var(--font-mono)',
                fontSize: '11px',
                fontWeight: 600,
              }}
            >
              {s.key}
            </kbd>
          </div>
        ))}
      </div>
      <div className="modal-actions">
        <button
          className="btn btn-primary"
          onClick={onClose}
          style={{ width: '100%', justifyContent: 'center' }}
        >
          Got it
        </button>
      </div>
    </Modal>
  );
}
