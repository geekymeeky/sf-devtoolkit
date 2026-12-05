// Limits: every org limit with usage bars, a trend sampled locally while this panel is
// open, record counts by object, and certificates that expire soon.
import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '../AppContext.jsx';
import { Icon } from '../icons.jsx';
import * as sfClient from '../../lib/sfClient.js';
import * as db from '../../lib/db.js';
import {
  summarizeLimits,
  limitLevel,
  pushSample,
  series,
  sparkPath,
  expiringCertificates,
} from '../../lib/limits.js';

const SAMPLE_MS = 5 * 60 * 1000;
const TRACK = [
  'DailyApiRequests',
  'DailyAsyncApexExecutions',
  'DailyBulkV2QueryJobs',
  'DailyBulkApiBatches',
  'DataStorageMB',
  'FileStorageMB',
  'SingleEmail',
  'HourlyPublishedPlatformEvents',
];

export function LimitsPanel() {
  const { getActiveOrg, toast, navigate } = useApp();
  const [org, setOrg] = useState(null);
  const [tab, setTab] = useState('limits');
  const [rows, setRows] = useState(null);
  const [samples, setSamples] = useState([]);
  const [filter, setFilter] = useState('');
  const [counts, setCounts] = useState(null);
  const [certs, setCerts] = useState(null);
  const [updatedAt, setUpdatedAt] = useState(null);
  const samplesRef = useRef([]);

  const load = async (o = org) => {
    try {
      const limits = await sfClient.getLimits(o);
      setRows(summarizeLimits(limits));
      setUpdatedAt(Date.now());
      const last = samplesRef.current[samplesRef.current.length - 1];
      if (!last || Date.now() - last.t > SAMPLE_MS / 2) {
        samplesRef.current = pushSample(samplesRef.current, limits, { track: TRACK });
        setSamples(samplesRef.current);
        db.kvSet(`limits:${o.id}`, samplesRef.current).catch(() => {});
      }
    } catch (e) {
      setRows([]);
      toast(`Couldn't load limits: ${e.message}`, 'error');
    }
  };

  useEffect(() => {
    let timer;
    getActiveOrg().then(async o => {
      setOrg(o);
      if (!o) return;
      samplesRef.current = (await db.kvGet(`limits:${o.id}`).catch(() => null)) || [];
      setSamples(samplesRef.current);
      load(o);
      timer = setInterval(() => {
        if (document.visibilityState === 'visible') load(o);
      }, SAMPLE_MS);
    });
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadCounts = async () => {
    try {
      setCounts(await sfClient.getRecordCounts(org));
    } catch (e) {
      setCounts([]);
      toast(`Couldn't load record counts: ${e.message}`, 'error');
    }
  };
  const loadCerts = async () => {
    try {
      const { records } = await sfClient.queryAll(
        org,
        'SELECT Id, DeveloperName, MasterLabel, ExpirationDate FROM Certificate ORDER BY ExpirationDate',
        { tooling: true }
      );
      setCerts(records);
    } catch (e) {
      setCerts([]);
      toast(`Couldn't load certificates: ${e.message}`, 'error');
    }
  };

  if (!org)
    return (
      <div className="empty-state">
        <h3>No org connected</h3>
        <p>Connect an org to see its limits.</p>
        <button className="btn btn-primary" onClick={() => navigate('orgs')}>
          Connect an org
        </button>
      </div>
    );

  const q = filter.toLowerCase();
  const visible = (rows || []).filter(r => `${r.label} ${r.name}`.toLowerCase().includes(q));
  const expiring = certs ? expiringCertificates(certs) : null;
  const tabBtn = (id, label, onFirst) => (
    <button
      role="tab"
      aria-selected={tab === id}
      className={tab === id ? 'on' : ''}
      onClick={() => {
        setTab(id);
        onFirst?.();
      }}
    >
      {label}
    </button>
  );

  return (
    <div className="sec-panel limits-panel">
      <div className="sec-head">
        <h2>Limits</h2>
        <div className="segmented" role="tablist" aria-label="View">
          {tabBtn('limits', 'Org limits')}
          {tabBtn('counts', 'Record counts', () => !counts && loadCounts())}
          {tabBtn('certs', 'Certificates', () => !certs && loadCerts())}
        </div>
        {updatedAt && tab === 'limits' && (
          <span className="sec-dim">Updated {new Date(updatedAt).toLocaleTimeString()}</span>
        )}
      </div>

      {tab === 'limits' && (
        <div className="sec-body">
          <div className="tests-toolbar" style={{ padding: '0 0 12px', border: 0 }}>
            <input
              className="input"
              placeholder="Filter limits…"
              aria-label="Filter limits"
              value={filter}
              onChange={e => setFilter(e.target.value)}
              style={{ maxWidth: 260 }}
            />
            <button className="btn btn-ghost btn-sm" onClick={() => load()}>
              <Icon name="refresh" size={13} /> Refresh
            </button>
            <span className="sec-dim">
              Trends are sampled every 5 minutes while this page is open and kept only in this
              browser.
            </span>
          </div>
          {!rows ? (
            <div className="tests-empty">Loading…</div>
          ) : (
            <table className="table limits-table">
              <thead>
                <tr>
                  <th>Limit</th>
                  <th>Used</th>
                  <th style={{ width: '30%' }}>Usage</th>
                  <th>Trend</th>
                </tr>
              </thead>
              <tbody>
                {visible.map(r => {
                  const pts = series(samples, r.name);
                  return (
                    <tr key={r.name}>
                      <td title={r.name}>{r.label}</td>
                      <td className="mono">
                        {r.used.toLocaleString()} / {r.max.toLocaleString()}
                      </td>
                      <td>
                        <div
                          className={`limit-bar ${limitLevel(r.pct)}`}
                          role="meter"
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={r.pct}
                          aria-label={`${r.label} ${r.pct}%`}
                        >
                          <span style={{ width: `${Math.min(100, r.pct)}%` }} />
                        </div>
                        <span className="sec-dim">{r.pct}%</span>
                      </td>
                      <td>
                        {pts.length > 1 ? (
                          <svg className="limit-spark" width="120" height="24" aria-hidden="true">
                            <path d={sparkPath(pts, 120, 24, r.max)} />
                          </svg>
                        ) : (
                          <span className="sec-dim">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}

      {tab === 'counts' && (
        <div className="sec-body">
          {!counts ? (
            <div className="tests-empty">Loading…</div>
          ) : counts.length === 0 ? (
            <div className="tests-empty">No record counts returned.</div>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Object</th>
                  <th>Records</th>
                </tr>
              </thead>
              <tbody>
                {counts.map(c => (
                  <tr key={c.name}>
                    <td className="mono">{c.name}</td>
                    <td className="mono">{c.count.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="sec-note">
            Salesforce updates these counts about once a day, so they can lag behind.
          </p>
        </div>
      )}

      {tab === 'certs' && (
        <div className="sec-body">
          {!certs ? (
            <div className="tests-empty">Loading…</div>
          ) : (
            <>
              {expiring.length > 0 && (
                <div className="limits-warn" role="alert">
                  {expiring.length} certificate{expiring.length === 1 ? '' : 's'} expired or
                  expiring within 60 days.
                </div>
              )}
              <table className="table">
                <thead>
                  <tr>
                    <th>Certificate</th>
                    <th>Expires</th>
                    <th>Days left</th>
                  </tr>
                </thead>
                <tbody>
                  {expiringCertificates(certs, { days: 36500 }).map(c => (
                    <tr key={c.Id}>
                      <td>
                        {c.MasterLabel} <span className="sec-dim mono">{c.DeveloperName}</span>
                      </td>
                      <td>{new Date(c.ExpirationDate).toLocaleDateString()}</td>
                      <td>
                        <span
                          className={`outcome ${c.daysLeft < 0 ? 'fail' : c.daysLeft < 60 ? 'warn' : 'pass'}`}
                        >
                          {c.daysLeft < 0 ? 'Expired' : c.daysLeft}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>
      )}
    </div>
  );
}
