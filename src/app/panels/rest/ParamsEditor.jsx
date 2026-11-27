// Query params, headers and request body tabs.
import React from 'react';
import { CustomCodeEditor } from './codeEditor.jsx';

export function ParamsEditor({ r, ui }) {
  const {
    method,
    reqBody,
    setReqBody,
    isApexMode,
    queryParams,
    headers,
    handleParamChange,
    handleRemoveParam,
    handleHeaderChange,
    handleRemoveHeader,
    handleKeyDown,
  } = r;
  const { activeMiddleTab, setActiveMiddleTab } = ui;
  return (
    <div className="rest-workspace-content">
      <div className="rest-tabs-header">
        <button
          className={`rest-tab-btn ${activeMiddleTab === 'params' ? 'active' : ''}`}
          onClick={() => setActiveMiddleTab('params')}
        >
          Query Params ({queryParams.filter(p => p.key.trim() !== '').length})
        </button>

        <button
          className={`rest-tab-btn ${activeMiddleTab === 'headers' ? 'active' : ''}`}
          onClick={() => setActiveMiddleTab('headers')}
        >
          Headers ({headers.filter(h => h.key.trim() !== '').length + 1})
        </button>

        <button
          className={`rest-tab-btn ${activeMiddleTab === 'body' ? 'active' : ''}`}
          onClick={() => setActiveMiddleTab('body')}
          disabled={!isApexMode && (method === 'GET' || method === 'DELETE')}
          style={
            !isApexMode && (method === 'GET' || method === 'DELETE')
              ? { opacity: 0.4, cursor: 'not-allowed' }
              : {}
          }
        >
          {isApexMode ? 'Apex Code' : 'Body (JSON)'}
        </button>
      </div>

      {/* TAB: Query Params */}
      {activeMiddleTab === 'params' && (
        <div className="rest-kv-grid">
          <div
            style={{
              display: 'flex',
              gap: '8px',
              fontSize: '11px',
              fontWeight: 700,
              color: 'var(--text-faint)',
              textTransform: 'uppercase',
              marginBottom: '4px',
            }}
          >
            <span style={{ flex: 1, paddingLeft: '4px' }}>Parameter Key</span>
            <span style={{ flex: 1 }}>Value</span>
            <span style={{ width: '28px' }}></span>
          </div>

          {queryParams.map((param, index) => (
            <div key={index} className="rest-kv-row">
              <input
                className="rest-kv-input mono"
                placeholder="key"
                value={param.key}
                onChange={e => handleParamChange(index, 'key', e.target.value)}
                onKeyDown={handleKeyDown}
              />
              <input
                className="rest-kv-input mono"
                placeholder="value"
                value={param.value}
                onChange={e => handleParamChange(index, 'value', e.target.value)}
                onKeyDown={handleKeyDown}
              />
              {index < queryParams.length - 1 ? (
                <button
                  className="btn btn-ghost btn-sm btn-danger"
                  style={{ padding: '6px 8px', borderRadius: '4px' }}
                  onClick={() => handleRemoveParam(index)}
                >
                  ✕
                </button>
              ) : (
                <div style={{ width: '28px' }}></div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* TAB: Headers */}
      {activeMiddleTab === 'headers' && (
        <div className="rest-kv-grid">
          <div
            style={{
              display: 'flex',
              gap: '8px',
              fontSize: '11px',
              fontWeight: 700,
              color: 'var(--text-faint)',
              textTransform: 'uppercase',
              marginBottom: '4px',
            }}
          >
            <span style={{ flex: 1, paddingLeft: '4px' }}>Header Name</span>
            <span style={{ flex: 1 }}>Value</span>
            <span style={{ width: '28px' }}></span>
          </div>

          {/* Authorization Pre-fill (Internal OAuth) */}
          <div className="rest-kv-row" style={{ opacity: 0.8 }}>
            <input className="rest-kv-input mono readonly" readOnly value="Authorization" />
            <input className="rest-kv-input mono readonly" readOnly value="Bearer <AccessToken>" />
            <div style={{ width: '28px' }}></div>
          </div>

          {headers.map((h, index) => (
            <div key={index} className="rest-kv-row">
              <input
                className="rest-kv-input mono"
                placeholder="Content-Type"
                value={h.key}
                onChange={e => handleHeaderChange(index, 'key', e.target.value)}
                onKeyDown={handleKeyDown}
              />
              <input
                className="rest-kv-input mono"
                placeholder="application/json"
                value={h.value}
                onChange={e => handleHeaderChange(index, 'value', e.target.value)}
                onKeyDown={handleKeyDown}
              />
              {index < headers.length - 1 ? (
                <button
                  className="btn btn-ghost btn-sm btn-danger"
                  style={{ padding: '6px 8px', borderRadius: '4px' }}
                  onClick={() => handleRemoveHeader(index)}
                >
                  ✕
                </button>
              ) : (
                <div style={{ width: '28px' }}></div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* TAB: Request Body */}
      {activeMiddleTab === 'body' && (isApexMode || (method !== 'GET' && method !== 'DELETE')) && (
        <div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
          <CustomCodeEditor
            value={reqBody}
            onChange={e => setReqBody(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              isApexMode ? "System.debug('Hello World');" : '{\n  "Name": "New Account"\n}'
            }
            isApex={isApexMode}
          />
        </div>
      )}
    </div>
  );
}
