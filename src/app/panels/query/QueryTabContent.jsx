// One query tab: toolbar, editor, results, and the run/commit logic.
import React, { useState, useEffect, useRef, useCallback, Suspense, lazy } from 'react';
import { useApp } from '../../AppContext.jsx';
import * as storage from '../../../lib/storage.js';
import * as sfClient from '../../../lib/sfClient.js';
import * as ac from '../../../lib/soqlAutocomplete.js';
import * as exportUtils from '../../../lib/exportUtils.js';
import { splitStatements } from '../../../lib/soqlStatements.js';
import { coerceFieldValue } from '../../../lib/fieldValues.js';
import { inferSchemaFromJson, generateApexFromSchema } from '../../../lib/apexGenerator.js';
import { Icon } from '../../icons.jsx';
import { RecordInspector } from './RecordInspector.jsx';
import { ResultsTable } from './ResultsTable.jsx';
import { getCaretCoords, CustomSoqlEditor } from './editor.jsx';
import { replaceText, replaceAll } from '../../editor/dom.js';
import { useAiEnabled } from '../../ai/aiSettings.js';

const SoqlAiDialog = lazy(() =>
  import('../../ai/aiFeatures.jsx').then(m => ({ default: m.SoqlAiDialog }))
);
import { blankComments, parseErrorPosition, offsetAt, wordAt } from '../../editor/editorCore.js';
import { SaveModal, PendingDiffModal, ShortcutsModal } from './modals.jsx';
import { CACHE_TTL_MS, formatSoql, exportFilenameBase, localCache } from './shared.js';

// ---------------- Query Tab Content Component ----------------
export function QueryTabContent({
  tab,
  org,
  updateTab,
  updateTabState,
  handleAddTab,
  loadSidebarData,
}) {
  const { toast, confirmWrite } = useApp();
  const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;
  const cmdKey = isMac ? '⌘' : 'Ctrl';

  const [running, setRunning] = useState(false);
  const textareaRef = useRef(null);
  const [savingModal, setSavingModal] = useState(false);
  const [diffModalOpen, setDiffModalOpen] = useState(false);
  const [shortcutsModalOpen, setShortcutsModalOpen] = useState(false);
  const [gridFilter, setGridFilter] = useState('');
  // Quick grid filters (ported from the advanced-filters branch).
  const [gridToggles, setGridToggles] = useState({
    populated: false,
    custom: false,
    edited: false,
  });
  const flipToggle = k => setGridToggles(t => ({ ...t, [k]: !t[k] }));
  const [suggestions, setSuggestions] = useState([]);
  const [suggestVisible, setSuggestVisible] = useState(false);
  const [suggestIndex, setSuggestIndex] = useState(-1);
  const [suggestPos, setSuggestPos] = useState({ top: 0, left: 0 });
  const [activeMenu, setActiveMenu] = useState(null); // 'export', 'settings', 'more'
  const [editorHeight, setEditorHeight] = useState(160);
  const aiEnabled = useAiEnabled();
  const [aiOpen, setAiOpen] = useState(false);

  const hasPendingChanges =
    Object.keys(tab.state.pendingEdits).length > 0 || tab.state.pendingDeletes.size > 0;
  const pendingEditsCount = Object.keys(tab.state.pendingEdits).length;
  const pendingDeletesCount = tab.state.pendingDeletes.size;

  // Describe helpers
  const ensureSObjectDescribe = async name => {
    if (!name || localCache.sobjects[name]) return localCache.sobjects[name] || null;
    try {
      const cached = await storage.getSObjectDescribeCache(org.id, name);
      if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
        localCache.sobjects[name] = cached.data;
        return cached.data;
      }
      const data = await sfClient.describeSObject(org, name);
      await storage.setSObjectDescribeCache(org.id, name, data);
      localCache.sobjects[name] = data;
      return data;
    } catch {
      return null;
    }
  };

  const describeLookup = name => {
    if (name === '__global__') return localCache.global || [];
    return localCache.sobjects[name] || null;
  };

  // Refs for async callbacks
  const suggestionsRef = useRef(suggestions);
  suggestionsRef.current = suggestions;
  const suggestIndexRef = useRef(suggestIndex);
  suggestIndexRef.current = suggestIndex;

  // Autocomplete logic
  const updateSuggestions = useCallback(
    (currentText, force = false) => {
      if (!textareaRef.current) return;
      const cursor = textareaRef.current.selectionStart;
      const textToUse = typeof currentText === 'string' ? currentText : textareaRef.current.value;

      const missingObjects = new Set();
      const trackingDescribeLookup = name => {
        const res = describeLookup(name);
        if (!res && name && name !== '__global__') missingObjects.add(name);
        return res;
      };

      const prevActiveItem =
        suggestIndexRef.current >= 0 ? suggestionsRef.current[suggestIndexRef.current] : null;
      const result = ac.getSuggestions(textToUse, cursor, trackingDescribeLookup);
      setSuggestions(result.items);

      let nextIndex = -1;
      if (prevActiveItem) {
        nextIndex = result.items.findIndex(
          item => item.label === prevActiveItem.label && item.insert === prevActiveItem.insert
        );
      }
      setSuggestIndex(nextIndex);

      const showSuggest = result.items.length > 0 && (force || result.prefix.length > 0);
      setSuggestVisible(showSuggest);

      if (showSuggest) {
        const coords = getCaretCoords(textareaRef.current, cursor);
        setSuggestPos({
          top: coords.top + 20,
          left: Math.min(coords.left, textareaRef.current.clientWidth - 240),
        });
      }

      const objectName = ac.resolveCurrentObject(textToUse);
      if (objectName && !describeLookup(objectName)) {
        missingObjects.add(objectName);
      }

      if (missingObjects.size > 0) {
        let promises = [];
        for (const obj of missingObjects) promises.push(ensureSObjectDescribe(obj));
        Promise.all(promises).then(() => {
          if (
            document.activeElement === textareaRef.current &&
            textareaRef.current.selectionStart === cursor
          ) {
            updateSuggestions(textareaRef.current.value, force);
          }
        });
      }
    },
    [org?.id]
  );

  const applySuggestion = item => {
    if (!textareaRef.current) return;
    const textarea = textareaRef.current;
    const cursor = textarea.selectionStart;
    const currentSoql = textarea.value;
    const before = currentSoql.slice(0, cursor);
    const after = currentSoql.slice(cursor);
    const wordMatch = before.match(/[A-Za-z0-9_.]+$/);
    const start = wordMatch ? cursor - wordMatch[0].length : cursor;

    // Goes through the browser's undo stack, so Cmd/Ctrl+Z undoes an accepted suggestion.
    replaceText(textarea, start, cursor, item.insert);
    setSuggestVisible(false);
  };

  /**
   * The statement to run and where it starts in the editor (for error markers).
   * A selection wins; otherwise the statement under the caret. Semicolons inside
   * strings and comments don't split statements.
   */
  const getStatementInfo = () => {
    const src = tab.soql || '';
    const ta = textareaRef.current;
    const at = (raw, start) => {
      const lead = raw.length - raw.trimStart().length;
      return { text: raw.trim(), start: start + lead };
    };
    if (ta && ta.selectionStart !== ta.selectionEnd) {
      return at(src.slice(ta.selectionStart, ta.selectionEnd), ta.selectionStart);
    }
    const cursor = ta ? ta.selectionStart : src.length;
    const parts = splitStatements(src);
    const raw = p => src.slice(p.start, p.end);
    let hit = parts.find(p => cursor >= p.start && cursor <= p.end && p.text);
    if (!hit) hit = parts.filter(p => p.end <= cursor && p.text).pop() || parts.find(p => p.text);
    return hit ? at(raw(hit), hit.start) : { text: '', start: 0 };
  };
  /** Statement text with comments blanked out (Salesforce rejects comments). */
  const getStatementToRun = () => blankComments(getStatementInfo().text).trim();

  /** Map "ERROR at Row:R:Column:C" onto the editor text. */
  const errorRangeFor = (message, info) => {
    const pos = parseErrorPosition(message);
    if (!pos || !info.text) return null;
    const sent = blankComments(info.text);
    const lead = sent.length - sent.trimStart().length;
    const rel = offsetAt(sent.trimStart(), pos.row, pos.column) + lead;
    const [s, e] = wordAt(info.text, rel);
    return { start: info.start + s, end: info.start + e, message };
  };

  // One in-flight run per tab; Cancel aborts the request (and the bulk job, if any).
  const runCtrlRef = useRef(null);
  const handleCancel = () => runCtrlRef.current?.abort();

  const handleExplain = async () => {
    const soql = getStatementToRun();
    if (!soql) return;
    setRunning(true);
    updateTabState({ error: null, explainData: null });
    try {
      const explainData = await sfClient.explainQuery(org, soql);
      updateTabState({ explainData });
    } catch (e) {
      updateTabState({ error: e.message || 'Explain Plan failed.' });
    } finally {
      setRunning(false);
    }
  };

  const handleBeautify = () => {
    // Undoable: replaces the text through the browser's edit stack.
    if (textareaRef.current) replaceAll(textareaRef.current, formatSoql(tab.soql));
    else updateTab({ soql: formatSoql(tab.soql) });
    const wrap = document.getElementById(`editor-wrap-${tab.id}`);
    if (wrap) {
      wrap.classList.add('flash');
      setTimeout(() => wrap.classList.remove('flash'), 600);
    }
  };

  const handleRun = async () => {
    const info = getStatementInfo();
    const soql = blankComments(info.text).trim();
    if (!soql) return;

    const ctrl = new AbortController();
    runCtrlRef.current = ctrl;
    const { signal } = ctrl;
    const isAbort = e => e?.name === 'AbortError' || signal.aborted;
    setRunning(true);
    updateTabState({ error: null, errorRange: null, explainData: null, bulkStatus: null });
    const start = performance.now();

    if (tab.state.bulkMode) {
      updateTabState({ bulkStatus: 'Starting Bulk Job...' });
      let job = null;
      try {
        job = await sfClient.createBulkQueryJob(org, soql);
        let status = job;
        while (status.state === 'UploadComplete' || status.state === 'InProgress') {
          await new Promise((r, reject) => {
            const t = setTimeout(r, 2000);
            signal.addEventListener('abort', () => {
              clearTimeout(t);
              reject(new DOMException('Cancelled', 'AbortError'));
            });
          });
          status = await sfClient.getBulkQueryJobStatus(org, job.id, { signal });
          updateTabState({
            bulkStatus: `Bulk Job ${status.state}... (${status.numberRecordsProcessed || 0} processed)`,
          });
        }
        if (status.state === 'JobComplete') {
          updateTabState({ bulkStatus: 'JobComplete. Downloading results...' });
          const csv = await sfClient.getBulkQueryJobResults(org, job.id, {
            signal,
            onPage: p => updateTabState({ bulkStatus: `Downloading results… (page ${p})` }),
          });
          exportUtils.downloadBlob(
            csv,
            exportFilenameBase(soql, org) + '.csv',
            'text/csv;charset=utf-8'
          );
          updateTabState({
            bulkStatus: 'Downloaded as CSV.',
            durationMs: Math.round(performance.now() - start),
          });
        } else {
          throw new Error(`Bulk Job Failed: ${status.errorMessage || status.state}`);
        }
      } catch (e) {
        if (isAbort(e)) {
          if (job?.id) await sfClient.abortBulkQueryJob(org, job.id).catch(() => {});
          updateTabState({ bulkStatus: 'Bulk job cancelled.' });
        } else {
          updateTabState({ error: e.message || 'Bulk Query failed.', bulkStatus: null });
        }
      } finally {
        setRunning(false);
        runCtrlRef.current = null;
      }
      return;
    }

    try {
      const page = await sfClient.query(org, soql, {
        tooling: tab.state.tooling,
        includeDeleted: tab.state.includeDeleted,
        signal,
      });
      const durationMs = Math.round(performance.now() - start);

      let name = tab.name;
      const m = soql.match(/\bFROM\s+([A-Za-z_][A-Za-z0-9_]*)/i);
      if (m && tab.name.startsWith('Query ')) name = m[1];

      updateTab({ name });
      updateTabState({
        records: page.records || [],
        nextRecordsUrl: page.nextRecordsUrl || null,
        totalSize: page.totalSize ?? (page.records ? page.records.length : 0),
        lastSoql: soql,
        sortCol: null,
        sortDir: 1,
        durationMs,
        error: null,
        pendingEdits: {},
        pendingDeletes: new Set(),
        rowErrors: {},
      });

      await storage.pushHistory({
        id: crypto.randomUUID(),
        orgId: org.id,
        soql: info.text,
        rowCount: page.totalSize ?? (page.records ? page.records.length : 0),
        ranAt: Date.now(),
        durationMs,
        success: true,
      });
      loadSidebarData();

      const mMatch = soql.match(/\bFROM\s+([A-Za-z_][A-Za-z0-9_]*)/i);
      if (mMatch) ensureSObjectDescribe(mMatch[1]);
    } catch (e) {
      if (isAbort(e)) {
        updateTabState({ error: 'Query cancelled.' });
        return;
      }
      updateTabState({
        error: e.message || 'Query failed.',
        errorRange: errorRangeFor(e.message, info),
        records: [],
        nextRecordsUrl: null,
      });
      await storage.pushHistory({
        id: crypto.randomUUID(),
        orgId: org.id,
        soql: info.text,
        rowCount: 0,
        ranAt: Date.now(),
        durationMs: Math.round(performance.now() - start),
        success: false,
        error: e.message,
      });
      loadSidebarData();
    } finally {
      setRunning(false);
      runCtrlRef.current = null;
    }
  };

  const handleCommit = async () => {
    const objMatch = tab.state.lastSoql.match(/\bFROM\s+([A-Za-z_][A-Za-z0-9_]*)/i);
    const objectName = objMatch ? objMatch[1] : null;
    if (!objectName) return;

    const editIds = Object.keys(tab.state.pendingEdits);
    const deleteIds = Array.from(tab.state.pendingDeletes);
    const ok = await confirmWrite({
      org,
      title: `Save changes to ${org.label}?`,
      summary: [
        editIds.length && `Update ${editIds.length} ${objectName} record(s)`,
        deleteIds.length && `Delete ${deleteIds.length} ${objectName} record(s)`,
      ]
        .filter(Boolean)
        .join(' and '),
    });
    if (!ok) return;

    setRunning(true);
    const describe = await ensureSObjectDescribe(objectName);
    const fieldDef = name =>
      describe?.fields?.find(f => f.name === name) || { name, type: 'string' };
    const byId = new Map(tab.state.records.map(r => [r.Id, r]));
    const newRowErrors = { ...(tab.state.rowErrors || {}) };
    const newPendingEdits = { ...tab.state.pendingEdits };
    const newPendingDeletes = new Set(tab.state.pendingDeletes);
    let newRecords = [...tab.state.records];
    let newTotalSize = tab.state.totalSize;
    let successCount = 0;
    let errorCount = 0;

    // Convert typed values to each field's API type before sending.
    const changes = [];
    for (const id of editIds) {
      try {
        const fields = {};
        const before = {};
        for (const [col, val] of Object.entries(tab.state.pendingEdits[id])) {
          fields[col] = coerceFieldValue(fieldDef(col), val);
          before[col] = byId.get(id)?.[col] ?? null;
        }
        changes.push({ id, fields, before });
      } catch (e) {
        newRowErrors[id] = e.message;
        errorCount++;
      }
    }

    try {
      if (changes.length) {
        const results = await sfClient.updateRecords(org, objectName, changes);
        for (const r of results) {
          if (r.success) {
            const c = changes.find(x => x.id === r.id);
            newRecords = newRecords.map(rec => (rec.Id === r.id ? { ...rec, ...c.fields } : rec));
            delete newPendingEdits[r.id];
            delete newRowErrors[r.id];
            successCount++;
          } else {
            newRowErrors[r.id] = r.error;
            errorCount++;
          }
        }
      }
      if (deleteIds.length) {
        const results = await sfClient.deleteRecords(org, deleteIds, {
          audit: {
            objectName,
            deleted: deleteIds.map(id => ({ id, before: byId.get(id) || null })),
          },
        });
        for (const r of results) {
          if (r.success) {
            newRecords = newRecords.filter(rec => rec.Id !== r.id);
            newTotalSize--;
            newPendingDeletes.delete(r.id);
            delete newRowErrors[r.id];
            successCount++;
          } else {
            newRowErrors[r.id] = r.error;
            errorCount++;
          }
        }
      }
    } catch (e) {
      toast(e.message, 'error');
    }

    updateTabState({
      records: newRecords,
      pendingEdits: newPendingEdits,
      pendingDeletes: newPendingDeletes,
      rowErrors: newRowErrors,
      totalSize: newTotalSize,
    });
    if (errorCount === 0 && successCount > 0) {
      toast(`Saved ${successCount} change(s). Undo from the Change log.`, 'success');
    } else if (errorCount > 0) {
      toast(
        `${successCount} saved, ${errorCount} failed. Hover the red rows for the reason.`,
        successCount ? 'warning' : 'error'
      );
    }
    setRunning(false);
  };

  const handleKeyDown = e => {
    if (e.ctrlKey && e.key === ' ') {
      e.preventDefault();
      updateSuggestions(tab.soql, true);
      return;
    }

    if (suggestVisible && suggestions.length) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSuggestIndex(prev => (prev === -1 ? 0 : (prev + 1) % suggestions.length));
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSuggestIndex(prev =>
          prev === -1
            ? suggestions.length - 1
            : (prev - 1 + suggestions.length) % suggestions.length
        );
        return;
      }
      if (e.key === 'Tab' || e.key === 'Enter') {
        if (suggestIndex >= 0) {
          e.preventDefault();
          applySuggestion(suggestions[suggestIndex]);
          return;
        } else if (e.key === 'Tab' && suggestions.length > 0) {
          e.preventDefault();
          applySuggestion(suggestions[0]);
          return;
        }
      }
      if (e.key === 'Escape') {
        setSuggestVisible(false);
        return;
      }
    }

    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      handleRun();
    }
    if ((e.metaKey || e.ctrlKey) && e.key === 't') {
      e.preventDefault();
      handleAddTab();
    }
    if ((e.metaKey || e.ctrlKey) && e.key === 's') {
      e.preventDefault();
      if (hasPendingChanges && !running) handleCommit();
    }
  };

  // Close suggestions and menus on outside click
  useEffect(() => {
    const handler = e => {
      if (!e.target.closest('.soql-editor-wrap')) setSuggestVisible(false);
      if (!e.target.closest('.menu-container')) setActiveMenu(null);
    };
    document.addEventListener('click', handler);
    return () => document.removeEventListener('click', handler);
  }, []);

  const latestRefs = useRef({ hasPendingChanges, running, handleCommit, handleBeautify });
  useEffect(() => {
    latestRefs.current = { hasPendingChanges, running, handleCommit, handleBeautify };
  });

  // Global keyboard shortcuts
  useEffect(() => {
    const handler = e => {
      const refs = latestRefs.current;
      if ((e.metaKey || e.ctrlKey) && e.key === 's') {
        e.preventDefault();
        if (refs.hasPendingChanges && !refs.running) refs.handleCommit();
      }
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        refs.handleBeautify();
      }
      if (
        e.key === '?' &&
        !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)
      ) {
        e.preventDefault();
        setShortcutsModalOpen(prev => !prev);
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, []);

  const startResizingEditor = React.useCallback(
    mouseDownEvent => {
      mouseDownEvent.preventDefault();
      const startHeight = editorHeight;
      const startY = mouseDownEvent.clientY;

      const onMouseMove = mouseMoveEvent => {
        const newHeight = startHeight + (mouseMoveEvent.clientY - startY);
        setEditorHeight(Math.max(60, Math.min(newHeight, window.innerHeight * 0.7)));
      };

      const onMouseUp = () => {
        document.removeEventListener('mousemove', onMouseMove);
        document.removeEventListener('mouseup', onMouseUp);
        document.body.style.cursor = 'default';
      };

      document.body.style.cursor = 'row-resize';
      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);
    },
    [editorHeight]
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'row', width: '100%', height: '100%' }}>
      <div
        style={{
          flex: 1,
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <div className="query-toolbar">
          <button
            className={`btn ${running ? '' : 'btn-primary'}`}
            onClick={running ? handleCancel : handleRun}
            title={running ? 'Cancel the running query' : undefined}
            style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            {running ? (
              <>
                <Icon name="x" size={12} /> Cancel
              </>
            ) : (
              <>
                <Icon name="play" size={12} /> Run
                <span
                  style={{
                    // A dark tint keeps white text above 4.5:1 on every theme's accent.
                    background: 'rgba(0,0,0,0.22)',
                    padding: '1px 5px',
                    borderRadius: '4px',
                    fontSize: '10.5px',
                  }}
                >
                  {cmdKey}↵
                </span>
              </>
            )}
          </button>

          <button
            className="btn btn-ghost"
            onClick={() => {
              updateTab({ soql: '' });
              textareaRef.current?.focus();
            }}
          >
            Clear
          </button>
          <button
            className="btn btn-ghost"
            onClick={() => setShortcutsModalOpen(true)}
            title="Keyboard shortcuts (?)"
            aria-label="Keyboard shortcuts"
          >
            <Icon name="keyboard" />
          </button>

          <div className="spacer"></div>

          {(tab.state.includeDeleted || tab.state.bulkMode) && (
            <div style={{ display: 'flex', gap: '4px', marginRight: '8px' }}>
              {tab.state.includeDeleted && (
                <span className="pill pill-warn" title="Querying deleted records">
                  Deleted
                </span>
              )}
              {tab.state.bulkMode && (
                <span className="pill pill-warn" title="Using Bulk API v2">
                  Bulk v2
                </span>
              )}
            </div>
          )}

          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '12px',
              color: 'var(--text-dim)',
              cursor: 'pointer',
              marginRight: '8px',
            }}
          >
            <input
              type="checkbox"
              checked={tab.state.tooling || false}
              onChange={e => updateTabState({ tooling: e.target.checked })}
            />{' '}
            Use Tooling API
          </label>

          <button className="btn btn-ghost" onClick={() => setSavingModal(true)}>
            <Icon name="star" size={14} /> Save
          </button>

          <div className="menu-container" style={{ position: 'relative' }}>
            <button
              className={`btn btn-ghost ${activeMenu === 'settings' ? 'active' : ''}`}
              onClick={e => {
                setActiveMenu(activeMenu === 'settings' ? null : 'settings');
                e.stopPropagation();
              }}
              title="Query options"
            >
              <Icon name="sliders" size={14} /> Options <Icon name="chevronDown" size={12} />
            </button>
            {activeMenu === 'settings' && (
              <div className="dropdown-menu" style={{ width: '200px' }}>
                <label
                  className="dropdown-item"
                  style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}
                >
                  <input
                    type="checkbox"
                    checked={tab.state.includeDeleted || false}
                    onChange={e => updateTabState({ includeDeleted: e.target.checked })}
                  />{' '}
                  Include Deleted
                </label>
                <label
                  className="dropdown-item"
                  style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}
                >
                  <input
                    type="checkbox"
                    checked={tab.state.bulkMode || false}
                    onChange={e => updateTabState({ bulkMode: e.target.checked })}
                  />{' '}
                  Bulk API v2
                </label>
              </div>
            )}
          </div>

          <div className="menu-container" style={{ position: 'relative' }}>
            <button
              className={`btn btn-ghost ${activeMenu === 'more' ? 'active' : ''}`}
              onClick={e => {
                setActiveMenu(activeMenu === 'more' ? null : 'more');
                e.stopPropagation();
              }}
            >
              ⋮
            </button>
            {activeMenu === 'more' && (
              <div className="dropdown-menu dropdown-menu-right">
                <button
                  className="dropdown-item"
                  disabled={running}
                  onClick={() => {
                    handleExplain();
                    setActiveMenu(null);
                  }}
                >
                  <Icon name="search" size={14} /> Explain query plan
                </button>
                {aiEnabled && (
                  <button
                    className="dropdown-item"
                    onClick={() => {
                      setAiOpen(true);
                      setActiveMenu(null);
                    }}
                  >
                    <Icon name="zap" size={14} /> Write SOQL with AI…
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        <div
          id={`editor-wrap-${tab.id}`}
          className="soql-editor-wrap"
          style={{
            flex: `0 0 ${editorHeight}px`,
            position: 'relative',
          }}
        >
          <button
            className="btn btn-ghost btn-sm"
            onClick={handleBeautify}
            style={{
              position: 'absolute',
              top: '6px',
              right: '12px',
              zIndex: 10,
              color: 'var(--text-faint)',
            }}
            title={`Format SOQL (${cmdKey}+Shift+F)`}
          >
            <Icon name="wand" size={13} /> Format
          </button>
          <CustomSoqlEditor
            textareaRef={textareaRef}
            value={tab.soql}
            errorRange={tab.state.errorRange}
            onChange={e => {
              updateTab({ soql: e.target.value });
              if (tab.state.errorRange) updateTabState({ errorRange: null });
              updateSuggestions(e.target.value);
            }}
            onKeyDown={handleKeyDown}
            onClick={() => updateSuggestions()}
            onKeyUp={e => {
              if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) updateSuggestions();
            }}
          />
          {suggestVisible && (
            <div
              className="suggest-popup"
              style={{ top: suggestPos.top, left: suggestPos.left }}
              onMouseDown={e => e.preventDefault()}
            >
              {suggestions.map((item, i) => (
                <div
                  key={i}
                  className={`suggest-item ${i === suggestIndex ? 'active' : ''}`}
                  onClick={e => {
                    e.preventDefault();
                    e.stopPropagation();
                    applySuggestion(item);
                  }}
                  ref={el => {
                    if (i === suggestIndex && el) el.scrollIntoView({ block: 'nearest' });
                  }}
                >
                  <span className="s-label">{item.label}</span>
                  {item.info && item.info !== item.label && (
                    <span className="s-info">{item.info}</span>
                  )}
                  <span className="s-detail">{item.detail || ''}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {!tab.soql?.trim() && (
          <div
            style={{
              padding: '6px 16px',
              display: 'flex',
              gap: '8px',
              alignItems: 'center',
              background: 'var(--surface-solid)',
              borderBottom: '1px solid var(--border-soft)',
              fontSize: '12px',
            }}
          >
            <span style={{ color: 'var(--text-dim)', fontWeight: 600 }}>Quick Starters:</span>
            <button
              className="pill"
              style={{ cursor: 'pointer' }}
              onClick={() =>
                updateTab({ soql: 'SELECT Id, Name, Type, Industry FROM Account LIMIT 20' })
              }
            >
              Account
            </button>
            <button
              className="pill"
              style={{ cursor: 'pointer' }}
              onClick={() =>
                updateTab({
                  soql: 'SELECT Id, Name, StageName, Amount, CloseDate FROM Opportunity ORDER BY Amount DESC LIMIT 20',
                })
              }
            >
              Opportunity
            </button>
            <button
              className="pill"
              style={{ cursor: 'pointer' }}
              onClick={() =>
                updateTab({ soql: 'SELECT Id, Name, Email, Phone FROM Contact LIMIT 20' })
              }
            >
              Contact
            </button>
            <button
              className="pill"
              style={{ cursor: 'pointer' }}
              onClick={() =>
                updateTab({
                  soql: 'SELECT Id, Username, Email, IsActive FROM User WHERE IsActive = true',
                })
              }
            >
              Active Users
            </button>
          </div>
        )}

        <div
          className="editor-resizer"
          onMouseDown={startResizingEditor}
          style={{
            height: '4px',
            cursor: 'row-resize',
            background: 'var(--border-soft)',
            zIndex: 20,
          }}
          title="Drag to resize editor"
        />

        {tab.state.error && (
          <div
            style={{
              marginTop: '10px',
              padding: '10px 12px',
              border: '1px solid var(--danger-bg)',
              background: 'var(--danger-bg)',
              color: 'var(--danger)',
              borderRadius: 'var(--radius-md)',
              fontSize: '12.5px',
            }}
          >
            {tab.state.error}
          </div>
        )}

        {tab.state.bulkStatus && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              padding: '24px',
              color: 'var(--text-dim)',
            }}
          >
            <div>{tab.state.bulkStatus}</div>
            {tab.state.bulkMode && tab.state.bulkStatus.includes('InProgress') && (
              <div style={{ color: 'var(--warn)', fontSize: '12px', marginTop: '12px' }}>
                Keep this tab open while the bulk export runs.
              </div>
            )}
          </div>
        )}

        {tab.state.explainData && tab.state.explainData.plans && (
          <div
            style={{
              marginTop: '10px',
              padding: '10px 12px',
              background: 'var(--surface-solid)',
              borderRadius: 'var(--radius-md)',
              fontSize: '12.5px',
            }}
          >
            <h4 style={{ margin: '0 0 8px 0' }}>
              Query Plan Analysis ({tab.state.explainData.plans.length} plan
              {tab.state.explainData.plans.length !== 1 ? 's' : ''} evaluated)
            </h4>
            <p style={{ margin: '0 0 12px 0', color: 'var(--text-dim)', fontSize: '11.5px' }}>
              Salesforce evaluates multiple execution plans (like index vs full scan) and chooses
              the one with the lowest relative cost.
            </p>
            {tab.state.explainData.plans.map((p, i) => (
              <div
                key={i}
                style={{
                  marginBottom: '8px',
                  padding: '8px',
                  borderLeft: `3px solid ${p.relativeCost > 1 ? 'var(--danger)' : 'var(--success)'}`,
                  background: 'var(--bg)',
                }}
              >
                <div>
                  <strong>Relative Cost:</strong> {p.relativeCost}{' '}
                  <em>
                    {p.relativeCost > 1
                      ? '(> 1 means full table scan likely)'
                      : '(< 1 means index will be used)'}
                  </em>
                </div>
                {p.leadingOperationType && (
                  <div>
                    <strong>Operation:</strong> {p.leadingOperationType}
                  </div>
                )}
                {p.sobjectType && (
                  <div>
                    <strong>Type:</strong> {p.sobjectType}
                  </div>
                )}
                {p.notes && p.notes.length > 0 && (
                  <div>
                    <strong>Notes:</strong> {p.notes.map(n => n.description).join('; ')}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {!tab.state.error && !tab.state.bulkMode && (
          <div
            style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              padding: '16px',
            }}
          >
            <div
              className="results-meta"
              style={{
                marginBottom: '8px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '8px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
                <div>
                  {tab.state.records.length > 0 && (
                    <>
                      Records:{' '}
                      <strong>
                        {tab.state.records.length.toLocaleString()}
                        {tab.state.totalSize > tab.state.records.length ? '+' : ''}
                      </strong>
                      <span style={{ margin: '0 8px', color: 'var(--border)' }}>|</span>
                    </>
                  )}
                  {tab.state.durationMs != null && (
                    <>
                      Duration: <strong>{tab.state.durationMs}ms</strong>
                    </>
                  )}
                  {tab.state.records.length === 0 && tab.state.durationMs != null && (
                    <span style={{ marginLeft: '12px' }}>No records returned</span>
                  )}
                </div>

                {hasPendingChanges && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      background: 'var(--accent-bg)',
                      border: '1px solid var(--accent)',
                      borderRadius: 'var(--radius-sm)',
                      padding: '4px 10px',
                    }}
                  >
                    <span style={{ color: 'var(--accent)', fontSize: '12px', fontWeight: '600' }}>
                      Pending Edits: {pendingEditsCount + pendingDeletesCount}
                    </span>
                    <button
                      className="btn btn-ghost btn-sm"
                      style={{
                        padding: '2px 6px',
                        fontSize: '11px',
                        border: '1px solid var(--accent-dim)',
                      }}
                      onClick={() => setDiffModalOpen(true)}
                    >
                      Inspect Diff
                    </button>
                    <button
                      className="btn btn-primary btn-sm"
                      style={{ background: 'var(--accent)', color: 'white', padding: '4px 8px' }}
                      disabled={running}
                      onClick={handleCommit}
                    >
                      {running ? (
                        'Saving...'
                      ) : (
                        <>
                          Commit Changes{' '}
                          <span style={{ opacity: 0.8, fontWeight: 'normal', marginLeft: '4px' }}>
                            ({cmdKey}+S)
                          </span>
                        </>
                      )}
                    </button>
                    <button
                      className="btn btn-ghost btn-sm"
                      disabled={running}
                      onClick={() =>
                        updateTabState({ pendingEdits: {}, pendingDeletes: new Set() })
                      }
                    >
                      Discard
                    </button>
                  </div>
                )}
              </div>

              {tab.state.records.length > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <input
                    type="text"
                    placeholder="Filter results..."
                    value={gridFilter}
                    onChange={e => setGridFilter(e.target.value)}
                    style={{
                      padding: '4px 8px',
                      fontSize: '12px',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border)',
                      background: 'var(--bg)',
                      width: '180px',
                    }}
                  />
                  <div className="grid-toggles" role="group" aria-label="Quick filters">
                    {[
                      ['populated', 'Populated', 'Hide columns that are empty in every row'],
                      ['custom', 'Custom', 'Only show custom (__c) fields'],
                      ['edited', 'Edited', 'Only show rows with unsaved edits'],
                    ].map(([k, label, title]) => (
                      <button
                        key={k}
                        className={`grid-toggle ${gridToggles[k] ? 'on' : ''}`}
                        aria-pressed={gridToggles[k]}
                        title={title}
                        onClick={() => flipToggle(k)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <div className="menu-container" style={{ position: 'relative' }}>
                    <button
                      className={`btn btn-ghost btn-sm ${activeMenu === 'export' ? 'active' : ''}`}
                      onClick={e => {
                        setActiveMenu(activeMenu === 'export' ? null : 'export');
                        e.stopPropagation();
                      }}
                    >
                      <Icon name="download" size={14} /> Export{' '}
                      <Icon name="chevronDown" size={12} />
                    </button>
                    {activeMenu === 'export' && (
                      <div className="dropdown-menu dropdown-menu-right" style={{ zIndex: 60 }}>
                        <button
                          className="dropdown-item"
                          onClick={() => {
                            exportUtils.downloadCsv(
                              tab.state.records,
                              exportFilenameBase(tab.state.lastSoql, org)
                            );
                            setActiveMenu(null);
                          }}
                        >
                          Export as CSV
                        </button>
                        <button
                          className="dropdown-item"
                          onClick={() => {
                            exportUtils.downloadJson(
                              tab.state.records,
                              exportFilenameBase(tab.state.lastSoql, org)
                            );
                            setActiveMenu(null);
                          }}
                        >
                          Export as JSON
                        </button>
                        <div
                          className="dropdown-divider"
                          style={{ borderTop: '1px solid var(--border-color)', margin: '4px 0' }}
                        ></div>
                        <button
                          className="dropdown-item"
                          onClick={() => {
                            if (!tab.state.records || tab.state.records.length === 0) {
                              toast('No records to generate schema from', 'error');
                            } else {
                              const map = inferSchemaFromJson(
                                tab.state.records,
                                'QueryResultWrapper'
                              );
                              const apexCode = generateApexFromSchema(map, 'QueryResultWrapper');
                              navigator.clipboard.writeText(apexCode);
                              toast('Copied Apex Wrapper to clipboard', 'success');
                            }
                            setActiveMenu(null);
                          }}
                        >
                          Generate Apex Wrapper
                        </button>
                        <button
                          className="dropdown-item"
                          onClick={() => {
                            const q = tab.state.lastSoql || tab.soql;
                            navigator.clipboard.writeText(`[${q.trim()}]`);
                            toast('Copied as Apex [SELECT]', 'success');
                            setActiveMenu(null);
                          }}
                        >
                          Copy as Apex [SELECT]
                        </button>
                        <button
                          className="dropdown-item"
                          onClick={() => {
                            const q = tab.state.lastSoql || tab.soql;
                            const lines = q.split('\n').map(l => `'${l.replace(/'/g, "\\'")}'`);
                            let apexStr = `String query = ${lines.join(' +\n               ')};`;
                            navigator.clipboard.writeText(apexStr);
                            toast('Copied as Apex String', 'success');
                            setActiveMenu(null);
                          }}
                        >
                          Copy as Apex String
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            <ResultsTable
              tab={tab}
              updateTabState={updateTabState}
              handleAddTab={handleAddTab}
              isMac={isMac}
              org={org}
              gridFilter={gridFilter}
              gridToggles={gridToggles}
            />

            {tab.state.nextRecordsUrl && (
              <div style={{ display: 'flex', gap: '8px', marginTop: '10px' }}>
                <button
                  className="btn btn-sm"
                  disabled={running}
                  onClick={async () => {
                    setRunning(true);
                    try {
                      const page = await sfClient.queryMore(org, tab.state.nextRecordsUrl);
                      updateTabState({
                        records: [...tab.state.records, ...(page.records || [])],
                        nextRecordsUrl: page.nextRecordsUrl || null,
                      });
                    } catch (e) {
                      toast(e.message || 'Failed to load more.', 'error');
                    }
                    setRunning(false);
                  }}
                >
                  Load next 2,000 <Icon name="arrowRight" size={12} />
                </button>
                <button
                  className="btn btn-sm btn-ghost"
                  disabled={running}
                  onClick={async () => {
                    setRunning(true);
                    let guard = 0;
                    let currentUrl = tab.state.nextRecordsUrl;
                    let acc = [...tab.state.records];
                    while (currentUrl && guard < 25) {
                      const page = await sfClient.queryMore(org, currentUrl);
                      acc = acc.concat(page.records || []);
                      currentUrl = page.nextRecordsUrl || null;
                      guard++;
                    }
                    updateTabState({ records: acc, nextRecordsUrl: currentUrl });
                    if (currentUrl)
                      toast(
                        'Reached safety limit of 50,000 rows. Click again to load more.',
                        'warning'
                      );
                    setRunning(false);
                  }}
                >
                  Load all remaining
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {tab.state.inspectedRowId !== null && tab.state.inspectedRowId !== undefined && (
        <RecordInspector
          tab={tab}
          org={org}
          updateTabState={updateTabState}
          handleAddTab={handleAddTab}
        />
      )}

      {diffModalOpen && (
        <PendingDiffModal
          tab={tab}
          onCommit={handleCommit}
          onClose={() => setDiffModalOpen(false)}
          running={running}
        />
      )}

      {shortcutsModalOpen && (
        <ShortcutsModal isMac={isMac} onClose={() => setShortcutsModalOpen(false)} />
      )}

      {aiOpen && (
        <Suspense fallback={null}>
          <SoqlAiDialog
            org={org}
            defaultObject={ac.resolveCurrentObject(tab.soql || '') || 'Account'}
            onInsert={soql => {
              if (textareaRef.current) replaceAll(textareaRef.current, soql);
              else updateTab({ soql });
            }}
            onClose={() => setAiOpen(false)}
          />
        </Suspense>
      )}
      {savingModal && (
        <SaveModal
          soql={tab.soql}
          org={org}
          onClose={() => setSavingModal(false)}
          onSuccess={() => {
            setSavingModal(false);
            loadSidebarData();
          }}
        />
      )}
    </div>
  );
}
