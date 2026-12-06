// Query tab toolbar: Run, Builder, Save, and one ⋯ menu for everything else.
import React from 'react';
import { Icon } from '../../icons.jsx';

// Per-tab switches, all in the ⋯ menu; an active one shows as a pill beside it.
const OPTIONS = [
  ['tooling', 'Tooling API', 'Setup objects: ApexClass, ApexLog, CustomField, FlowDefinition'],
  ['includeDeleted', 'Include deleted', 'Also the Recycle Bin and archived activities'],
  ['bulkMode', 'Bulk API v2', 'Very large exports; saves a CSV instead of a grid'],
];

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
  builderOpen,
  setBuilderOpen,
  setSavingModal,
  activeMenu,
  setActiveMenu,
  aiEnabled,
  setAiOpen,
  otherOrgs = [],
  onRunElsewhere,
}) {
  const modes = [
    ['tooling', 'Tooling API', 'Querying setup objects'],
    ['includeDeleted', 'Deleted', 'Including deleted records'],
    ['bulkMode', 'Bulk v2', 'Using Bulk API v2'],
  ].filter(([key]) => tab.state[key]);

  return (
    <div className="query-toolbar">
      <button
        className={`btn btn-run ${running ? '' : 'btn-primary'}`}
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

      <div className="spacer"></div>

      {/* Modes that change what Run does stay visible while they are on. */}
      {modes.length > 0 && (
        <div className="query-modes">
          {modes.map(([key, label, title]) => (
            <button
              key={key}
              className="pill pill-warn"
              title={`${title}. Click to turn off.`}
              onClick={() => updateTabState({ [key]: false })}
            >
              {label} <Icon name="x" size={10} />
            </button>
          ))}
        </div>
      )}

      <div className="menu-container" style={{ position: 'relative' }}>
        <button
          className={`btn btn-ghost ${activeMenu === 'more' ? 'active' : ''}`}
          onClick={e => {
            setActiveMenu(activeMenu === 'more' ? null : 'more');
            e.stopPropagation();
          }}
          aria-label="More query actions"
          aria-haspopup="menu"
          aria-expanded={activeMenu === 'more'}
        >
          <Icon name="more" size={14} />
        </button>
        {activeMenu === 'more' && (
          <div className="dropdown-menu dropdown-menu-right" style={{ width: '260px' }}>
            {OPTIONS.map(([key, label, help]) => (
              <label key={key} className="dropdown-item dropdown-check">
                <input
                  type="checkbox"
                  checked={tab.state[key] || false}
                  onChange={e => updateTabState({ [key]: e.target.checked })}
                />
                <span>
                  {label}
                  <small>{help}</small>
                </span>
              </label>
            ))}
            <div className="dropdown-divider" />
            <button
              className="dropdown-item"
              disabled={running}
              title="How Salesforce would run it, and whether it can use an index"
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
            <button
              className="dropdown-item"
              onClick={() => {
                updateTab({ soql: '' });
                setActiveMenu(null);
                textareaRef.current?.focus();
              }}
            >
              <Icon name="x" size={14} /> Clear editor
            </button>
            {otherOrgs.length > 0 && (
              <>
                <div className="dropdown-divider" />
                <div className="dropdown-label">Run in another org and compare</div>
                {otherOrgs.map(o => (
                  <button
                    key={o.id}
                    className="dropdown-item"
                    disabled={running}
                    onClick={() => {
                      setActiveMenu(null);
                      onRunElsewhere(o);
                    }}
                  >
                    <Icon name="cloud" size={14} /> {o.label}
                    {o.env === 'production' && <span className="pill pill-warn">PROD</span>}
                  </button>
                ))}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
