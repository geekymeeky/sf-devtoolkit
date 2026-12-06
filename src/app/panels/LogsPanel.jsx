// Debug Logs: list, live tail, one-click logging for the current user, and an
// analyzer for each log (timeline, limits, errors, query hotspots).
import React, { useState, useEffect, useRef } from 'react';
import { useApp } from '../AppContext.jsx';
import * as sfClient from '../../lib/sfClient.js';
import { mapLimit } from '../../lib/concurrency.js';
import { ensureTraceFlag, traceFlagExpiry, getLogBody } from '../../lib/debugLogs.js';
import { downloadBlob } from '../../lib/exportUtils.js';
import { Icon } from '../icons.jsx';
import { LogAnalysis } from './logs/LogAnalysis.jsx';
import { EmptyState } from '../EmptyState.jsx';
import { rememberLastLog } from '../../lib/recents.js';

const LOG_QUERY =
  'SELECT Id, Application, DurationMilliseconds, Location, LogLength, LogUser.Name, Operation, Request, StartTime, Status FROM ApexLog ORDER BY StartTime DESC LIMIT 100';

export function LogsPanel({ param }) {
  const { getActiveOrg, toast, confirmWrite } = useApp();
  const [org, setOrg] = useState(null);
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selectedLogId, setSelectedLogId] = useState(null);
  const [logBody, setLogBody] = useState('');
  const [loadingBody, setLoadingBody] = useState(false);
  const [view, setView] = useState('analysis'); // 'analysis' | 'raw'
  const [rawFilter, setRawFilter] = useState('');
  const [jumpLine, setJumpLine] = useState(null);
  const [tail, setTail] = useState(false);
  const [traceUntil, setTraceUntil] = useState(null);
  const [startingTrace, setStartingTrace] = useState(false);
  const seenIds = useRef(new Set());

  const fetchLogs = async (currentOrg = org, { quiet = false } = {}) => {
    if (!currentOrg) return;
    if (!quiet) setLoading(true);
    try {
      const res = await sfClient.queryAll(currentOrg, LOG_QUERY, { tooling: true });
      const records = res.records || [];
      if (quiet) {
        const fresh = records.filter(r => !seenIds.current.has(r.Id));
        if (fresh.length) toast(`${fresh.length} new log(s)`, 'info');
      }
      records.forEach(r => seenIds.current.add(r.Id));
      setLogs(records);
    } catch (e) {
      if (!quiet) toast(`Failed to fetch logs: ${e.message}`, 'error');
    } finally {
      if (!quiet) setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    getActiveOrg().then(o => {
      if (!active) return;
      setOrg(o);
      if (o) {
        fetchLogs(o);
        if (param) viewLog(param, o);
        traceFlagExpiry(o)
          .then(setTraceUntil)
          .catch(() => {});
      }
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Live tail: poll for new logs every 5 s while enabled and the tab is visible.
  useEffect(() => {
    if (!tail || !org) return;
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') fetchLogs(org, { quiet: true });
    }, 5000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tail, org]);

  const startTracing = async () => {
    setStartingTrace(true);
    try {
      const { expires, extended } = await ensureTraceFlag(org, 30);
      setTraceUntil(expires);
      toast(
        `${extended ? 'Extended' : 'Started'} debug logging until ${expires.toLocaleTimeString()}.`,
        'success'
      );
      setTail(true);
    } catch (e) {
      toast(`Could not start logging: ${e.message}`, 'error');
    } finally {
      setStartingTrace(false);
    }
  };

  const viewLog = async (id, currentOrg = org) => {
    setSelectedLogId(id);
    setLoadingBody(true);
    setLogBody('');
    setJumpLine(null);
    const log = logs.find(l => l.Id === id);
    rememberLastLog(currentOrg.id, { id, label: log?.Operation || 'Debug log' });
    try {
      setLogBody(await getLogBody(currentOrg, id));
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setLoadingBody(false);
    }
  };

  const deleteLogs = async () => {
    if (!logs.length) return;
    if (!confirm(`Delete ${logs.length} debug log(s) from ${org.label}?`)) return;
    const okProd = await confirmWrite({
      org,
      title: `Delete ${logs.length} debug logs?`,
      summary: 'Debug logs are removed from the org permanently.',
      actionLabel: 'Delete logs',
    });
    if (!okProd) return;
    setLoading(true);
    try {
      // Up to 5 deletes in flight so a big list doesn't trip rate limits.
      const results = await mapLimit(logs, 5, async l =>
        sfClient.authedFetch(org, await sfClient.dataPath(`/tooling/sobjects/ApexLog/${l.Id}`), {
          method: 'DELETE',
          audit: false,
        })
      );
      const failed = results.filter(r => !r.ok);
      toast(
        failed.length
          ? `Deleted ${results.length - failed.length}, ${failed.length} failed: ${failed[0].error.message}`
          : `Deleted ${results.length} logs`,
        failed.length ? 'warning' : 'success'
      );
      setSelectedLogId(null);
      fetchLogs();
    } catch (e) {
      toast(`Error deleting logs: ${e.message}`, 'error');
    } finally {
      setLoading(false);
    }
  };

  const jumpTo = line => {
    setView('raw');
    setRawFilter('');
    setJumpLine(line);
  };

  useEffect(() => {
    if (view === 'raw' && jumpLine) {
      requestAnimationFrame(() =>
        document.getElementById(`log-line-${jumpLine}`)?.scrollIntoView({ block: 'center' })
      );
    }
  }, [view, jumpLine, logBody]);

  if (!org) return <div className="panel-empty">No active org</div>;

  const lines = logBody ? logBody.split('\n') : [];
  const rawQ = rawFilter.trim().toLowerCase();
  const tracing = traceUntil && traceUntil > new Date();

  return (
    <div className="logs-panel">
      <div className="logs-list">
        <div className="logs-toolbar">
          <button className="btn btn-sm" onClick={() => fetchLogs()} disabled={loading}>
            <Icon name="history" size={13} /> {loading ? 'Loading…' : 'Refresh'}
          </button>
          <label className="logs-tail" title="Check for new logs every 5 seconds">
            <input type="checkbox" checked={tail} onChange={e => setTail(e.target.checked)} /> Live
          </label>
          <span style={{ flex: 1 }} />
          <button
            className="btn btn-sm btn-ghost"
            onClick={deleteLogs}
            disabled={loading || logs.length === 0}
          >
            Delete all
          </button>
        </div>
        <div className={`logs-trace ${tracing ? 'on' : ''}`}>
          <span>
            {tracing
              ? `Logging your activity until ${traceUntil.toLocaleTimeString()}`
              : 'Debug logging is off for your user'}
          </span>
          <button className="btn btn-sm" onClick={startTracing} disabled={startingTrace}>
            {startingTrace ? 'Starting…' : tracing ? 'Extend 30 min' : 'Start 30 min'}
          </button>
        </div>
        <div className="logs-items">
          {logs.length === 0 && !loading && (
            <EmptyState
              icon="terminal"
              title="No logs yet"
              action={
                tracing
                  ? undefined
                  : {
                      label: 'Start logging for 30 min',
                      onClick: startTracing,
                      disabled: startingTrace,
                    }
              }
            >
              {tracing
                ? 'Logging is on. Reproduce the issue in the org; new logs appear here every 5 seconds.'
                : 'Start logging for your user, then reproduce the issue in the org. New logs appear here on their own.'}
            </EmptyState>
          )}
          {logs.map(log => {
            const isError = log.Status !== 'Success';
            return (
              <button
                key={log.Id}
                className={`logs-item ${selectedLogId === log.Id ? 'active' : ''}`}
                onClick={() => viewLog(log.Id)}
              >
                <div className="logs-item-top">
                  <span className="logs-item-op">{log.Operation || 'Unknown'}</span>
                  <span style={{ color: isError ? 'var(--danger)' : 'var(--text-faint)' }}>
                    {isError ? log.Status : `${log.DurationMilliseconds ?? '?'} ms`}
                  </span>
                </div>
                <div className="logs-item-sub">
                  <span>
                    {new Date(log.StartTime).toLocaleTimeString()} · {log.LogUser?.Name || ''}
                  </span>
                  <span>{(log.LogLength / 1024).toFixed(1)} KB</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="logs-body">
        {selectedLogId ? (
          <>
            <div className="logs-body-head">
              <div className="segmented">
                <button
                  className={view === 'analysis' ? 'on' : ''}
                  onClick={() => setView('analysis')}
                >
                  Analysis
                </button>
                <button className={view === 'raw' ? 'on' : ''} onClick={() => setView('raw')}>
                  Raw log
                </button>
              </div>
              {view === 'raw' && (
                <input
                  className="logs-raw-filter"
                  placeholder="Show only lines containing…"
                  value={rawFilter}
                  onChange={e => setRawFilter(e.target.value)}
                />
              )}
              <span style={{ flex: 1 }} />
              <button
                className="btn btn-ghost btn-sm"
                onClick={() => downloadBlob(logBody, `ApexLog_${selectedLogId}.log`, 'text/plain')}
              >
                <Icon name="download" size={13} /> Download
              </button>
            </div>
            <div className="logs-body-content">
              {loadingBody ? (
                <div className="empty-state" style={{ border: 'none' }}>
                  Downloading log…
                </div>
              ) : view === 'analysis' ? (
                <LogAnalysis text={logBody} onJumpToLine={jumpTo} org={org} />
              ) : (
                <pre className="logs-raw mono">
                  {lines.map((l, i) =>
                    rawQ && !l.toLowerCase().includes(rawQ) ? null : (
                      <div
                        key={i}
                        id={`log-line-${i + 1}`}
                        className={`logs-raw-line ${jumpLine === i + 1 ? 'hit' : ''} ${/\|(FATAL_ERROR|EXCEPTION_THROWN)\|/.test(l) ? 'err' : /\|USER_DEBUG\|/.test(l) ? 'dbg' : ''}`}
                      >
                        <span className="ln">{i + 1}</span>
                        {l}
                      </div>
                    )
                  )}
                </pre>
              )}
            </div>
          </>
        ) : (
          <EmptyState
            icon="fileText"
            title={logs.length ? 'Pick a log to analyze' : 'Analysis appears here'}
          >
            The analysis shows errors, governor limits, a timeline, the slowest and repeated
            queries, and debug output. Slow queries open in Query with one click.
          </EmptyState>
        )}
      </div>
    </div>
  );
}
