// Left column of the REST Explorer: templates and request history.
import React from 'react';
import { Icon } from '../../icons.jsx';
import { STANDARD_TEMPLATES } from './templates.js';

export function HistoryList({ r, ui }) {
  const { method, restHistory, activeTemplateId, activeHistoryId, clearHistoryList } = r;
  const {
    sidebarCollapsed,
    setSidebarCollapsed,
    sidebarWidth,
    historySearchText,
    setHistorySearchText,
    filteredHistory,
    selectTemplate,
    selectHistory,
  } = ui;
  return (
    <div
      className={`rest-sidebar ${sidebarCollapsed ? 'collapsed' : ''}`}
      style={sidebarCollapsed ? {} : { width: `${sidebarWidth}px`, flexBasis: `${sidebarWidth}px` }}
    >
      <div
        style={{
          padding: '16px 16px 8px 16px',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          borderBottom: '1px solid var(--border-soft)',
        }}
      >
        <Icon name="globe" size={14} />
        <strong style={{ fontSize: '13px', letterSpacing: '-0.1px', color: 'var(--text)' }}>
          REST Explorer
        </strong>
      </div>

      {/* Templates list */}
      <div className="rest-sidebar-section" style={{ flex: '0 0 auto', maxHeight: '45%' }}>
        <div
          className="rest-sidebar-header"
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
        >
          <span>Templates</span>
          <button
            className="panel-collapse-btn"
            onClick={() => setSidebarCollapsed(true)}
            title="Collapse Sidebar"
          >
            ◀
          </button>
        </div>
        <div style={{ overflowY: 'auto', flex: 1 }} tabIndex={0}>
          {STANDARD_TEMPLATES.map(t => (
            <div
              key={t.id}
              className={`rest-sidebar-item ${activeTemplateId === t.id ? 'active' : ''}`}
              onClick={() => selectTemplate(t)}
              title={t.desc}
            >
              <span className={`rest-method-tag ${t.method}`}>{t.method}</span>
              <span style={{ fontSize: '11.5px' }}>{t.name}</span>
            </div>
          ))}
        </div>
      </div>

      {/* History list */}
      <div className="rest-sidebar-section">
        <div
          className="rest-sidebar-header"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: '8px',
          }}
        >
          <span>History</span>
          {restHistory.length > 0 && (
            <button
              onClick={clearHistoryList}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--text-faint)',
                fontSize: '10px',
                cursor: 'pointer',
                padding: 0,
              }}
            >
              Clear
            </button>
          )}
        </div>

        {restHistory.length > 0 && (
          <div style={{ padding: '0 var(--space-3) 8px' }}>
            <input
              type="text"
              className="rest-kv-input"
              placeholder="Filter history..."
              value={historySearchText}
              onChange={e => setHistorySearchText(e.target.value)}
              style={{
                width: '100%',
                fontSize: '11px',
                padding: '4px 8px',
                background: 'var(--rest-kv-bg)',
                border: '1px solid var(--border)',
              }}
            />
          </div>
        )}

        <div style={{ overflowY: 'auto', flex: 1 }} tabIndex={0}>
          {restHistory.length === 0 ? (
            <div
              style={{
                padding: '20px var(--space-3)',
                color: 'var(--text-faint)',
                fontSize: '11.5px',
                fontStyle: 'italic',
              }}
            >
              No requests sent yet
            </div>
          ) : filteredHistory.length === 0 ? (
            <div
              style={{
                padding: '20px var(--space-3)',
                color: 'var(--text-faint)',
                fontSize: '11.5px',
                fontStyle: 'italic',
              }}
            >
              No matches found
            </div>
          ) : (
            filteredHistory.map(h => (
              <div
                key={h.id}
                className={`rest-sidebar-item ${activeHistoryId === h.id ? 'active' : ''}`}
                onClick={() => selectHistory(h)}
                title={h.path}
              >
                <span className={`rest-method-tag ${h.method}`}>{h.method}</span>
                <span style={{ fontSize: '11px', fontFamily: 'var(--font-mono)' }}>{h.path}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
