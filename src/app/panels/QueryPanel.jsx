// Query workbench: tabs, sidebar (saved queries, history) and per-org drafts.
import React, { useState, useEffect } from 'react';
import { useApp } from '../AppContext.jsx';
import * as storage from '../../lib/storage.js';
import * as sfClient from '../../lib/sfClient.js';
import { Icon } from '../icons.jsx';
import { QueryTabContent } from './query/QueryTabContent.jsx';
import {
  gridPrefs,
  DEFAULT_QUERY,
  CACHE_TTL_MS,
  takePendingQuery,
  tabSession,
  localCache,
  extractObjectName,
} from './query/shared.js';

export function QueryPanel() {
  useEffect(() => {
    storage.getSettings().then(st => {
      gridPrefs.dateDisplay = st.dateDisplay || 'local';
    });
  }, []);
  const { toast, navigate, getActiveOrg } = useApp();
  const [org, setOrg] = useState(null);
  const [loading, setLoading] = useState(true);

  // Layout State
  const [sidebarVisible, setSidebarVisible] = useState(
    () => localStorage.getItem('sf_query_sidebar') === 'true'
  );
  const [savedQueriesOpen, setSavedQueriesOpen] = useState(
    () => localStorage.getItem('sf_query_saved_open') !== 'false'
  );
  const [historyOpen, setHistoryOpen] = useState(
    () => localStorage.getItem('sf_query_history_open') === 'true'
  );
  const [activeMenu, setActiveMenu] = useState(null);

  useEffect(() => {
    localStorage.setItem('sf_query_sidebar', sidebarVisible);
  }, [sidebarVisible]);

  useEffect(() => {
    localStorage.setItem('sf_query_saved_open', savedQueriesOpen);
  }, [savedQueriesOpen]);

  useEffect(() => {
    localStorage.setItem('sf_query_history_open', historyOpen);
  }, [historyOpen]);

  useEffect(() => {
    loadSidebarData(org);
  }, [org]);

  // Data
  const [savedQueries, setSavedQueries] = useState([]);
  const [historyQueries, setHistoryQueries] = useState([]);

  // Tabs State
  const [tabs, setTabs] = useState([]);
  const [activeTabId, setActiveTabId] = useState(null);
  const [editingTabId, setEditingTabId] = useState(null);

  const loadSidebarData = async currentOrg => {
    if (!currentOrg) return;
    let allSaved = await storage.getSavedQueries();
    let orgSaved = Object.values(allSaved).filter(q => q.orgId === currentOrg.id);

    // Phase 2: Seed Data
    if (orgSaved.length === 0) {
      await storage.saveSavedQuery({
        id: crypto.randomUUID(),
        orgId: currentOrg.id,
        name: 'Recent Apex Errors',
        soql: "SELECT Id, LogLength, Status, StartTime, LogUser.Name\nFROM ApexLog\nWHERE Status != 'Success'\nORDER BY StartTime DESC\nLIMIT 10",
      });
      await storage.saveSavedQuery({
        id: crypto.randomUUID(),
        orgId: currentOrg.id,
        name: 'Find Active Users',
        soql: 'SELECT Id, Name, Email, Profile.Name, IsActive\nFROM User\nWHERE IsActive = true\nLIMIT 50',
      });
      await storage.saveSavedQuery({
        id: crypto.randomUUID(),
        orgId: currentOrg.id,
        name: 'Recent Accounts',
        soql: 'SELECT Id, Name, Industry, CreatedDate\nFROM Account\nORDER BY CreatedDate DESC\nLIMIT 20',
      });

      allSaved = await storage.getSavedQueries();
      orgSaved = Object.values(allSaved).filter(q => q.orgId === currentOrg.id);
    }

    setSavedQueries(orgSaved);
    const allHistory = await storage.getHistory();
    setHistoryQueries(allHistory.filter(q => q.orgId === currentOrg.id).slice(0, 50));
  };

  useEffect(() => {
    const init = async () => {
      setLoading(true);
      const activeOrg = await getActiveOrg();
      setOrg(activeOrg);
      if (activeOrg) {
        // Hydrate local cache (module-level, so reset it when the org changes).
        if (localCache.orgId !== activeOrg.id) {
          localCache.orgId = activeOrg.id;
          localCache.global = null;
          localCache.sobjects = {};
        }
        const persisted = await storage.getMetadataCache(activeOrg.id);
        if (persisted.global && Date.now() - persisted.global.fetchedAt < CACHE_TTL_MS) {
          localCache.global = persisted.global.data.sobjects.map(o => ({
            name: o.name,
            label: o.label,
            keyPrefix: o.keyPrefix,
          }));
        }

        const ensureGlobalDescribe = async () => {
          if (localCache.global) return;
          try {
            const data = await sfClient.describeGlobal(activeOrg);
            await storage.setGlobalDescribeCache(activeOrg.id, data);
            localCache.global = data.sobjects.map(o => ({
              name: o.name,
              label: o.label,
              keyPrefix: o.keyPrefix,
            }));
          } catch {}
        };
        ensureGlobalDescribe();

        await loadSidebarData(activeOrg);

        // Tabs you had open before visiting another section come back as they were.
        // A query handed over (palette, Saved, a Salesforce page…) opens next to them.
        let open;
        let activeId;
        if (tabSession.orgId === activeOrg.id && tabSession.tabs?.length) {
          open = tabSession.tabs;
          activeId = tabSession.activeTabId;
        } else {
          const draft = (await storage.getDraftQuery(activeOrg.id)) ?? '';
          const first = createTab(draft.trim() ? draft : DEFAULT_QUERY);
          open = [first];
          activeId = first.id;
        }
        const handoff = takePendingQuery();
        if (handoff?.soql) {
          const t = handoffTab(handoff);
          // A starter handed over on first run replaces the untouched default tab.
          const untouched =
            open.length === 1 && open[0].soql === DEFAULT_QUERY && !open[0].state.lastSoql;
          open = untouched ? [t] : [...open, t];
          activeId = t.id;
        }
        setTabs(open);
        setActiveTabId(activeId);
      }
      setLoading(false);
    };
    init();
  }, []);

  useEffect(() => {
    // Only auto-save draft if there is exactly 1 tab
    if (org && tabs.length === 1 && activeTabId) {
      storage.setDraftQuery(org.id, tabs[0].soql);
    }
  }, [tabs, activeTabId, org]);

  const createTab = (initialSoql = '') => {
    return {
      id: crypto.randomUUID(),
      name: `Query`, // Auto-naming will happen on run
      soql: initialSoql,
      state: {
        records: [],
        nextRecordsUrl: null,
        totalSize: 0,
        lastSoql: '',
        sortCol: null,
        sortDir: 1,
        error: null,
        durationMs: null,
        pendingEdits: {},
        pendingDeletes: new Set(),
        rowErrors: {},
        tooling: false,
        includeDeleted: false,
        bulkMode: false,
        bulkStatus: null,
        explainData: null,
        selectedRowId: null,
        inspectedRowId: null,
      },
    };
  };

  const handleAddTab = (soql = '', name = 'Query', { run = false } = {}) => {
    const t = createTab(soql);
    t.name = name;
    t.autoRun = run;
    setTabs(prev => [...prev, t]);
    setActiveTabId(t.id);
  };

  /** A tab for a query handed over from elsewhere, named after its object. */
  const handoffTab = ({ soql, run, name }) => {
    const t = createTab(soql);
    t.name = name || extractObjectName(soql) || 'Query';
    t.autoRun = !!run;
    return t;
  };

  // Remember the open tabs (and their results) for when you come back from another section.
  useEffect(() => {
    if (!org || !tabs.length) return;
    tabSession.orgId = org.id;
    tabSession.tabs = tabs;
    tabSession.activeTabId = activeTabId;
  }, [tabs, activeTabId, org]);

  // Queries handed over while the panel is open (palette, logs) open in a new tab.
  useEffect(() => {
    const onOpen = e => {
      const t = handoffTab(typeof e.detail === 'string' ? { soql: e.detail } : e.detail || {});
      setTabs(prev => [...prev, t]);
      setActiveTabId(t.id);
    };
    window.addEventListener('dtk:open-query', onOpen);
    return () => window.removeEventListener('dtk:open-query', onOpen);
  }, []);

  const handleCloseTab = (id, e) => {
    e.stopPropagation();
    setTabs(prev => {
      const remaining = prev.filter(x => x.id !== id);
      if (remaining.length === 0) {
        const t = createTab(DEFAULT_QUERY);
        setActiveTabId(t.id);
        return [t];
      }
      if (id === activeTabId) {
        setActiveTabId(remaining[remaining.length - 1].id);
      }
      return remaining;
    });
  };

  const updateTab = (id, newProps) => {
    setTabs(prev => prev.map(t => (t.id === id ? { ...t, ...newProps } : t)));
  };

  const updateTabState = (id, newStateProps) => {
    setTabs(prev =>
      prev.map(t => (t.id === id ? { ...t, state: { ...t.state, ...newStateProps } } : t))
    );
  };

  if (loading) return <div style={{ padding: '24px' }}>Loading...</div>;

  if (!org) {
    return (
      <div className="empty-state">
        <h3>No org connected</h3>
        <p>
          Connect a Salesforce org to start querying. Your credentials stay on this device — nothing
          is sent anywhere but Salesforce.
        </p>
        <button
          className="btn btn-primary"
          style={{ marginTop: '8px' }}
          onClick={() => navigate('orgs')}
        >
          Connect an org
        </button>
      </div>
    );
  }

  const activeTab = tabs.find(t => t.id === activeTabId);

  return (
    <div className="query-workspace-split">
      <div
        className="query-workspace-sidebar"
        style={{ display: sidebarVisible ? 'flex' : 'none' }}
      >
        <div
          className="sidebar-header"
          style={{ cursor: 'pointer', userSelect: 'none' }}
          onClick={() => setSavedQueriesOpen(!savedQueriesOpen)}
        >
          <Icon name={savedQueriesOpen ? 'chevronDown' : 'chevronRight'} size={12} /> Saved queries
        </div>
        <div
          className="sidebar-content"
          style={{
            display: savedQueriesOpen ? 'block' : 'none',
            flex: '0 0 auto',
            maxHeight: '40%',
          }}
        >
          {savedQueries.map(sq => (
            <div
              key={sq.id}
              className="sidebar-item"
              title={sq.soql}
              onDoubleClick={() => handleAddTab(sq.soql, sq.name)}
            >
              {sq.name}
            </div>
          ))}
        </div>

        <div
          className="sidebar-header"
          style={{ cursor: 'pointer', userSelect: 'none' }}
          onClick={() => setHistoryOpen(!historyOpen)}
        >
          <Icon name={historyOpen ? 'chevronDown' : 'chevronRight'} size={12} /> History
        </div>
        <div className="sidebar-content" style={{ display: historyOpen ? 'block' : 'none' }}>
          {historyQueries.length === 0 ? (
            <div className="sidebar-item-sub" style={{ padding: '10px 16px' }}>
              No query history yet
            </div>
          ) : (
            historyQueries.map(hq => (
              <div
                key={hq.id}
                className="sidebar-item"
                title={hq.soql}
                onDoubleClick={() => handleAddTab(hq.soql)}
              >
                <div>{hq.soql.replace(/\s+/g, ' ').substring(0, 40) + '...'}</div>
                <div className="sidebar-item-sub">{new Date(hq.ranAt).toLocaleString()}</div>
              </div>
            ))
          )}
        </div>
      </div>

      <div className="query-workspace-main">
        <div className="query-tabs-bar">
          <div
            className="query-tab-add"
            style={{ marginRight: '4px', borderRight: '1px solid var(--border)' }}
            title="Toggle Sidebar"
            onClick={() => setSidebarVisible(!sidebarVisible)}
          >
            ◨
          </div>
          {tabs.map(t => {
            const isUnsaved =
              Object.keys(t.state.pendingEdits).length > 0 || t.state.pendingDeletes.size > 0;
            const objName = extractObjectName(t.soql);
            const isAutoNamed = t.name === 'Query' || t.name.startsWith('Query ');
            const displayTitle = objName && isAutoNamed ? objName : t.name;

            return (
              <div
                key={t.id}
                className={`query-tab ${t.id === activeTabId ? 'active' : ''}`}
                onClick={() => setActiveTabId(t.id)}
                onDoubleClick={() => setEditingTabId(t.id)}
              >
                <div className="query-tab-title">
                  {isUnsaved && (
                    <span style={{ color: 'var(--accent)', marginRight: '4px' }}>●</span>
                  )}
                  {editingTabId === t.id ? (
                    <input
                      autoFocus
                      type="text"
                      defaultValue={displayTitle}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: 'inherit',
                        width: '100px',
                        fontSize: 'inherit',
                        outline: 'none',
                        fontFamily: 'inherit',
                      }}
                      onKeyDown={e => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          const newName = e.target.value.trim();
                          if (newName) {
                            setTabs(
                              tabs.map(tab => (tab.id === t.id ? { ...tab, name: newName } : tab))
                            );
                          }
                          setEditingTabId(null);
                        }
                        if (e.key === 'Escape') setEditingTabId(null);
                      }}
                      onBlur={e => {
                        const newName = e.target.value.trim();
                        if (newName) {
                          setTabs(
                            tabs.map(tab => (tab.id === t.id ? { ...tab, name: newName } : tab))
                          );
                        }
                        setEditingTabId(null);
                      }}
                    />
                  ) : (
                    displayTitle
                  )}
                </div>
                <div className="query-tab-close" onClick={e => handleCloseTab(t.id, e)}>
                  ✕
                </div>
              </div>
            );
          })}
          <div className="query-tab-add" onClick={() => handleAddTab()}>
            +
          </div>
        </div>

        <div
          className="query-tab-content"
          style={{ display: 'flex', height: 'calc(100% - 40px)', overflow: 'hidden' }}
        >
          {activeTab && (
            <QueryTabContent
              key={activeTab.id}
              tab={activeTab}
              org={org}
              updateTab={props => updateTab(activeTab.id, props)}
              updateTabState={props => updateTabState(activeTab.id, props)}
              handleAddTab={handleAddTab}
              loadSidebarData={() => loadSidebarData(org)}
            />
          )}
        </div>
      </div>
    </div>
  );
}

export { setPendingQuery } from './query/shared.js';
