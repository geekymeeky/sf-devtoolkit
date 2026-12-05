// One query tab: toolbar, editor, results, and the run/commit logic.
import React, { useState, useEffect, useRef, Suspense, lazy } from 'react';
import { useApp } from '../../AppContext.jsx';
import * as ac from '../../../lib/soqlAutocomplete.js';
import { statementAt, errorRangeFor } from './statements.js';
import { bindNames, applyBinds } from '../../../lib/soqlBinds.js';
import { Icon } from '../../icons.jsx';
import { RecordInspector } from './RecordInspector.jsx';
import { ResultsTable } from './ResultsTable.jsx';
import { CustomSoqlEditor } from './editor.jsx';
import { replaceAll } from '../../editor/dom.js';
import { useAiEnabled } from '../../ai/aiSettings.js';

import { blankComments } from '../../editor/editorCore.js';
import { SaveModal, PendingDiffModal, ShortcutsModal } from './modals.jsx';
import { formatSoql } from './shared.js';
import { QueryPlan } from './QueryPlan.jsx';
import { BindBar } from './BindBar.jsx';
import { QuickStarters } from './QuickStarters.jsx';
import { LoadMore } from './LoadMore.jsx';
import { PendingBar } from './PendingBar.jsx';
import { useQueryRun } from './useQueryRun.js';
import { useSoqlAutocomplete } from './useSoqlAutocomplete.js';
import { QueryToolbar } from './QueryToolbar.jsx';
import { ExportMenu } from './ExportMenu.jsx';

const QueryBuilder = lazy(() => import('./QueryBuilder.jsx'));
const CompareView = lazy(() => import('./CompareView.jsx'));
const SoqlAiDialog = lazy(() =>
  import('../../ai/aiFeatures.jsx').then(m => ({ default: m.SoqlAiDialog }))
);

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
  const [activeMenu, setActiveMenu] = useState(null); // 'export', 'settings', 'more'
  const [editorHeight, setEditorHeight] = useState(160);
  const aiEnabled = useAiEnabled();
  const [aiOpen, setAiOpen] = useState(false);
  const [builderOpen, setBuilderOpen] = useState(false);
  const [comparing, setComparing] = useState(null); // pinned result being compared
  const binds = bindNames(tab.soql || '');
  const bindValues = tab.state.binds || {};

  const hasPendingChanges =
    Object.keys(tab.state.pendingEdits).length > 0 || tab.state.pendingDeletes.size > 0;
  const pendingEditsCount = Object.keys(tab.state.pendingEdits).length;
  const pendingDeletesCount = tab.state.pendingDeletes.size;

  const {
    suggestions,
    suggestVisible,
    setSuggestVisible,
    suggestIndex,
    setSuggestIndex,
    suggestPos,
    updateSuggestions,
    applySuggestion,
    ensureSObjectDescribe,
  } = useSoqlAutocomplete({ org, textareaRef });

  const getStatementInfo = () => {
    const ta = textareaRef.current;
    return statementAt(tab.soql || '', ta && { start: ta.selectionStart, end: ta.selectionEnd });
  };
  /**
   * Substitute :bind values. Returns null (and points at the empty field) when a value is
   * missing.
   */
  const withBinds = soql => {
    const { soql: out, missing } = applyBinds(soql, bindValues);
    if (!missing.length) return out;
    toast(`Enter a value for :${missing.join(', :')}`, 'warning');
    document.querySelector(`[data-bind="${CSS.escape(missing[0])}"]`)?.focus();
    return null;
  };
  /** Statement text with comments blanked out (Salesforce rejects comments) and binds filled in. */
  const getStatementToRun = () => withBinds(blankComments(getStatementInfo().text).trim());

  const { handleRun, handleCancel, handleExplain, handleCommit } = useQueryRun({
    tab,
    org,
    updateTab,
    updateTabState,
    loadSidebarData,
    toast,
    confirmWrite,
    setRunning,
    getStatementInfo,
    getStatementToRun,
    withBinds,
    errorRangeFor,
    ensureSObjectDescribe,
  });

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
        <QueryToolbar
          tab={tab}
          running={running}
          handleCancel={handleCancel}
          handleRun={handleRun}
          handleExplain={handleExplain}
          cmdKey={cmdKey}
          updateTab={updateTab}
          updateTabState={updateTabState}
          textareaRef={textareaRef}
          setShortcutsModalOpen={setShortcutsModalOpen}
          builderOpen={builderOpen}
          setBuilderOpen={setBuilderOpen}
          setSavingModal={setSavingModal}
          activeMenu={activeMenu}
          setActiveMenu={setActiveMenu}
          aiEnabled={aiEnabled}
          setAiOpen={setAiOpen}
        />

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

        <BindBar names={binds} values={bindValues} onChange={v => updateTabState({ binds: v })} />

        {builderOpen && (
          <Suspense fallback={<div className="qb">Loading builder…</div>}>
            <QueryBuilder
              org={org}
              soql={tab.soql || ''}
              onChange={text => {
                if (textareaRef.current) replaceAll(textareaRef.current, text);
                else updateTab({ soql: text });
              }}
            />
          </Suspense>
        )}

        {!tab.soql?.trim() && !builderOpen && (
          <QuickStarters onPick={soql => updateTab({ soql })} />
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

        {tab.state.explainData?.plans && (
          <QueryPlan
            plans={tab.state.explainData.plans}
            onClose={() => updateTabState({ explainData: null })}
          />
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

                <PendingBar
                  count={hasPendingChanges ? pendingEditsCount + pendingDeletesCount : 0}
                  running={running}
                  cmdKey={cmdKey}
                  onInspect={() => setDiffModalOpen(true)}
                  onCommit={handleCommit}
                  onDiscard={() => updateTabState({ pendingEdits: {}, pendingDeletes: new Set() })}
                />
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
                  <ExportMenu
                    tab={tab}
                    org={org}
                    open={activeMenu === 'export'}
                    setOpen={o => setActiveMenu(o ? 'export' : null)}
                    toast={toast}
                    onCompare={setComparing}
                  />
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

            <LoadMore
              tab={tab}
              org={org}
              running={running}
              setRunning={setRunning}
              updateTabState={updateTabState}
              toast={toast}
            />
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
      {comparing && (
        <Suspense fallback={null}>
          <CompareView
            pinned={comparing}
            current={tab.state.records}
            currentOrgLabel={org?.label}
            onClose={() => setComparing(null)}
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
