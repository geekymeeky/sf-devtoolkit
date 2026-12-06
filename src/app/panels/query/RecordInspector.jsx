// Side panel showing every field of the selected row.
import React, { useState, useEffect } from 'react';
import { useApp } from '../../AppContext.jsx';
import { pushRecentRecord } from '../../../lib/recents.js';
import * as exportUtils from '../../../lib/exportUtils.js';
import { Icon } from '../../icons.jsx';
import { localCache } from './shared.js';

// ---------------- Record Inspector Component ----------------
export function RecordInspector({ tab, org, updateTabState, handleAddTab }) {
  const { toast, navigate } = useApp();
  const [searchQuery, setSearchQuery] = useState('');
  const [width, setWidth] = useState(320);

  // Remember inspected records (Id and object only) for the command palette.
  const sel = tab.state.selectedRowId;
  const selRow =
    typeof sel === 'number' ? tab.state.records[sel] : tab.state.records.find(r => r.Id === sel);
  const selId = selRow?.Id;
  const selType = selRow?.attributes?.type;
  useEffect(() => {
    if (org?.id && selId && selType) pushRecentRecord(org.id, { id: selId, object: selType });
  }, [org?.id, selId, selType]);

  const startResizing = React.useCallback(
    mouseDownEvent => {
      mouseDownEvent.preventDefault();
      const startWidth = width;
      const startX = mouseDownEvent.clientX;

      const onMouseMove = mouseMoveEvent => {
        const newWidth = startWidth - (mouseMoveEvent.clientX - startX);
        setWidth(Math.max(250, Math.min(newWidth, window.innerWidth * 0.8)));
      };

      const onMouseUp = () => {
        document.removeEventListener('mousemove', onMouseMove);
        document.removeEventListener('mouseup', onMouseUp);
        document.body.style.cursor = 'default';
      };

      document.body.style.cursor = 'col-resize';
      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);
    },
    [width]
  );

  try {
    const rowIdOrIndex = tab.state.selectedRowId;
    const isIndex = typeof rowIdOrIndex === 'number';
    const row = isIndex
      ? tab.state.records[rowIdOrIndex]
      : tab.state.records.find(r => r.Id === rowIdOrIndex);

    if (!row) return null;

    const flatRow = exportUtils.flattenRecords([row], true)[0];
    const columns = Object.keys(flatRow);
    const objectName = row.attributes?.type;
    const describe = objectName ? localCache.sobjects[objectName] : null;
    const typeBadge = col => {
      const f = describe?.fields?.find(x => x.name === col);
      if (!f) return null;
      const kind = f.calculated ? 'Formula' : f.custom ? 'Custom' : null;
      return (
        <span className="ri-badge" title={`${f.type}${f.length ? `(${f.length})` : ''}`}>
          {kind ? `${kind} · ` : ''}
          {f.type}
        </span>
      );
    };
    const copyAs = async kind => {
      const { attributes, ...clean } = row;
      const text = kind === 'json' ? JSON.stringify(clean, null, 2) : exportUtils.toCsv([row]);
      await navigator.clipboard.writeText(text);
      toast(`Copied record as ${kind.toUpperCase()}`, 'success');
    };

    const handleDrill = (id, e) => {
      e.preventDefault();
      const prefix = id.substring(0, 3);
      const objDef = (localCache.global || []).find(o => o.keyPrefix === prefix);
      const objName = objDef ? objDef.name : 'UnknownObject';
      const query = `SELECT FIELDS(ALL) FROM ${objName} WHERE Id = '${id}' LIMIT 200`;
      if (handleAddTab) handleAddTab(query, `Explore ${objName}`);
    };

    const filteredColumns = columns.filter(c => {
      if (!searchQuery) return true;
      const sq = searchQuery.toLowerCase();
      if (c.toLowerCase().includes(sq)) return true;
      const val = flatRow[c];
      if (val !== null && val !== undefined && String(val).toLowerCase().includes(sq)) return true;
      return false;
    });

    return (
      <div
        className="record-inspector-wrapper"
        style={{ display: 'flex', width: `${width}px`, flexShrink: 0, position: 'relative' }}
      >
        <div
          style={{
            width: '8px',
            cursor: 'col-resize',
            position: 'absolute',
            left: '-4px',
            top: 0,
            bottom: 0,
            zIndex: 10,
          }}
          onMouseDown={startResizing}
          onMouseOver={e => (e.target.style.background = 'var(--accent-dim)')}
          onMouseOut={e => (e.target.style.background = 'transparent')}
        />
        <div
          className="record-inspector"
          style={{
            flex: 1,
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-lg)',
            background: 'var(--surface)',
            display: 'flex',
            flexDirection: 'column',
            height: '100%',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              padding: '12px 16px',
              borderBottom: '1px solid var(--border-soft)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              background: 'var(--surface-solid)',
            }}
          >
            <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 600 }}>Record Inspector</h3>
            <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
              <button
                className="btn btn-ghost btn-sm"
                onClick={() => copyAs('json')}
                title="Copy as JSON"
              >
                JSON
              </button>
              <button
                className="btn btn-ghost btn-sm"
                onClick={() => copyAs('csv')}
                title="Copy as CSV"
              >
                CSV
              </button>
              {row.Id && (
                <>
                  <button
                    className="btn btn-ghost btn-sm"
                    style={{ padding: '4px 8px', fontSize: '12px', color: 'var(--text-color)' }}
                    onClick={() => {
                      if (org && org.instanceUrl) {
                        window.open(`${org.instanceUrl}/${row.Id}`, '_blank');
                      }
                    }}
                    title="Open record in Salesforce"
                  >
                    <Icon name="external" size={12} /> Open
                  </button>
                  <button
                    className="btn btn-ghost btn-sm"
                    style={{ padding: '4px 8px', fontSize: '12px', color: 'var(--accent)' }}
                    onClick={e => handleDrill(row.Id, e)}
                    title="Query all fields"
                  >
                    <Icon name="arrowRight" size={12} /> Query all
                  </button>
                  <button
                    className="btn btn-ghost btn-sm"
                    style={{ padding: '4px 8px', fontSize: '12px' }}
                    onClick={() => navigate('security', `record:${row.Id}`)}
                    title="Check why a user can or can't see or edit this record"
                  >
                    <Icon name="key" size={12} /> Access
                  </button>
                </>
              )}
              <button
                className="btn btn-ghost btn-sm"
                style={{ padding: '4px 8px' }}
                onClick={() => updateTabState({ selectedRowId: null })}
              >
                ×
              </button>
            </div>
          </div>
          <div
            style={{
              padding: '8px 16px',
              borderBottom: '1px solid var(--border-soft)',
              background: 'var(--surface)',
            }}
          >
            <input
              type="text"
              placeholder="Search fields or values..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              style={{
                width: '100%',
                padding: '6px 8px',
                fontSize: '12px',
                borderRadius: '4px',
                border: '1px solid var(--border)',
                background: 'var(--bg)',
              }}
            />
          </div>
          <div style={{ flex: 1, overflowY: 'auto', padding: '16px' }}>
            {filteredColumns.length === 0 && (
              <div
                style={{
                  color: 'var(--text-dim)',
                  fontSize: '12px',
                  textAlign: 'center',
                  marginTop: '20px',
                }}
              >
                No matches found.
              </div>
            )}
            {filteredColumns.map(c => {
              let val = flatRow[c];
              const isEdited =
                row.Id &&
                tab.state.pendingEdits[row.Id] &&
                tab.state.pendingEdits[row.Id].hasOwnProperty(c);
              if (isEdited) val = tab.state.pendingEdits[row.Id][c];

              const isNull = val === null || val === undefined || val === '';

              let displayVal;
              if (val && typeof val === 'object' && val.records) {
                displayVal = (
                  <span style={{ color: 'var(--accent)' }}>
                    {val.records.length} records (subquery)
                  </span>
                );
              } else if (
                !isEdited &&
                !isNull &&
                typeof val === 'string' &&
                /^[a-zA-Z0-9]{15,18}$/.test(val)
              ) {
                displayVal = (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <span>{val}</span>
                    <button
                      className="btn btn-ghost"
                      style={{
                        padding: '0 4px',
                        height: '20px',
                        minHeight: '0',
                        fontSize: '13px',
                        display: 'flex',
                        alignItems: 'center',
                        color: 'var(--accent)',
                      }}
                      onClick={e => handleDrill(val, e)}
                      title="Open record in new query tab"
                    >
                      →
                    </button>
                  </div>
                );
              } else {
                displayVal = isNull ? <span className="cell-null">—</span> : String(val);
              }

              return (
                <div
                  key={c}
                  style={{
                    marginBottom: '16px',
                    borderBottom: '1px solid var(--border-soft)',
                    paddingBottom: '8px',
                  }}
                >
                  <div
                    style={{
                      fontSize: '11px',
                      fontWeight: 600,
                      color: 'var(--text-dim)',
                      marginBottom: '6px',
                      wordBreak: 'break-all',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                    }}
                  >
                    {c}
                    {typeBadge(c)}
                  </div>
                  <div
                    style={{
                      fontSize: '13.5px',
                      wordBreak: 'break-word',
                      whiteSpace: 'pre-wrap',
                      background: isEdited ? 'rgba(255, 193, 7, 0.2)' : 'transparent',
                      padding: isEdited ? '4px' : '0',
                      borderRadius: '4px',
                    }}
                  >
                    {displayVal}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  } catch (err) {
    return (
      <div
        className="record-inspector-wrapper"
        style={{
          display: 'flex',
          width: `${width}px`,
          flexShrink: 0,
          position: 'relative',
          borderLeft: '1px solid var(--danger)',
        }}
      >
        <div
          style={{
            padding: '16px',
            background: 'var(--danger-bg)',
            color: 'var(--danger)',
            flex: 1,
            fontSize: '13px',
          }}
        >
          <h4>Inspector Error</h4>
          <pre style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>{err.message}</pre>
          <button className="btn btn-sm" onClick={() => updateTabState({ selectedRowId: null })}>
            Close
          </button>
        </div>
      </div>
    );
  }
}
