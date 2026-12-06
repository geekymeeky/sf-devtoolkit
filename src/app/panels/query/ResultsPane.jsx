// Results area of a query tab: counts, quick filters, export, the grid and "load more".
// Before the first run it teaches instead of showing an empty band.
import React, { useState } from 'react';
import { ResultsTable } from './ResultsTable.jsx';
import { LoadMore } from './LoadMore.jsx';
import { PendingBar } from './PendingBar.jsx';
import { ExportMenu } from './ExportMenu.jsx';
import { EmptyState } from '../../EmptyState.jsx';
import { HelpTip } from '../../HelpTip.jsx';

const TOGGLES = [
  ['populated', 'Populated', 'Hide columns that are empty in every row'],
  ['custom', 'Custom', 'Only show custom (__c) fields'],
  ['edited', 'Edited', 'Only show rows with unsaved edits'],
];

export function ResultsPane({
  tab,
  org,
  running,
  setRunning,
  cmdKey,
  isMac,
  toast,
  updateTabState,
  handleAddTab,
  handleCommit,
  setDiffModalOpen,
  activeMenu,
  setActiveMenu,
  setComparing,
}) {
  const [gridFilter, setGridFilter] = useState('');
  const [gridToggles, setGridToggles] = useState({
    populated: false,
    custom: false,
    edited: false,
  });
  const flipToggle = k => setGridToggles(t => ({ ...t, [k]: !t[k] }));
  const pendingEditsCount = Object.keys(tab.state.pendingEdits).length;
  const pendingDeletesCount = tab.state.pendingDeletes.size;
  const hasPendingChanges = pendingEditsCount + pendingDeletesCount > 0;
  const neverRun = tab.state.durationMs == null && tab.state.records.length === 0;

  if (neverRun && !running) {
    return (
      <EmptyState
        icon="database"
        title="Run a query to see results here"
        example={`${cmdKey}↵ runs the statement under the cursor`}
      >
        Results open in an editable grid: double-click a cell to edit, Space to inspect a row,
        Export for CSV, Excel and more. Pin a result to compare it with another run or org.
      </EmptyState>
    );
  }

  return (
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
              {TOGGLES.map(([k, label, title]) => (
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
              <HelpTip label="Quick filters">
                Populated hides columns that are empty in every row. Custom shows only your own
                (__c) fields. Edited shows only rows with unsaved changes.
              </HelpTip>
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
  );
}
