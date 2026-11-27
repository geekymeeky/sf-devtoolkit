// Pane 2: components of the selected type, with manifest checkboxes.
import React from 'react';
import { Icon } from '../../icons.jsx';
import * as sfClient from '../../../lib/sfClient.js';
import * as exportUtils from '../../../lib/exportUtils.js';

export function ItemList({ m }) {
  const {
    org,
    selectedType,
    items,
    itemSearch,
    setItemSearch,
    loadingItems,
    errorItems,
    manifest,
    selectedItem,
    handleSelectType,
    handleSelectItem,
    toggleManifestItem,
    toggleAllVisible,
    filteredItems,
  } = m;
  return (
    <div
      style={{
        width: '320px',
        display: 'flex',
        flexDirection: 'column',
        background: 'var(--surface)',
        borderRadius: 'var(--radius-lg)',
        border: '1px solid var(--border)',
        overflow: 'hidden',
        flexShrink: 0,
      }}
    >
      {selectedType ? (
        <>
          <div style={{ padding: '12px', borderBottom: '1px solid var(--border-soft)' }}>
            <div style={{ fontSize: '14px', fontWeight: 600, marginBottom: '8px' }}>
              {selectedType.label}
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <input
                placeholder="Search items..."
                value={itemSearch}
                onChange={e => setItemSearch(e.target.value)}
                style={{ flex: 1 }}
              />
              <button
                className="btn btn-sm btn-ghost"
                onClick={() => handleSelectType(selectedType)}
                title="Refresh"
              >
                ↻
              </button>
            </div>
          </div>

          <div
            style={{
              padding: '8px 12px',
              borderBottom: '1px solid var(--border-soft)',
              background: 'var(--surface-solid)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <label
              style={{
                fontSize: '11.5px',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                onChange={toggleAllVisible}
                checked={
                  filteredItems.length > 0 &&
                  (manifest.get(selectedType.type)?.has('*') ||
                    filteredItems.every(i => manifest.get(selectedType.type)?.has(i.name)))
                }
              />
              Select all visible
            </label>
            <span style={{ fontSize: '11px', color: 'var(--text-dim)' }}>
              {filteredItems.length} items
            </span>
          </div>

          <div style={{ flex: 1, overflowY: 'auto' }}>
            {loadingItems ? (
              <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-dim)' }}>
                Fetching from org...
              </div>
            ) : errorItems ? (
              <div style={{ padding: '24px', color: 'var(--danger)' }}>{errorItems}</div>
            ) : filteredItems.length === 0 ? (
              <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-dim)' }}>
                No items found.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                {filteredItems.map(item => {
                  const isSelected =
                    manifest.get(selectedType.type)?.has('*') ||
                    manifest.get(selectedType.type)?.has(item.name);
                  return (
                    <div
                      key={item.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '12px',
                        padding: '8px 12px',
                        borderBottom: '1px solid var(--border-soft)',
                        background: selectedItem?.id === item.id ? 'var(--bg)' : 'transparent',
                        cursor: 'pointer',
                      }}
                      onClick={() => handleSelectItem(item)}
                    >
                      <input
                        type="checkbox"
                        checked={!!isSelected}
                        onChange={e => {
                          e.stopPropagation();
                          toggleManifestItem(selectedType.type, item.name);
                        }}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div
                          style={{
                            fontSize: '13px',
                            fontWeight: 500,
                            color: 'var(--text)',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {item.namespace ? `${item.namespace}__` : ''}
                          {item.name}
                        </div>
                        {item.label && (
                          <div style={{ fontSize: '11px', color: 'var(--text-dim)' }}>
                            {item.label}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      ) : (
        <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-dim)' }}>
          Select a metadata type on the left to browse items.
        </div>
      )}
    </div>
  );
}
