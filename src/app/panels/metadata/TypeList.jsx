// Pane 1 of the Metadata explorer: metadata types grouped by category.
import React from 'react';
import { Icon } from '../../icons.jsx';

export function TypeList({ m }) {
  const { selectedType, typeSearch, setTypeSearch, handleSelectType, groupedTypes } = m;
  return (
    <div
      style={{
        width: '260px',
        display: 'flex',
        flexDirection: 'column',
        background: 'var(--surface)',
        borderRadius: 'var(--radius-lg)',
        border: '1px solid var(--border)',
        overflow: 'hidden',
        flexShrink: 0,
      }}
    >
      <div style={{ padding: '12px', borderBottom: '1px solid var(--border-soft)' }}>
        <input
          placeholder="Filter types..."
          value={typeSearch}
          onChange={e => setTypeSearch(e.target.value)}
          style={{ width: '100%' }}
        />
      </div>
      <div style={{ flex: 1, overflowY: 'auto', padding: '12px' }}>
        {Object.keys(groupedTypes).map(group => (
          <div key={group} style={{ marginBottom: '16px' }}>
            <div
              style={{
                fontSize: '11px',
                fontWeight: 700,
                color: 'var(--text-faint)',
                textTransform: 'uppercase',
                letterSpacing: '0.5px',
                marginBottom: '6px',
                paddingLeft: '8px',
              }}
            >
              {group}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
              {groupedTypes[group].map(t => (
                <button
                  key={t.type}
                  className={`object-list-item ${selectedType?.type === t.type ? 'active' : ''}`}
                  style={{ padding: '6px 8px', borderRadius: '4px' }}
                  onClick={() => handleSelectType(t)}
                >
                  <span style={{ fontSize: '13px', fontWeight: 500 }}>{t.label}</span>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
