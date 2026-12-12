// Virtualized results grid with inline editing.
import React, { useState, useRef, useMemo } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useApp } from '../../AppContext.jsx';
import * as exportUtils from '../../../lib/exportUtils.js';
import { isEditableField, toInputValue } from '../../../lib/fieldValues.js';
import { Icon } from '../../icons.jsx';
import { gridPrefs, SF_DATETIME, formatDateTime, localCache, recordLookup } from './shared.js';
import { useSortedRows } from './useSortedRows.js';
import { pushRecentRecord } from '../../../lib/recents.js';

// ---------------- Results Table Component ----------------
export function ResultsTable({
  tab,
  updateTabState,
  handleAddTab,
  isMac,
  org,
  gridFilter = '',
  gridToggles = {},
}) {
  const { toast } = useApp();
  const [editingCell, setEditingCell] = useState(null); // { rowId, col }
  const [copiedCell, setCopiedCell] = useState(null); // "rowKey|col" briefly after copying

  const records = tab.state.records;
  const { sortCol, sortDir } = tab.state;

  // Flatten, sort and filter only when their inputs change (not on every render).
  // Results that mix objects (a SOSL search) get an Object column first, so you can tell
  // an Account from a Contact.
  const flatAll = useMemo(() => {
    const flat = exportUtils.flattenRecords(records, true);
    const types = new Set(records.map(r => r?.attributes?.type).filter(Boolean));
    if (types.size < 2) return flat;
    return flat.map((row, i) => ({ Object: records[i]?.attributes?.type, ...row }));
  }, [records]);
  const allColumns = useMemo(() => {
    const cols = [];
    const seen = new Set();
    for (const row of flatAll) {
      for (const k of Object.keys(row)) {
        if (!seen.has(k)) {
          seen.add(k);
          cols.push(k);
        }
      }
    }
    return cols;
  }, [flatAll]);
  // Sort + text filter (in a Web Worker for big results), then the "edited only" toggle.
  const { indexes: order, pending: sorting } = useSortedRows(flatAll, {
    sortCol,
    sortDir,
    filter: gridFilter,
  });
  const sortedFlat = useMemo(() => {
    let rows = Array.from(order, i => flatAll[i]).filter(Boolean);
    if (gridToggles.edited) rows = rows.filter(r => r.Id && tab.state.pendingEdits?.[r.Id]);
    return rows;
  }, [order, flatAll, gridToggles.edited, tab.state.pendingEdits]);

  // Column quick filters: only custom fields, and/or only columns with any value.
  const visibleColumns = useMemo(() => {
    let cols = allColumns;
    if (gridToggles.custom) cols = cols.filter(c => c === 'Id' || /__c$|__r\./.test(c));
    if (gridToggles.populated)
      cols = cols.filter(
        c => c === 'Id' || flatAll.some(r => r[c] !== null && r[c] !== undefined && r[c] !== '')
      );
    return cols;
  }, [allColumns, flatAll, gridToggles.custom, gridToggles.populated]);

  // Virtualize big result sets: only the rows in view (plus a buffer) are in the DOM.
  // Nested subquery tables are small and stay plain.
  const scrollRef = useRef(null);
  const virtualize = !!tab.id && sortedFlat.length > 150;
  const rowVirtualizer = useVirtualizer({
    count: virtualize ? sortedFlat.length : 0,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 29,
    overscan: 15,
  });
  const virtualItems = virtualize ? rowVirtualizer.getVirtualItems() : [];
  const rowsToRender = virtualize
    ? virtualItems.map(v => [sortedFlat[v.index], v.index])
    : sortedFlat.map((row, i) => [row, i]);
  const padTop = virtualize && virtualItems.length ? virtualItems[0].start : 0;
  const padBottom =
    virtualize && virtualItems.length
      ? rowVirtualizer.getTotalSize() - virtualItems[virtualItems.length - 1].end
      : 0;

  if (records.length === 0 && tab.state.lastSoql) {
    return (
      <div className="results-table-wrap advanced">
        <div className="empty-state" style={{ border: 'none' }}>
          <p>Query ran but returned no rows.</p>
        </div>
      </div>
    );
  }
  if (records.length === 0) return <div className="results-table-wrap advanced" />;

  const columns = visibleColumns;
  // SOSL results can mix objects, so there's no one object to save edits to.
  const canEdit = allColumns.includes('Id') && !/^\s*FIND\b/i.test(tab.state.lastSoql || '');

  const handleSort = c => {
    const newDir = tab.state.sortCol === c ? -tab.state.sortDir : 1;
    updateTabState({ sortCol: c, sortDir: newDir });
  };

  const finishEdit = (rowId, col, newVal) => {
    setEditingCell(null);
    if (newVal === '—' || newVal === '') newVal = null;

    const row = tab.state.records.find(r => r.Id === rowId);
    let origVal = row ? row[col] : null;
    let strOrig = origVal === null || origVal === undefined ? null : String(origVal);

    const newEdits = { ...tab.state.pendingEdits };

    if (String(newVal) !== strOrig) {
      if (!newEdits[rowId]) newEdits[rowId] = {};
      newEdits[rowId][col] = newVal;
    } else {
      if (newEdits[rowId]) {
        delete newEdits[rowId][col];
        if (Object.keys(newEdits[rowId]).length === 0) {
          delete newEdits[rowId];
        }
      }
    }
    updateTabState({ pendingEdits: newEdits });
  };

  const handleDrill = (id, e) => {
    e.preventDefault();
    const found = recordLookup(id, localCache.global);
    if (!found) return toast(`Couldn't tell which object ${id} belongs to.`, 'warning');
    if (org?.id) pushRecentRecord(org.id, { id, object: found.object });
    if (handleAddTab) handleAddTab(found.soql, found.object, { run: true });
  };

  const objMatch = tab.state.lastSoql?.match(/\bFROM\s+([A-Za-z_][A-Za-z0-9_]*)/i);
  const objectName = objMatch ? objMatch[1] : null;
  const objDescribe = objectName ? localCache.sobjects[objectName] : null;

  const handleRowKeyDown = (rowId, e, index) => {
    // ↑/↓ move the selection like a spreadsheet, scrolling virtualized rows into view.
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = Math.max(
        0,
        Math.min(sortedFlat.length - 1, index + (e.key === 'ArrowDown' ? 1 : -1))
      );
      updateTabState({ selectedRowId: sortedFlat[next].Id || next });
      if (virtualize) rowVirtualizer.scrollToIndex(next, { align: 'auto' });
      requestAnimationFrame(() =>
        scrollRef.current
          ?.querySelector(`tr[data-index="${next}"]`)
          ?.focus({ preventScroll: !virtualize })
      );
      return;
    }
    if (!rowId) return;
    const isDeleteCmd = isMac ? e.metaKey && e.key === 'Backspace' : e.key === 'Delete';
    if (canEdit && isDeleteCmd) {
      e.preventDefault();
      const newDeletes = new Set(tab.state.pendingDeletes);
      const newEdits = { ...tab.state.pendingEdits };
      if (newDeletes.has(rowId)) {
        newDeletes.delete(rowId);
      } else {
        newDeletes.add(rowId);
        delete newEdits[rowId];
      }
      updateTabState({ pendingDeletes: newDeletes, pendingEdits: newEdits });
    }
    if (e.key === ' ' || e.key === 'Spacebar') {
      e.preventDefault();
      updateTabState({ inspectedRowId: tab.state.inspectedRowId === rowId ? null : rowId });
    }
  };

  return (
    <div className="results-table-wrap advanced" ref={scrollRef} aria-busy={sorting || undefined}>
      <table className="results-table advanced">
        <thead>
          <tr>
            <th className="row-num">#</th>
            {columns.map(c => (
              <th key={c} onClick={() => handleSort(c)}>
                {c}
                {tab.state.sortCol === c ? (tab.state.sortDir === 1 ? ' ↑' : ' ↓') : ''}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {padTop > 0 && (
            <tr aria-hidden="true" style={{ height: padTop }}>
              <td colSpan={columns.length + 1} style={{ padding: 0, border: 'none' }} />
            </tr>
          )}
          {rowsToRender.map(([row, i]) => {
            const isDeleted = tab.state.pendingDeletes.has(row.Id);
            const rowIdentifier = row.Id || i;
            const hasError = tab.state.rowErrors && tab.state.rowErrors[row.Id];
            return (
              <tr
                key={rowIdentifier}
                data-index={i}
                ref={virtualize ? rowVirtualizer.measureElement : undefined}
                tabIndex={0}
                style={{
                  outline: 'none',
                  opacity: isDeleted ? 0.4 : 1,
                  textDecoration: isDeleted ? 'line-through' : 'none',
                  background:
                    tab.state.selectedRowId === rowIdentifier
                      ? 'var(--surface-solid)'
                      : hasError
                        ? 'rgba(239, 68, 68, 0.1)'
                        : undefined,
                  borderLeft: hasError ? '3px solid var(--danger)' : 'none',
                  cursor: 'pointer',
                }}
                title={hasError ? tab.state.rowErrors[row.Id] : undefined}
                onClick={() => updateTabState({ selectedRowId: rowIdentifier })}
                onKeyDown={e => handleRowKeyDown(row.Id, e, i)}
              >
                <td className="row-num">{i + 1}</td>
                {columns.map(c => {
                  let v = row[c];
                  const isEdited =
                    row.Id &&
                    tab.state.pendingEdits[row.Id] &&
                    tab.state.pendingEdits[row.Id].hasOwnProperty(c);
                  if (isEdited) v = tab.state.pendingEdits[row.Id][c];

                  const isNull = v === null || v === undefined || v === '';
                  const isRelation = c.includes('.');
                  const colDef = objDescribe?.fields?.find(f => f.name === c);
                  const editable =
                    canEdit &&
                    c !== 'Id' &&
                    !isRelation &&
                    !isDeleted &&
                    (!objDescribe || isEditableField(colDef));

                  if (v && typeof v === 'object' && v.records) {
                    return (
                      <td
                        key={c}
                        style={{ background: isEdited ? 'rgba(255, 193, 7, 0.2)' : undefined }}
                      >
                        <details>
                          <summary
                            style={{ cursor: 'pointer', color: 'var(--accent)', fontWeight: 600 }}
                          >
                            {v.records.length} {c}
                          </summary>
                          <div
                            style={{
                              marginTop: '8px',
                              borderLeft: '2px solid var(--accent)',
                              paddingLeft: '8px',
                            }}
                          >
                            <ResultsTable
                              tab={{
                                state: {
                                  records: v.records,
                                  pendingEdits: {},
                                  pendingDeletes: new Set(),
                                  lastSoql: '',
                                },
                              }}
                              isMac={isMac}
                              org={org}
                              updateTabState={() => {}}
                              handleAddTab={handleAddTab}
                            />
                          </div>
                        </details>
                      </td>
                    );
                  }

                  const isIdDrillable =
                    !isEdited && !isNull && typeof v === 'string' && /^[a-zA-Z0-9]{15,18}$/.test(v);
                  const isEditingThis =
                    editingCell && editingCell.rowId === row.Id && editingCell.col === c;

                  let cellContent;
                  if (isEditingThis) {
                    const fieldDef = objDescribe?.fields?.find(f => f.name === c);
                    if (fieldDef?.type === 'boolean') {
                      cellContent = (
                        <input
                          autoFocus
                          type="checkbox"
                          defaultChecked={v === true || v === 'true'}
                          onBlur={e => finishEdit(row.Id, c, e.target.checked)}
                        />
                      );
                    } else if (fieldDef?.type === 'picklist') {
                      cellContent = (
                        <select
                          autoFocus
                          defaultValue={v}
                          onBlur={e => finishEdit(row.Id, c, e.target.value)}
                        >
                          <option value="">--None--</option>
                          {fieldDef.picklistValues.map(p => (
                            <option key={p.value} value={p.value}>
                              {p.label}
                            </option>
                          ))}
                        </select>
                      );
                    } else if (fieldDef?.type === 'date' || fieldDef?.type === 'datetime') {
                      cellContent = (
                        <input
                          autoFocus
                          type={fieldDef.type === 'date' ? 'date' : 'datetime-local'}
                          defaultValue={toInputValue(fieldDef, v)}
                          onBlur={e => finishEdit(row.Id, c, e.target.value)}
                        />
                      );
                    } else {
                      cellContent = (
                        <input
                          autoFocus
                          type="text"
                          defaultValue={v || ''}
                          onBlur={e => finishEdit(row.Id, c, e.target.value)}
                          onKeyDown={e => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              e.target.blur();
                            }
                          }}
                        />
                      );
                    }
                  } else if (isIdDrillable) {
                    cellContent = (
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '4px',
                        }}
                      >
                        <span style={{ flex: 1 }}>{v}</span>
                        <div style={{ display: 'flex', gap: '4px' }}>
                          <button
                            className="btn btn-ghost"
                            style={{
                              padding: '0 4px',
                              height: '20px',
                              minHeight: '0',
                              fontSize: '12px',
                              display: 'flex',
                              alignItems: 'center',
                              color: 'var(--text-color)',
                            }}
                            onClick={e => {
                              e.stopPropagation();
                              if (org && org.instanceUrl) {
                                window.open(`${org.instanceUrl}/${v}`, '_blank');
                              }
                            }}
                            title="Open record in Salesforce"
                            aria-label="Open record in Salesforce"
                          >
                            <Icon name="external" size={12} />
                          </button>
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
                            onClick={e => handleDrill(v, e)}
                            title="Query all fields of this record"
                            aria-label="Query all fields of this record"
                          >
                            <Icon name="arrowRight" size={12} />
                          </button>
                        </div>
                      </div>
                    );
                  } else {
                    if (v === true || v === 'true') {
                      cellContent = <span style={{ color: 'var(--success)' }}>true</span>;
                    } else if (v === false || v === 'false') {
                      cellContent = <span style={{ color: 'var(--text-faint)' }}>false</span>;
                    } else if (isNull) {
                      cellContent = <span className="cell-null">null</span>;
                    } else if (
                      gridPrefs.dateDisplay !== 'raw' &&
                      typeof v === 'string' &&
                      SF_DATETIME.test(v)
                    ) {
                      cellContent = <span className="cell-date">{formatDateTime(v)}</span>;
                    } else {
                      cellContent = String(v);
                    }
                  }

                  return (
                    <td
                      key={c}
                      title={isNull ? 'null' : String(v)}
                      style={{
                        background: isEdited ? 'rgba(255, 193, 7, 0.2)' : undefined,
                        outline: 'none',
                      }}
                      className={[
                        typeof v === 'number' ? 'cell-num' : '',
                        copiedCell === `${rowIdentifier}|${c}` ? 'cell-copied' : '',
                      ].join(' ')}
                      onClick={e => {
                        // Alt+click copies the raw value without entering edit mode.
                        if (!e.altKey) return;
                        e.preventDefault();
                        e.stopPropagation();
                        navigator.clipboard.writeText(isNull ? '' : String(v));
                        setCopiedCell(`${rowIdentifier}|${c}`);
                        setTimeout(() => setCopiedCell(null), 700);
                      }}
                      onDoubleClick={() => {
                        if (editable) {
                          setEditingCell({ rowId: row.Id, col: c });
                        } else {
                          navigator.clipboard.writeText(isNull ? '' : String(v));
                          setCopiedCell(`${rowIdentifier}|${c}`);
                          setTimeout(() => setCopiedCell(null), 700);
                        }
                      }}
                    >
                      {cellContent}
                    </td>
                  );
                })}
              </tr>
            );
          })}
          {padBottom > 0 && (
            <tr aria-hidden="true" style={{ height: padBottom }}>
              <td colSpan={columns.length + 1} style={{ padding: 0, border: 'none' }} />
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
