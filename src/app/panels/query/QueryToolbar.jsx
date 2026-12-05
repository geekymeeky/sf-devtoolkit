// Query tab toolbar: run/cancel, builder, save, options and the overflow menu.
import React from 'react';
import { Icon } from '../../icons.jsx';

export function QueryToolbar({
  tab,
  running,
  handleCancel,
  handleRun,
  handleExplain,
  cmdKey,
  updateTab,
  updateTabState,
  textareaRef,
  setShortcutsModalOpen,
  builderOpen,
  setBuilderOpen,
  setSavingModal,
  activeMenu,
  setActiveMenu,
  aiEnabled,
  setAiOpen,
}) {
  return (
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

      <button
        className={`btn btn-ghost ${builderOpen ? 'active' : ''}`}
        aria-pressed={builderOpen}
        onClick={() => setBuilderOpen(o => !o)}
        title="Build the query with pickers; stays in sync with the text"
      >
        <Icon name="sliders" size={14} /> Builder
      </button>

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
  );
}
