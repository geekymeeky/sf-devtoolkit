// src/app/panels/ChangesPanel.jsx
// Local log of every data-changing request DevToolkit sent, with undo for record
// updates. Nothing here leaves the browser.
import React, { useEffect, useState } from 'react';
import { useApp } from '../AppContext.jsx';
import * as storage from '../../lib/storage.js';
import * as sfClient from '../../lib/sfClient.js';
import * as exportUtils from '../../lib/exportUtils.js';
import { Icon, EnvBadge } from '../icons.jsx';

const fmtTime = ts => {
  const d = new Date(ts);
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};

function describeEntry(e) {
  if (e.summary) return e.summary;
  if (e.kind === 'update')
    return `Updated ${e.changes?.length || 0} ${e.objectName || ''} record(s)`;
  if (e.kind === 'delete') return `Deleted ${e.ids?.length || 0} record(s)`;
  if (e.kind === 'undo') return `Undo: restored ${e.changes?.length || 0} record(s)`;
  if (e.kind === 'import') return `Bulk ${e.operation || 'import'} into ${e.objectName || ''}`;
  if (e.kind === 'deploy') return `Metadata deploy${e.checkOnly ? ' (validate only)' : ''}`;
  if (/executeAnonymous/i.test(e.path)) return 'Executed anonymous Apex';
  return `${e.method} ${e.path.replace(/^\/services\/data\/v[\d.]+/, '')}`;
}

export function ChangesPanel() {
  const { toast, getActiveOrg, confirmWrite } = useApp();
  const [entries, setEntries] = useState(null);
  const [scope, setScope] = useState('org'); // 'org' | 'all'
  const [org, setOrg] = useState(null);
  const [open, setOpen] = useState(null);
  const [busy, setBusy] = useState(null);

  const load = async (o = org, sc = scope) => {
    const list = await storage.getAudit({
      filter: sc === 'org' && o ? e => e.orgId === o.id : undefined,
    });
    setEntries(list);
  };

  useEffect(() => {
    getActiveOrg().then(o => {
      setOrg(o);
      load(o, scope);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const undo = async entry => {
    const orgs = await storage.getOrgs();
    const target = orgs[entry.orgId];
    if (!target) return toast('That org is no longer connected.', 'error');
    const changes = (entry.changes || [])
      .filter(c => c.before)
      .map(c => ({ id: c.id, fields: c.before, before: c.after }));
    if (!changes.length) return toast('Nothing to undo for this entry.');
    const ok = await confirmWrite({
      org: target,
      title: 'Undo these changes?',
      summary: `Restore the previous values of ${changes.length} ${entry.objectName} record(s). Any edits made since then to the same fields will be overwritten.`,
      actionLabel: 'Restore values',
      always: true,
    });
    if (!ok) return;
    setBusy(entry.id);
    try {
      const results = await sfClient.updateRecords(target, entry.objectName, changes, {
        audit: { kind: 'undo', undoOf: entry.id },
      });
      const failed = results.filter(r => !r.success);
      await storage.updateAuditEntry({ ...entry, undoneAt: Date.now(), undoFailed: failed.length });
      toast(
        failed.length
          ? `Restored ${results.length - failed.length}, ${failed.length} failed: ${failed[0].error}`
          : `Restored ${results.length} record(s).`,
        failed.length ? 'warning' : 'success'
      );
      await load();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const exportLog = () =>
    exportUtils.downloadBlob(
      JSON.stringify(entries, null, 2),
      `devtoolkit-change-log-${new Date().toISOString().slice(0, 10)}.json`,
      'application/json'
    );

  const clearLog = async () => {
    if (
      !confirm(
        'Delete the local change log? This only clears DevToolkit’s record, not Salesforce data.'
      )
    )
      return;
    await storage.clearAudit();
    await load();
  };

  return (
    <div className="changes-panel">
      <div className="panel-head">
        <div>
          <h2 style={{ margin: 0 }}>Change log</h2>
          <div className="section-desc">
            Every create, update and delete DevToolkit sent, stored only in this browser. Record
            updates can be undone.
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <div className="segmented">
            <button
              className={scope === 'org' ? 'on' : ''}
              onClick={() => {
                setScope('org');
                load(org, 'org');
              }}
            >
              This org
            </button>
            <button
              className={scope === 'all' ? 'on' : ''}
              onClick={() => {
                setScope('all');
                load(org, 'all');
              }}
            >
              All orgs
            </button>
          </div>
          <button className="btn btn-sm" onClick={exportLog} disabled={!entries?.length}>
            <Icon name="download" size={13} /> Export
          </button>
          <button className="btn btn-sm btn-ghost" onClick={clearLog} disabled={!entries?.length}>
            Clear
          </button>
        </div>
      </div>

      {entries === null && <div className="empty-state">Loading…</div>}
      {entries?.length === 0 && (
        <div className="empty-state">
          <p>No changes recorded{scope === 'org' && org ? ` for ${org.label}` : ''} yet.</p>
        </div>
      )}

      {entries?.length > 0 && (
        <table className="results-table changes-table">
          <thead>
            <tr>
              <th style={{ width: 160 }}>When</th>
              {scope === 'all' && <th>Org</th>}
              <th>Change</th>
              <th style={{ width: 90 }}>Result</th>
              <th style={{ width: 120 }} />
            </tr>
          </thead>
          <tbody>
            {entries.map(e => (
              <React.Fragment key={e.id}>
                <tr
                  onClick={() => setOpen(open === e.id ? null : e.id)}
                  style={{ cursor: 'pointer' }}
                >
                  <td className="mono">{fmtTime(e.ts)}</td>
                  {scope === 'all' && (
                    <td>
                      <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                        <EnvBadge env={e.env} compact /> {e.orgLabel}
                      </span>
                    </td>
                  )}
                  <td>
                    {describeEntry(e)}
                    {e.undoneAt && (
                      <span className="pill" style={{ marginLeft: 8 }}>
                        undone
                      </span>
                    )}
                  </td>
                  <td>
                    {e.ok ? (
                      <span style={{ color: 'var(--success)' }}>OK</span>
                    ) : (
                      <span style={{ color: 'var(--danger)' }} title={e.error}>
                        Failed
                      </span>
                    )}
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    {e.kind === 'update' && e.ok && !e.undoneAt && (
                      <button
                        className="btn btn-sm"
                        disabled={busy === e.id}
                        onClick={ev => {
                          ev.stopPropagation();
                          undo(e);
                        }}
                      >
                        {busy === e.id ? 'Restoring…' : 'Undo'}
                      </button>
                    )}
                  </td>
                </tr>
                {open === e.id && (
                  <tr>
                    <td colSpan={scope === 'all' ? 5 : 4}>
                      {e.error && (
                        <div style={{ color: 'var(--danger)', marginBottom: 6 }}>{e.error}</div>
                      )}
                      {e.kind === 'delete' && (
                        <div className="section-desc" style={{ marginBottom: 6 }}>
                          Deleted records stay in the org’s Recycle Bin for 15 days.
                        </div>
                      )}
                      <pre className="mono change-detail">
                        {JSON.stringify(
                          e.changes || e.deleted || e.ids || e.body || { path: e.path },
                          null,
                          2
                        )}
                      </pre>
                    </td>
                  </tr>
                )}
              </React.Fragment>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
