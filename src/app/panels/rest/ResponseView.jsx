// Right column of the REST Explorer: response body, headers, debug log and snippets.
import React from 'react';
import { Icon } from '../../icons.jsx';
import { JsonTreeView } from './JsonTree.jsx';
import { ApexLogView } from './ApexLogView.jsx';
import { SnippetsView } from './SnippetsView.jsx';

export function ResponseView({ r, ui }) {
  const {
    isApexMode,
    headers,
    loading,
    resBody,
    resStatus,
    resStatusText,
    resHeaders,
    resSize,
    resTime,
    parsedJson,
    errorText,
    responseViewMode,
    setResponseViewMode,
    rawResponseBytes,
    forcePretty,
    setForcePretty,
  } = r;
  const {
    responseCollapsed,
    setResponseCollapsed,
    responseWidth,
    activeRightTab,
    setActiveRightTab,
    handleGenerateApex,
    toast,
  } = ui;
  return (
    <div
      className={`rest-response ${responseCollapsed ? 'collapsed' : ''}`}
      style={
        responseCollapsed ? {} : { width: `${responseWidth}px`, flexBasis: `${responseWidth}px` }
      }
    >
      <div className="rest-response-header">
        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            className={`rest-tab-btn ${activeRightTab === 'response' ? 'active' : ''}`}
            style={{ padding: '4px 8px' }}
            onClick={() => setActiveRightTab('response')}
          >
            Response
          </button>
          <button
            className={`rest-tab-btn ${activeRightTab === 'snippets' ? 'active' : ''}`}
            style={{ padding: '4px 8px' }}
            onClick={() => setActiveRightTab('snippets')}
          >
            Snippets
          </button>
        </div>

        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          {/* Status indicators */}
          {resStatus !== null && !loading && (
            <div
              style={{
                display: 'flex',
                gap: '8px',
                alignItems: 'center',
                background: 'var(--btn-bg)',
                padding: '4px 10px',
                borderRadius: '999px',
                border: '1px solid var(--border)',
              }}
            >
              <span
                className={`rest-status-badge ${typeof resStatus === 'number' && resStatus >= 200 && resStatus < 300 ? 'success' : 'error'}`}
                style={{
                  border: 'none',
                  background: 'transparent',
                  padding: 0,
                  fontSize: '11px',
                }}
              >
                <span
                  style={{
                    display: 'inline-block',
                    width: '6px',
                    height: '6px',
                    borderRadius: '50%',
                    background:
                      typeof resStatus === 'number' && resStatus >= 200 && resStatus < 300
                        ? '#10b981'
                        : '#f43f5e',
                    marginRight: '6px',
                  }}
                ></span>
                {resStatus} {resStatusText}
              </span>
              <span style={{ background: 'var(--border)', width: '1px', height: '10px' }}></span>
              <span
                style={{
                  fontSize: '11px',
                  color: 'var(--text-dim)',
                  fontFamily: 'var(--font-mono)',
                }}
              >
                {resTime} ms
              </span>
              <span style={{ background: 'var(--border)', width: '1px', height: '10px' }}></span>
              <span
                style={{
                  fontSize: '11px',
                  color: 'var(--text-dim)',
                  fontFamily: 'var(--font-mono)',
                }}
              >
                {resSize}
              </span>
            </div>
          )}

          {/* Collapse Response Button */}
          <button
            className="panel-collapse-btn"
            onClick={() => setResponseCollapsed(true)}
            title="Collapse Response Panel"
            style={{ marginLeft: '4px' }}
          >
            ▶
          </button>
        </div>
      </div>

      <div className="rest-response-content">
        {/* VIEW: Response Body */}
        {activeRightTab === 'response' && (
          <>
            {loading ? (
              <div
                style={{
                  flex: 1,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '16px',
                  padding: '12px',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    gap: '8px',
                    alignItems: 'center',
                    marginBottom: '8px',
                  }}
                >
                  <div
                    className="skeleton-bar"
                    style={{
                      width: '80px',
                      height: '20px',
                      background: 'var(--skeleton-bg)',
                      borderRadius: '10px',
                    }}
                  ></div>
                  <div
                    className="skeleton-bar"
                    style={{
                      width: '50px',
                      height: '14px',
                      background: 'var(--skeleton-bg-dim)',
                      borderRadius: '4px',
                    }}
                  ></div>
                </div>
                <div
                  className="skeleton-bar"
                  style={{
                    width: '40%',
                    height: '16px',
                    background: 'var(--skeleton-bg)',
                    borderRadius: '4px',
                  }}
                ></div>
                <div
                  className="skeleton-bar"
                  style={{
                    width: '85%',
                    height: '12px',
                    background: 'var(--skeleton-bg-dim)',
                    borderRadius: '4px',
                  }}
                ></div>
                <div
                  className="skeleton-bar"
                  style={{
                    width: '70%',
                    height: '12px',
                    background: 'var(--skeleton-bg-dim)',
                    borderRadius: '4px',
                  }}
                ></div>
                <div
                  className="skeleton-bar"
                  style={{
                    width: '90%',
                    height: '12px',
                    background: 'var(--skeleton-bg-dim)',
                    borderRadius: '4px',
                  }}
                ></div>
                <div
                  className="skeleton-bar"
                  style={{
                    width: '55%',
                    height: '12px',
                    background: 'var(--skeleton-bg-dim)',
                    borderRadius: '4px',
                  }}
                ></div>
              </div>
            ) : resStatus === null ? (
              <div
                style={{
                  flex: 1,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--text-faint)',
                  padding: '24px',
                  textAlign: 'center',
                }}
              >
                <span style={{ marginBottom: '8px', color: 'var(--text-faint)' }}>
                  <Icon name="zap" size={22} />
                </span>
                <p style={{ margin: 0, fontSize: '12.5px' }}>
                  Send a request to see the live Salesforce response metrics and body.
                </p>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: '12px',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      gap: '4px',
                      background: 'var(--btn-bg)',
                      padding: '2px',
                      borderRadius: '4px',
                      border: '1px solid var(--border)',
                    }}
                  >
                    <button
                      className="btn btn-sm btn-ghost"
                      style={{
                        fontSize: '10.5px',
                        padding: '3px 8px',
                        borderRadius: '3px',
                        background:
                          responseViewMode === 'pretty' ? 'var(--surface-raised)' : 'transparent',
                      }}
                      disabled={!parsedJson}
                      onClick={() => setResponseViewMode('pretty')}
                    >
                      Pretty
                    </button>
                    <button
                      className="btn btn-sm btn-ghost"
                      style={{
                        fontSize: '10.5px',
                        padding: '3px 8px',
                        borderRadius: '3px',
                        background:
                          responseViewMode === 'raw' ? 'var(--surface-raised)' : 'transparent',
                      }}
                      onClick={() => setResponseViewMode('raw')}
                    >
                      Raw
                    </button>
                    {isApexMode && (
                      <button
                        className="btn btn-sm btn-ghost"
                        style={{
                          fontSize: '10.5px',
                          padding: '3px 8px',
                          borderRadius: '3px',
                          background:
                            responseViewMode === 'debug' ? 'var(--surface-raised)' : 'transparent',
                          color: 'var(--accent)',
                        }}
                        onClick={() => setResponseViewMode('debug')}
                      >
                        Debug Log
                      </button>
                    )}
                    <button
                      className="btn btn-sm btn-ghost"
                      style={{
                        fontSize: '10.5px',
                        padding: '3px 8px',
                        borderRadius: '3px',
                        background:
                          responseViewMode === 'headers' ? 'var(--surface-raised)' : 'transparent',
                      }}
                      onClick={() => setResponseViewMode('headers')}
                    >
                      Headers ({resHeaders.length})
                    </button>
                  </div>

                  {parsedJson && (
                    <button
                      className="btn btn-ghost btn-sm"
                      style={{
                        padding: '4px 8px',
                        fontSize: '11px',
                        border: '1px solid var(--border)',
                      }}
                      onClick={handleGenerateApex}
                    >
                      Generate Apex Wrapper
                    </button>
                  )}
                </div>

                {errorText && (
                  <div
                    style={{
                      marginBottom: '12px',
                      padding: '8px 12px',
                      background: 'var(--danger-bg)',
                      border: '1px solid var(--danger)',
                      color: 'var(--danger)',
                      borderRadius: 'var(--radius-sm)',
                      fontSize: '12px',
                    }}
                  >
                    {errorText}
                  </div>
                )}

                <div
                  style={{
                    flex: 1,
                    display: 'flex',
                    flexDirection: 'column',
                    overflow: 'hidden',
                  }}
                >
                  {responseViewMode === 'pretty' && parsedJson && (
                    <JsonTreeView
                      data={parsedJson}
                      rawSize={rawResponseBytes}
                      forcePretty={forcePretty}
                      onForcePretty={() => setForcePretty(true)}
                    />
                  )}

                  {responseViewMode === 'raw' && (
                    <textarea
                      className="soql-editor mono"
                      style={{
                        flex: 1,
                        width: '100%',
                        minHeight: '320px',
                        fontSize: '11.5px',
                        color: 'var(--text-dim)',
                        padding: '10px',
                        background: 'var(--rest-kv-bg)',
                        border: '1px solid var(--border)',
                        borderRadius: 'var(--radius-sm)',
                      }}
                      readOnly
                      value={resBody}
                    />
                  )}

                  {responseViewMode === 'debug' && <ApexLogView r={r} />}

                  {responseViewMode === 'headers' && (
                    <div style={{ flex: 1, overflowY: 'auto' }}>
                      <table
                        className="results-table"
                        style={{ width: '100%', margin: 0, fontSize: '11.5px' }}
                      >
                        <thead>
                          <tr>
                            <th>Header Key</th>
                            <th>Value</th>
                          </tr>
                        </thead>
                        <tbody>
                          {resHeaders.map(h => (
                            <tr key={h.key}>
                              <td
                                style={{
                                  fontFamily: 'var(--font-mono)',
                                  color: 'var(--text-dim)',
                                }}
                              >
                                {h.key}
                              </td>
                              <td
                                style={{
                                  fontFamily: 'var(--font-mono)',
                                  color: 'var(--text)',
                                  wordBreak: 'break-all',
                                }}
                              >
                                {h.value}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div
                  style={{
                    borderTop: '1px solid var(--border-soft)',
                    padding: '8px 0 0',
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: '11px',
                    color: 'var(--text-faint)',
                  }}
                >
                  <span>Size: {resSize}</span>
                  <span>Time: {resTime} ms</span>
                </div>
              </div>
            )}
          </>
        )}

        {/* VIEW: Code Snippets */}
        {activeRightTab === 'snippets' && <SnippetsView r={r} toast={toast} />}
      </div>
    </div>
  );
}
