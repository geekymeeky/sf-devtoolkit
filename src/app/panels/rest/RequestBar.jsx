// Method, URL and Send for the REST Explorer.
import React from 'react';
import { getMethodColor } from './templates.js';

export function RequestBar({ r, ui }) {
  const { method, setMethod, path, loading, handleUrlChange, executeRequest } = r;
  const {
    sidebarCollapsed,
    setSidebarCollapsed,
    responseCollapsed,
    setResponseCollapsed,
    activeMiddleTab,
    setActiveMiddleTab,
    urlFocused,
    setUrlFocused,
  } = ui;
  return (
    <div
      className="rest-workspace-header"
      style={{ display: 'flex', gap: '8px', alignItems: 'center' }}
    >
      {sidebarCollapsed && (
        <button
          className="panel-collapse-btn"
          onClick={() => setSidebarCollapsed(false)}
          title="Expand Templates & History"
          style={{ padding: '6px 8px', fontSize: '12px' }}
        >
          ▶
        </button>
      )}

      <div
        className="rest-url-bar"
        style={{
          flex: 1,
          ...(urlFocused
            ? {
                boxShadow: `0 0 0 2px color-mix(in srgb, ${getMethodColor(method)} 20%, transparent)`,
                borderColor: getMethodColor(method),
              }
            : {}),
        }}
      >
        <select
          className="rest-method-select"
          value={method}
          style={{ color: getMethodColor(method) }}
          aria-label="HTTP method"
          onChange={e => {
            setMethod(e.target.value);
            if (e.target.value !== 'GET' && activeMiddleTab === 'params') {
              setActiveMiddleTab('body');
            }
          }}
        >
          <option value="GET">GET</option>
          <option value="POST">POST</option>
          <option value="PUT">PUT</option>
          <option value="PATCH">PATCH</option>
          <option value="DELETE">DELETE</option>
        </select>

        <input
          className="rest-url-input"
          placeholder="/services/data/vXX.X/limits"
          value={path}
          onChange={e => handleUrlChange(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && executeRequest()}
          onFocus={() => setUrlFocused(true)}
          onBlur={() => setUrlFocused(false)}
        />

        <button
          className="btn btn-primary"
          disabled={loading}
          onClick={executeRequest}
          style={{
            padding: '6px 16px',
            borderRadius: '4px',
            fontSize: '12.5px',
            background: getMethodColor(method),
            borderColor: getMethodColor(method),
            color: 'var(--method-on)',
          }}
        >
          {loading ? 'Sending…' : 'Send'}
        </button>
      </div>

      {responseCollapsed && (
        <button
          className="panel-collapse-btn"
          onClick={() => setResponseCollapsed(false)}
          title="Expand Response Panel"
          style={{ padding: '6px 8px', fontSize: '12px' }}
        >
          ◀
        </button>
      )}
    </div>
  );
}
