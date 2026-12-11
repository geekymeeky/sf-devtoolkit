// Flow tools: flows and their versions, deleting old inactive versions, and paused or
// failed interviews.
import React, { useEffect, useState } from 'react';
import { useApp } from '../AppContext.jsx';
import { Icon } from '../icons.jsx';
import * as flows from '../../lib/flows.js';
import { scanFlow } from '../../lib/flowScan.js';

const fmtDate = v => (v ? new Date(v).toLocaleString() : '');

export function FlowsPanel() {
  const { getActiveOrg, toast, toastWrite, navigate, confirmWrite } = useApp();
  const [org, setOrg] = useState(null);
  const [tab, setTab] = useState('flows');
  const [list, setList] = useState(null);
  const [filter, setFilter] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [interviews, setInterviews] = useState(null);
  const [busy, setBusy] = useState(false);
  const [scan, setScan] = useState(null); // { versionId, version, findings?, error? }

  const runScan = async v => {
    setScan({ versionId: v.id, version: v.version });
    try {
      const meta = await flows.getFlowMetadata(org, v.id);
      setScan({ versionId: v.id, version: v.version, findings: scanFlow(meta) });
    } catch (e) {
      setScan({ versionId: v.id, version: v.version, error: e.message });
    }
  };

  useEffect(() => {
    getActiveOrg().then(o => {
      setOrg(o);
      if (o) load(o);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const load = async (o = org) => {
    try {
      setList(await flows.listFlows(o));
    } catch (e) {
      setList([]);
      toast(`Couldn't load flows: ${e.message}`, 'error');
    }
  };

  const loadInterviews = async () => {
    try {
      setInterviews(await flows.listInterviews(org));
    } catch (e) {
      setInterviews([]);
      toast(`Couldn't load interviews: ${e.message}`, 'error');
    }
  };

  const deleteOld = async flow => {
    const versions = flow.deletable;
    const ok = await confirmWrite({
      org,
      always: true,
      title: `Delete ${versions.length} old version(s) of ${flow.label}?`,
      summary: `Versions ${versions.map(v => v.version).join(', ')} are inactive. Deleted flow versions can't be restored.`,
      actionLabel: 'Delete versions',
    });
    if (!ok) return;
    setBusy(true);
    const results = await flows.deleteFlowVersions(org, versions, flow.label);
    setBusy(false);
    const failed = results.filter(r => !r.ok);
    if (failed.length)
      (failed.length < results.length ? toastWrite : toast)(
        `${results.length - failed.length} deleted, ${failed.length} failed: ${failed[0].error}`,
        'warning'
      );
    else toastWrite(`Deleted ${results.length} version(s). Logged in the Change log.`);
    load();
  };

  if (!org)
    return (
      <div className="empty-state">
        <h3>No org connected</h3>
        <p>Connect an org to manage its flows.</p>
        <button className="btn btn-primary" onClick={() => navigate('orgs')}>
          Connect an org
        </button>
      </div>
    );

  const q = filter.toLowerCase();
  const visible = (list || []).filter(f => `${f.label} ${f.name}`.toLowerCase().includes(q));
  const selected = (list || []).find(f => f.id === selectedId) || null;
  const totalDeletable = (list || []).reduce((n, f) => n + f.deletable.length, 0);

  return (
    <div className="sec-panel">
      <div className="sec-head">
        <h2>Flows</h2>
        <div className="segmented" role="tablist" aria-label="View">
          <button
            role="tab"
            aria-selected={tab === 'flows'}
            className={tab === 'flows' ? 'on' : ''}
            onClick={() => setTab('flows')}
          >
            Versions
          </button>
          <button
            role="tab"
            aria-selected={tab === 'interviews'}
            className={tab === 'interviews' ? 'on' : ''}
            onClick={() => {
              setTab('interviews');
              if (!interviews) loadInterviews();
            }}
          >
            Paused &amp; failed interviews
          </button>
        </div>
      </div>

      {tab === 'flows' && (
        <div className="tests-panel">
          <aside className="tests-side" aria-label="Flows">
            <div className="tests-side-head">
              <input
                className="input"
                placeholder="Filter flows…"
                aria-label="Filter flows"
                value={filter}
                onChange={e => setFilter(e.target.value)}
              />
              <button
                className="icon-btn"
                onClick={() => load()}
                aria-label="Reload flows"
                title="Reload flows"
              >
                <Icon name="refresh" size={14} />
              </button>
            </div>
            <div className="tests-all">
              {list ? `${list.length} flows · ${totalDeletable} old inactive versions` : 'Loading…'}
            </div>
            <div className="tests-list">
              {visible.map(f => (
                <button
                  key={f.id}
                  className={`tests-suite ${selectedId === f.id ? 'on' : ''}`}
                  aria-current={selectedId === f.id ? 'true' : undefined}
                  onClick={() => {
                    setSelectedId(f.id);
                    setScan(null);
                  }}
                >
                  <span
                    style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}
                  >
                    {f.label}
                  </span>
                  {f.deletable.length > 0 && (
                    <span className="flow-old" title="Old inactive versions">
                      {f.deletable.length}
                    </span>
                  )}
                  <span className="tests-count">{f.versions.length} v</span>
                </button>
              ))}
            </div>
          </aside>
          <section className="tests-main">
            {!selected ? (
              <div className="tests-empty">Pick a flow to see its versions.</div>
            ) : (
              <>
                <div className="tests-toolbar">
                  <strong>{selected.label}</strong>
                  <span className="sec-dim mono">{selected.name}</span>
                  <span className="sec-dim">{selected.type}</span>
                  <span className="sec-dim">
                    {selected.activeVersion
                      ? `Active: v${selected.activeVersion}`
                      : 'No active version'}
                  </span>
                  <button
                    className="btn btn-danger btn-sm"
                    style={{ marginLeft: 'auto' }}
                    disabled={!selected.deletable.length || busy}
                    onClick={() => deleteOld(selected)}
                  >
                    <Icon name="trash" size={13} /> Delete {selected.deletable.length} old inactive
                    version(s)
                  </button>
                </div>
                <div className="tests-results">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Version</th>
                        <th>Status</th>
                        <th>Last modified</th>
                        <th>By</th>
                        <th>
                          <span className="sr-only">Scan</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {selected.versions.map(v => (
                        <tr
                          key={v.id}
                          className={selected.deletable.includes(v) ? 'flow-deletable' : ''}
                        >
                          <td>v{v.version}</td>
                          <td>
                            <span className={`outcome ${v.active ? 'pass' : ''}`}>{v.status}</span>
                            {v.latest && <span className="sec-dim"> · latest</span>}
                          </td>
                          <td>{fmtDate(v.modified)}</td>
                          <td>{v.modifiedBy}</td>
                          <td>
                            <button
                              className="btn btn-ghost btn-sm"
                              onClick={() => runScan(v)}
                              aria-label={`Scan version ${v.version}`}
                            >
                              Scan
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {scan && (
                    <div className="flow-scan" aria-live="polite">
                      <h3>Scan of v{scan.version}</h3>
                      {scan.error ? (
                        <p className="sec-dim">Couldn&apos;t read the flow: {scan.error}</p>
                      ) : !scan.findings ? (
                        <p className="sec-dim">Scanning…</p>
                      ) : scan.findings.length === 0 ? (
                        <p className="sec-dim">No problems found.</p>
                      ) : (
                        <ul className="flow-findings">
                          {scan.findings.map((f, i) => (
                            <li key={i}>
                              <span
                                className={`outcome ${f.severity === 'high' ? 'fail' : f.severity === 'medium' ? 'warn' : ''}`}
                              >
                                {f.severity}
                              </span>{' '}
                              <span className="mono sec-dim">{f.rule}</span> {f.message}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                  <p className="sec-note">
                    Old inactive versions are older than the active version (or the latest one) and
                    aren't active. The latest version is always kept.
                  </p>
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {tab === 'interviews' && (
        <div className="sec-body">
          <div className="tests-toolbar" style={{ padding: '0 0 12px', border: 0 }}>
            <button className="btn btn-ghost btn-sm" onClick={loadInterviews}>
              <Icon name="refresh" size={13} /> Refresh
            </button>
          </div>
          {!interviews ? (
            <div className="tests-empty">Loading…</div>
          ) : interviews.length === 0 ? (
            <div className="tests-empty">No paused or failed interviews.</div>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Interview</th>
                  <th>Status</th>
                  <th>Current element</th>
                  <th>Pause reason</th>
                  <th>Started</th>
                  <th>By</th>
                </tr>
              </thead>
              <tbody>
                {interviews.map(i => (
                  <tr key={i.Id}>
                    <td>{i.InterviewLabel}</td>
                    <td>
                      <span
                        className={`outcome ${/error|fail/i.test(i.InterviewStatus || '') ? 'fail' : ''}`}
                      >
                        {i.InterviewStatus || 'Paused'}
                      </span>
                    </td>
                    <td className="mono">{i.CurrentElement}</td>
                    <td>{i.PauseLabel}</td>
                    <td>{fmtDate(i.CreatedDate)}</td>
                    <td>{i.CreatedBy?.Name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
