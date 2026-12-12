import React, { useState, useEffect } from 'react';
import { useApp } from '../AppContext.jsx';
import * as storage from '../../lib/storage.js';
import { setPendingQuery } from './QueryPanel.jsx';

function timeAgo(ts) {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return new Date(ts).toLocaleDateString();
}

export function SavedPanel() {
  const { toast, navigate, refreshOrgSwitcher } = useApp();
  const [activeTab, setActiveTab] = useState('saved'); // 'saved' or 'history'
  const [orgs, setOrgs] = useState({});
  const [savedQueries, setSavedQueries] = useState([]);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);

  const loadData = async () => {
    setLoading(true);
    setOrgs(await storage.getOrgs());
    const allSaved = await storage.getSavedQueries();
    setSavedQueries(Object.values(allSaved).sort((a, b) => b.updatedAt - a.updatedAt));
    setHistory(await storage.getHistory());
    setLoading(false);
  };

  useEffect(() => {
    loadData();
  }, []);

  const orgLabel = orgId => orgs[orgId]?.label || 'Unknown org';

  const handleRun = async (orgId, soql) => {
    if (orgId && orgs[orgId]) await storage.setActiveOrgId(orgId);
    await refreshOrgSwitcher();
    setPendingQuery(soql, { run: true });
    navigate('query');
  };

  const handleDeleteSaved = async id => {
    await storage.deleteSavedQuery(id);
    toast('Saved query deleted.');
    await loadData();
  };

  const handleClearHistory = async () => {
    await storage.clearHistory();
    await loadData();
  };

  const handleCopy = async soql => {
    await navigator.clipboard.writeText(soql);
    toast('SOQL copied to clipboard.');
  };

  return (
    <>
      <div className="panel-header">
        <div>
          <h1 className="panel-title">Saved &amp; History</h1>
          <div className="panel-subtitle">
            Saved queries and run history live only in this browser.
          </div>
        </div>
      </div>

      <div className="tab-row">
        <button
          className={`tab-btn ${activeTab === 'saved' ? 'active' : ''}`}
          onClick={() => setActiveTab('saved')}
        >
          Saved queries
        </button>
        <button
          className={`tab-btn ${activeTab === 'history' ? 'active' : ''}`}
          onClick={() => setActiveTab('history')}
        >
          History
        </button>
      </div>

      <div>
        {loading ? (
          <div style={{ padding: '24px' }}>Loading...</div>
        ) : activeTab === 'saved' ? (
          savedQueries.length === 0 ? (
            <div className="empty-state">
              <h3>No saved queries yet</h3>
              <p>Run something in the Query workbench and hit "Save query" to keep it here.</p>
            </div>
          ) : (
            savedQueries.map(q => (
              <div key={q.id} className="query-card">
                <div className="query-card-main">
                  <div className="query-card-title">{q.name}</div>
                  <pre className="query-card-soql">{q.soql}</pre>
                  <div className="query-card-tags">
                    {(q.tags || []).map(t => (
                      <span key={t} className="pill">
                        {t}
                      </span>
                    ))}
                  </div>
                  <div className="query-card-meta">
                    {orgLabel(q.orgId)} · saved {timeAgo(q.createdAt)}
                  </div>
                </div>
                <div className="query-card-actions">
                  <button
                    className="btn btn-sm btn-primary"
                    onClick={() => handleRun(q.orgId, q.soql)}
                  >
                    Run →
                  </button>
                  <button className="btn btn-sm btn-ghost" onClick={() => handleCopy(q.soql)}>
                    Copy
                  </button>
                  <button className="btn btn-sm btn-danger" onClick={() => handleDeleteSaved(q.id)}>
                    Delete
                  </button>
                </div>
              </div>
            ))
          )
        ) : history.length === 0 ? (
          <div className="empty-state">
            <h3>No history yet</h3>
            <p>Every query you run shows up here, newest first.</p>
          </div>
        ) : (
          <>
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '10px' }}>
              <button className="btn btn-sm btn-ghost" onClick={handleClearHistory}>
                Clear history
              </button>
            </div>
            {history.map((h, i) => (
              <div key={i} className="query-card">
                <div className="query-card-main">
                  <pre className="query-card-soql">{h.soql}</pre>
                  <div className="query-card-tags">
                    {h.success ? (
                      <span
                        className="pill"
                        style={{
                          color: 'var(--success)',
                          borderColor: 'var(--success)',
                          background: 'transparent',
                        }}
                      >
                        {h.rowCount.toLocaleString()} rows · {h.durationMs}ms
                      </span>
                    ) : (
                      <span
                        className="pill"
                        style={{
                          color: 'var(--danger)',
                          borderColor: 'var(--danger-bg)',
                          background: 'var(--danger-bg)',
                        }}
                      >
                        failed
                      </span>
                    )}
                  </div>
                  <div className="query-card-meta">
                    {orgLabel(h.orgId)} · {timeAgo(h.ranAt)}
                    {h.error ? ` · ${h.error}` : ''}
                  </div>
                </div>
                <div className="query-card-actions">
                  <button
                    className="btn btn-sm btn-primary"
                    onClick={() => handleRun(h.orgId, h.soql)}
                  >
                    Run again →
                  </button>
                </div>
              </div>
            ))}
          </>
        )}
      </div>
    </>
  );
}
