import React, { useState, useEffect } from 'react';
import { useApp } from '../AppContext.jsx';
import * as sfClient from '../../lib/sfClient.js';

export function LogsPanel() {
  const { getActiveOrg, toast } = useApp();
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selectedLogId, setSelectedLogId] = useState(null);
  const [logBody, setLogBody] = useState('');
  const [loadingBody, setLoadingBody] = useState(false);

  const [org, setOrg] = useState(null);

  useEffect(() => {
    let active = true;
    const init = async () => {
      const activeOrg = await getActiveOrg();
      if (active) {
        setOrg(activeOrg);
        if (activeOrg) fetchLogs(activeOrg);
      }
    };
    init();
    return () => {
      active = false;
    };
  }, []);

  const fetchLogs = async (currentOrg = org) => {
    if (!currentOrg) return;
    setLoading(true);
    try {
      const q =
        'SELECT Id, Application, DurationMilliseconds, Location, LogLength, LogUser.Name, Operation, Request, StartTime, Status FROM ApexLog ORDER BY StartTime DESC LIMIT 100';
      const res = await sfClient.queryAll(currentOrg, q, true); // true for Tooling API
      setLogs(res.records || []);
    } catch (e) {
      toast(`Failed to fetch logs: ${e.message}`, 'error');
    } finally {
      setLoading(false);
    }
  };

  const viewLog = async id => {
    setSelectedLogId(id);
    setLoadingBody(true);
    setLogBody('');
    try {
      const res = await sfClient.authedFetch(
        org,
        `/services/data/${'v66.0'}/tooling/sobjects/ApexLog/${id}/Body`,
        { raw: true }
      );
      if (!res.ok) throw new Error('Failed to download log body');
      const text = await res.text();
      setLogBody(text);
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setLoadingBody(false);
    }
  };

  const deleteLogs = async () => {
    if (!confirm('Are you sure you want to delete all visible logs?')) return;
    setLoading(true);
    try {
      // Use standard composite/bulk or just parallel delete
      const ids = logs.map(l => l.Id);
      let success = 0;
      // Tooling API doesn't support bulk delete easily, so we do parallel REST deletes
      await Promise.all(
        ids.map(async id => {
          try {
            await sfClient.authedFetch(
              org,
              `/services/data/${'v66.0'}/tooling/sobjects/ApexLog/${id}`,
              { method: 'DELETE' }
            );
            success++;
          } catch (e) {}
        })
      );
      toast(`Deleted ${success} logs`, 'success');
      fetchLogs();
    } catch (e) {
      toast('Error deleting logs', 'error');
    } finally {
      setLoading(false);
    }
  };

  if (!org) return <div className="panel-empty">No active org</div>;

  return (
    <div className="panel-container" style={{ display: 'flex', height: '100%' }}>
      {/* Left side: List */}
      <div
        style={{
          width: '400px',
          borderRight: '1px solid var(--border)',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <div style={{ padding: '16px', borderBottom: '1px solid var(--border)' }}>
          <h2 style={{ margin: '0 0 12px', fontSize: '18px' }}>Apex Debug Logs</h2>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              className="btn btn-primary"
              onClick={fetchLogs}
              disabled={loading}
              style={{ flex: 1 }}
            >
              {loading ? '↻ Loading...' : '↻ Refresh'}
            </button>
            <button
              className="btn btn-danger"
              onClick={deleteLogs}
              disabled={loading || logs.length === 0}
            >
              Delete All
            </button>
          </div>
        </div>
        <div style={{ flex: 1, overflowY: 'auto' }}>
          {logs.length === 0 && !loading && (
            <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-dim)' }}>
              No logs found. Set up a TraceFlag to generate logs.
            </div>
          )}
          {logs.map(log => {
            const isError = log.Status !== 'Success';
            return (
              <div
                key={log.Id}
                onClick={() => viewLog(log.Id)}
                style={{
                  padding: '12px 16px',
                  borderBottom: '1px solid var(--border-soft)',
                  cursor: 'pointer',
                  background: selectedLogId === log.Id ? 'var(--bg-elevated)' : 'transparent',
                }}
              >
                <div
                  style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}
                >
                  <span style={{ fontWeight: 600, fontSize: '13px' }}>
                    {log.Operation || 'Unknown'}
                  </span>
                  <span
                    style={{
                      color: isError ? 'var(--danger)' : 'var(--success)',
                      fontSize: '12px',
                      fontWeight: 600,
                    }}
                  >
                    {log.Status}
                  </span>
                </div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    color: 'var(--text-dim)',
                    fontSize: '12px',
                  }}
                >
                  <span>{new Date(log.StartTime).toLocaleTimeString()}</span>
                  <span>{(log.LogLength / 1024).toFixed(1)} KB</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Right side: Body */}
      <div
        style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          background: 'var(--surface-solid)',
        }}
      >
        {selectedLogId ? (
          <>
            <div
              style={{
                padding: '12px 16px',
                borderBottom: '1px solid var(--border-soft)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <span style={{ fontWeight: 600 }}>Log Viewer ({selectedLogId})</span>
              <button
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  const blob = new Blob([logBody], { type: 'text/plain' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `ApexLog_${selectedLogId}.log`;
                  a.click();
                }}
              >
                ⬇ Download Raw
              </button>
            </div>
            <div style={{ flex: 1, overflow: 'auto', padding: '16px', background: '#0f172a' }}>
              {loadingBody ? (
                <div style={{ color: '#94a3b8' }}>Downloading log body...</div>
              ) : (
                <pre
                  style={{
                    margin: 0,
                    color: '#f8fafc',
                    fontSize: '12px',
                    fontFamily: 'var(--font-mono)',
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-all',
                  }}
                >
                  {logBody}
                </pre>
              )}
            </div>
          </>
        ) : (
          <div
            style={{
              flex: 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--text-dim)',
            }}
          >
            Select a log to view its contents
          </div>
        )}
      </div>
    </div>
  );
}
