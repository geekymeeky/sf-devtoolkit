import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useApp } from '../AppContext.jsx';
import * as storage from '../../lib/storage.js';
import * as sfClient from '../../lib/sfClient.js';
import * as ac from '../../lib/soqlAutocomplete.js';
import * as exportUtils from '../../lib/exportUtils.js';
import { inferSchemaFromJson, generateApexFromSchema } from '../../lib/apexGenerator.js';
import { Icon } from '../icons.jsx';

// Grid display preferences (from Settings → Appearance). Read on panel mount.
const gridPrefs = { dateDisplay: 'local' };
const SF_DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:?\d{2})$/;
const pad2 = n => String(n).padStart(2, '0');
/** "2026-11-25T17:48:11.000+0000" -> "2026-11-25 17:48:11" in the viewer's local time. */
function formatDateTime(v) {
  const d = new Date(String(v).replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
  if (isNaN(d)) return String(v);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

const DEFAULT_QUERY = '';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

function formatSoql(query) {
  if (!query) return '';
  let strings = [];
  let masked = query.replace(/'[^']*'/g, match => {
    strings.push(match);
    return `__STR_${strings.length - 1}__`;
  });
  let out = masked.replace(/\s+/g, ' ');
  const keywords =
    /\b(select|from|where|and|or|order by|group by|limit|offset|with|nulls last|nulls first|asc|desc|like|in|not|having|for update|for view|for reference)\b/gi;
  out = out.replace(keywords, match => match.toUpperCase());
  out = out.replace(/\b(FROM|WHERE|ORDER BY|GROUP BY|LIMIT|OFFSET|HAVING|WITH)\b/g, '\n$1');
  out = out.replace(/\b(AND|OR)\b/g, '\n  $1');
  out = out.replace(/,/g, ', ');
  out = out.replace(/  +/g, ' ');
  out = out.replace(/\( /g, '(').replace(/ \)/g, ')');
  let lines = out.split('\n');
  let indent = 0;
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].trim();
    if (!line) continue;
    let opens = (line.match(/\(/g) || []).length;
    let closes = (line.match(/\)/g) || []).length;
    if (line.startsWith(')')) {
      indent = Math.max(0, indent - 1);
    }
    lines[i] = '  '.repeat(indent) + line;
    if (opens > closes) {
      indent += opens - closes;
    } else if (closes > opens && !line.startsWith(')')) {
      indent = Math.max(0, indent - (closes - opens));
    }
  }
  let formatted = lines.join('\n');
  strings.forEach((str, i) => {
    formatted = formatted.replace(`__STR_${i}__`, str);
  });
  return formatted.trim();
}

let pendingQuery = null;
export function setPendingQuery(soql) {
  pendingQuery = soql;
}

// ---------- Caret pixel position inside a <textarea> ----------
const MIRROR_PROPS = [
  'boxSizing',
  'width',
  'height',
  'overflowX',
  'overflowY',
  'borderTopWidth',
  'borderRightWidth',
  'borderBottomWidth',
  'borderLeftWidth',
  'borderStyle',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'fontStyle',
  'fontVariant',
  'fontWeight',
  'fontSize',
  'lineHeight',
  'fontFamily',
  'textAlign',
  'textTransform',
  'textIndent',
  'letterSpacing',
  'wordSpacing',
  'tabSize',
  'whiteSpace',
  'wordWrap',
];
function getCaretCoords(textarea, position) {
  const div = document.createElement('div');
  const computed = getComputedStyle(textarea);
  MIRROR_PROPS.forEach(p => (div.style[p] = computed[p]));
  div.style.position = 'absolute';
  div.style.visibility = 'hidden';
  div.style.whiteSpace = 'pre-wrap';
  div.style.wordWrap = 'break-word';
  div.style.left = '-9999px';
  div.style.top = '0';
  document.body.appendChild(div);
  div.textContent = textarea.value.substring(0, position);
  const span = document.createElement('span');
  span.textContent = textarea.value.substring(position) || '.';
  div.appendChild(span);
  const coords = {
    top: span.offsetTop - textarea.scrollTop,
    left: span.offsetLeft - textarea.scrollLeft,
  };
  document.body.removeChild(div);
  return coords;
}

function escapeHtmlLocal(s) {
  return String(s ?? '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
}

function exportFilenameBase(soql, org) {
  const m = soql.match(/\bFROM\s+([A-Za-z_][A-Za-z0-9_]*)/i);
  const obj = m ? m[1] : 'query';
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  return `${org.label.replace(/[^a-z0-9]+/gi, '_')}_${obj}_${stamp}`;
}

function Modal({ children, onClose }) {
  return (
    <div
      className="modal-backdrop"
      onClick={e => {
        if (e.target.className === 'modal-backdrop') onClose();
      }}
    >
      <div className="modal-card">{children}</div>
    </div>
  );
}

// --- Local Cache ---
const localCache = { global: null, sobjects: {} };

function extractObjectName(soql) {
  if (!soql) return null;
  const match = soql.match(/\bfrom\s+([a-z0-9_]+)\b/i);
  return match ? match[1] : null;
}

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
        // Hydrate local cache
        const persisted = await storage.getMetadataCache(activeOrg.id);
        if (persisted.global && Date.now() - persisted.global.fetchedAt < CACHE_TTL_MS) {
          localCache.global = persisted.global.data.sobjects.map(o => ({
            name: o.name,
            label: o.label,
            keyPrefix: o.keyPrefix,
          }));
        }
        for (const [name, entry] of Object.entries(persisted.sobjects || {})) {
          if (Date.now() - entry.fetchedAt < CACHE_TTL_MS) localCache.sobjects[name] = entry.data;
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

        const draft = pendingQuery ?? (await storage.getDraftQuery(activeOrg.id)) ?? '';
        pendingQuery = null;

        const initialTab = createTab(draft.trim() ? draft : DEFAULT_QUERY);
        setTabs([initialTab]);
        setActiveTabId(initialTab.id);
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

  const handleAddTab = (soql = '', name = 'Query') => {
    const t = createTab(soql);
    t.name = name;
    setTabs(prev => [...prev, t]);
    setActiveTabId(t.id);
  };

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

// ---------------- Query Tab Content Component ----------------
function QueryTabContent({ tab, org, updateTab, updateTabState, handleAddTab, loadSidebarData }) {
  const { toast } = useApp();
  const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;
  const cmdKey = isMac ? '⌘' : 'Ctrl';

  const [running, setRunning] = useState(false);
  const textareaRef = useRef(null);
  const [savingModal, setSavingModal] = useState(false);
  const [diffModalOpen, setDiffModalOpen] = useState(false);
  const [shortcutsModalOpen, setShortcutsModalOpen] = useState(false);
  const [gridFilter, setGridFilter] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [suggestVisible, setSuggestVisible] = useState(false);
  const [suggestIndex, setSuggestIndex] = useState(-1);
  const [suggestPos, setSuggestPos] = useState({ top: 0, left: 0 });
  const [activeMenu, setActiveMenu] = useState(null); // 'export', 'settings', 'more'
  const [editorHeight, setEditorHeight] = useState(160);

  const hasPendingChanges =
    Object.keys(tab.state.pendingEdits).length > 0 || tab.state.pendingDeletes.size > 0;
  const pendingEditsCount = Object.keys(tab.state.pendingEdits).length;
  const pendingDeletesCount = tab.state.pendingDeletes.size;

  // Describe helpers
  const ensureSObjectDescribe = async name => {
    if (!name || localCache.sobjects[name]) return localCache.sobjects[name] || null;
    try {
      const data = await sfClient.describeSObject(org, name);
      await storage.setSObjectDescribeCache(org.id, name, data);
      localCache.sobjects[name] = data;
      return data;
    } catch {
      return null;
    }
  };

  const describeLookup = name => {
    if (name === '__global__') return localCache.global || [];
    return localCache.sobjects[name] || null;
  };

  // Refs for async callbacks
  const suggestionsRef = useRef(suggestions);
  suggestionsRef.current = suggestions;
  const suggestIndexRef = useRef(suggestIndex);
  suggestIndexRef.current = suggestIndex;

  // Autocomplete logic
  const updateSuggestions = useCallback(
    (currentText, force = false) => {
      if (!textareaRef.current) return;
      const cursor = textareaRef.current.selectionStart;
      const textToUse = typeof currentText === 'string' ? currentText : textareaRef.current.value;

      const missingObjects = new Set();
      const trackingDescribeLookup = name => {
        const res = describeLookup(name);
        if (!res && name && name !== '__global__') missingObjects.add(name);
        return res;
      };

      const prevActiveItem =
        suggestIndexRef.current >= 0 ? suggestionsRef.current[suggestIndexRef.current] : null;
      const result = ac.getSuggestions(textToUse, cursor, trackingDescribeLookup);
      setSuggestions(result.items);

      let nextIndex = -1;
      if (prevActiveItem) {
        nextIndex = result.items.findIndex(
          item => item.label === prevActiveItem.label && item.insert === prevActiveItem.insert
        );
      }
      setSuggestIndex(nextIndex);

      const showSuggest = result.items.length > 0 && (force || result.prefix.length > 0);
      setSuggestVisible(showSuggest);

      if (showSuggest) {
        const coords = getCaretCoords(textareaRef.current, cursor);
        setSuggestPos({
          top: coords.top + 20,
          left: Math.min(coords.left, textareaRef.current.clientWidth - 240),
        });
      }

      const objectName = ac.resolveCurrentObject(textToUse);
      if (objectName && !describeLookup(objectName)) {
        missingObjects.add(objectName);
      }

      if (missingObjects.size > 0) {
        let promises = [];
        for (const obj of missingObjects) promises.push(ensureSObjectDescribe(obj));
        Promise.all(promises).then(() => {
          if (
            document.activeElement === textareaRef.current &&
            textareaRef.current.selectionStart === cursor
          ) {
            updateSuggestions(textareaRef.current.value, force);
          }
        });
      }
    },
    [org?.id]
  );

  const applySuggestion = item => {
    if (!textareaRef.current) return;
    const textarea = textareaRef.current;
    const cursor = textarea.selectionStart;
    const currentSoql = textarea.value;
    const before = currentSoql.slice(0, cursor);
    const after = currentSoql.slice(cursor);
    const wordMatch = before.match(/[A-Za-z0-9_.]+$/);
    const start = wordMatch ? cursor - wordMatch[0].length : cursor;

    const newSoql = before.slice(0, start) + item.insert + after;
    updateTab({ soql: newSoql });
    setSuggestVisible(false);

    setTimeout(() => {
      const newPos = start + item.insert.length;
      textarea.setSelectionRange(newPos, newPos);
      textarea.focus();
    }, 0);
  };

  const getStatementToRun = () => {
    if (!textareaRef.current) return tab.soql.trim();
    const textarea = textareaRef.current;
    const fullText = tab.soql;
    if (textarea.selectionStart !== textarea.selectionEnd) {
      return fullText.substring(textarea.selectionStart, textarea.selectionEnd).trim();
    }
    const cursor = textarea.selectionStart;
    const parts = fullText.split(';');
    let currentLen = 0;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (cursor >= currentLen && cursor <= currentLen + part.length + 1) {
        return part.trim();
      }
      currentLen += part.length + 1;
    }
    return fullText.trim();
  };

  const handleExplain = async () => {
    const soql = getStatementToRun();
    if (!soql) return;
    setRunning(true);
    updateTabState({ error: null, explainData: null });
    try {
      const explainData = await sfClient.explainQuery(org, soql);
      updateTabState({ explainData });
    } catch (e) {
      updateTabState({ error: e.message || 'Explain Plan failed.' });
    } finally {
      setRunning(false);
    }
  };

  const handleBeautify = () => {
    updateTab({ soql: formatSoql(tab.soql) });
    const wrap = document.getElementById(`editor-wrap-${tab.id}`);
    if (wrap) {
      wrap.classList.add('flash');
      setTimeout(() => wrap.classList.remove('flash'), 600);
    }
  };

  const handleRun = async () => {
    const soql = getStatementToRun();
    if (!soql) return;

    setRunning(true);
    updateTabState({ error: null, explainData: null, bulkStatus: null });
    const start = performance.now();

    if (tab.state.bulkMode) {
      updateTabState({ bulkStatus: 'Starting Bulk Job...' });
      try {
        const job = await sfClient.createBulkQueryJob(org, soql);
        let status = job;
        while (status.state === 'UploadComplete' || status.state === 'InProgress') {
          await new Promise(r => setTimeout(r, 2000));
          status = await sfClient.getBulkQueryJobStatus(org, job.id);
          updateTabState({
            bulkStatus: `Bulk Job ${status.state}... (${status.numberRecordsProcessed || 0} processed)`,
          });
        }
        if (status.state === 'JobComplete') {
          updateTabState({ bulkStatus: 'JobComplete. Downloading results...' });
          const csv = await sfClient.getBulkQueryJobResults(org, job.id, {
            onPage: p => updateTabState({ bulkStatus: `Downloading results… (page ${p})` }),
          });
          exportUtils.downloadBlob(
            csv,
            exportFilenameBase(soql, org) + '.csv',
            'text/csv;charset=utf-8'
          );
          updateTabState({
            bulkStatus: 'Downloaded as CSV.',
            durationMs: Math.round(performance.now() - start),
          });
        } else {
          throw new Error(`Bulk Job Failed: ${status.errorMessage || status.state}`);
        }
      } catch (e) {
        updateTabState({ error: e.message || 'Bulk Query failed.', bulkStatus: null });
      } finally {
        setRunning(false);
      }
      return;
    }

    try {
      const page = await sfClient.query(org, soql, {
        tooling: tab.state.tooling,
        includeDeleted: tab.state.includeDeleted,
      });
      const durationMs = Math.round(performance.now() - start);

      let name = tab.name;
      const m = soql.match(/\bFROM\s+([A-Za-z_][A-Za-z0-9_]*)/i);
      if (m && tab.name.startsWith('Query ')) name = m[1];

      updateTab({ name });
      updateTabState({
        records: page.records || [],
        nextRecordsUrl: page.nextRecordsUrl || null,
        totalSize: page.totalSize ?? (page.records ? page.records.length : 0),
        lastSoql: soql,
        sortCol: null,
        sortDir: 1,
        durationMs,
        error: null,
        pendingEdits: {},
        pendingDeletes: new Set(),
        rowErrors: {},
      });

      await storage.pushHistory({
        id: crypto.randomUUID(),
        orgId: org.id,
        soql,
        rowCount: page.totalSize ?? (page.records ? page.records.length : 0),
        ranAt: Date.now(),
        durationMs,
        success: true,
      });
      loadSidebarData();

      const mMatch = soql.match(/\bFROM\s+([A-Za-z_][A-Za-z0-9_]*)/i);
      if (mMatch) ensureSObjectDescribe(mMatch[1]);
    } catch (e) {
      updateTabState({
        error: e.message || 'Query failed.',
        records: [],
        nextRecordsUrl: null,
      });
      await storage.pushHistory({
        id: crypto.randomUUID(),
        orgId: org.id,
        soql,
        rowCount: 0,
        ranAt: Date.now(),
        durationMs: Math.round(performance.now() - start),
        success: false,
        error: e.message,
      });
      loadSidebarData();
    } finally {
      setRunning(false);
    }
  };

  const handleCommit = async () => {
    const objMatch = tab.state.lastSoql.match(/\bFROM\s+([A-Za-z_][A-Za-z0-9_]*)/i);
    const objectName = objMatch ? objMatch[1] : null;
    if (!objectName) return;

    setRunning(true);
    let hasError = false;
    let errorCount = 0;
    let successCount = 0;
    const newRecords = [...tab.state.records];
    const newPendingEdits = { ...tab.state.pendingEdits };
    const newPendingDeletes = new Set(tab.state.pendingDeletes);
    const newRowErrors = { ...(tab.state.rowErrors || {}) };
    let newTotalSize = tab.state.totalSize;

    // Process Edits
    for (const [id, changes] of Object.entries(tab.state.pendingEdits)) {
      try {
        await sfClient.updateRecord(org, objectName, id, changes);
        const rIdx = newRecords.findIndex(r => r.Id === id);
        if (rIdx >= 0) newRecords[rIdx] = { ...newRecords[rIdx], ...changes };
        delete newPendingEdits[id];
        delete newRowErrors[id];
        successCount++;
      } catch (e) {
        newRowErrors[id] = e.message;
        toast(`Failed to update ${id}: ${e.message}`, 'error');
        hasError = true;
        errorCount++;
      }
    }

    // Process Deletes
    for (const id of Array.from(tab.state.pendingDeletes)) {
      try {
        await sfClient.deleteRecord(org, objectName, id);
        const rIdx = newRecords.findIndex(r => r.Id === id);
        if (rIdx >= 0) newRecords.splice(rIdx, 1);
        newTotalSize--;
        newPendingDeletes.delete(id);
        delete newRowErrors[id];
        successCount++;
      } catch (e) {
        newRowErrors[id] = e.message;
        toast(`Failed to delete ${id}: ${e.message}`, 'error');
        hasError = true;
        errorCount++;
      }
    }

    updateTabState({
      records: newRecords,
      pendingEdits: newPendingEdits,
      pendingDeletes: newPendingDeletes,
      rowErrors: newRowErrors,
      totalSize: newTotalSize,
    });
    if (!hasError) {
      toast('Changes saved successfully', 'success');
    } else if (successCount > 0) {
      toast(`Saved ${successCount} changes. Failed to save ${errorCount} items.`, 'warning');
    }
    setRunning(false);
  };

  const handleKeyDown = e => {
    if (e.ctrlKey && e.key === ' ') {
      e.preventDefault();
      updateSuggestions(tab.soql, true);
      return;
    }

    if (suggestVisible && suggestions.length) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSuggestIndex(prev => (prev === -1 ? 0 : (prev + 1) % suggestions.length));
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSuggestIndex(prev =>
          prev === -1
            ? suggestions.length - 1
            : (prev - 1 + suggestions.length) % suggestions.length
        );
        return;
      }
      if (e.key === 'Tab' || e.key === 'Enter') {
        if (suggestIndex >= 0) {
          e.preventDefault();
          applySuggestion(suggestions[suggestIndex]);
          return;
        } else if (e.key === 'Tab' && suggestions.length > 0) {
          e.preventDefault();
          applySuggestion(suggestions[0]);
          return;
        }
      }
      if (e.key === 'Escape') {
        setSuggestVisible(false);
        return;
      }
    }

    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      handleRun();
    }
    if ((e.metaKey || e.ctrlKey) && e.key === 't') {
      e.preventDefault();
      handleAddTab();
    }
    if ((e.metaKey || e.ctrlKey) && e.key === 's') {
      e.preventDefault();
      if (hasPendingChanges && !running) handleCommit();
    }
  };

  // Close suggestions and menus on outside click
  useEffect(() => {
    const handler = e => {
      if (!e.target.closest('.soql-editor-wrap')) setSuggestVisible(false);
      if (!e.target.closest('.menu-container')) setActiveMenu(null);
    };
    document.addEventListener('click', handler);
    return () => document.removeEventListener('click', handler);
  }, []);

  const latestRefs = useRef({ hasPendingChanges, running, handleCommit, handleBeautify });
  useEffect(() => {
    latestRefs.current = { hasPendingChanges, running, handleCommit, handleBeautify };
  });

  // Global keyboard shortcuts
  useEffect(() => {
    const handler = e => {
      const refs = latestRefs.current;
      if ((e.metaKey || e.ctrlKey) && e.key === 's') {
        e.preventDefault();
        if (refs.hasPendingChanges && !refs.running) refs.handleCommit();
      }
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        refs.handleBeautify();
      }
      if (
        e.key === '?' &&
        !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)
      ) {
        e.preventDefault();
        setShortcutsModalOpen(prev => !prev);
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, []);

  const startResizingEditor = React.useCallback(
    mouseDownEvent => {
      mouseDownEvent.preventDefault();
      const startHeight = editorHeight;
      const startY = mouseDownEvent.clientY;

      const onMouseMove = mouseMoveEvent => {
        const newHeight = startHeight + (mouseMoveEvent.clientY - startY);
        setEditorHeight(Math.max(60, Math.min(newHeight, window.innerHeight * 0.7)));
      };

      const onMouseUp = () => {
        document.removeEventListener('mousemove', onMouseMove);
        document.removeEventListener('mouseup', onMouseUp);
        document.body.style.cursor = 'default';
      };

      document.body.style.cursor = 'row-resize';
      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);
    },
    [editorHeight]
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'row', width: '100%', height: '100%' }}>
      <div
        style={{
          flex: 1,
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <div className="query-toolbar">
          <button
            className="btn btn-primary"
            disabled={running}
            onClick={handleRun}
            style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            {running ? (
              'Running…'
            ) : (
              <>
                <Icon name="play" size={12} /> Run
                <span
                  style={{
                    background: 'rgba(255,255,255,0.16)',
                    padding: '1px 5px',
                    borderRadius: '4px',
                    fontSize: '10.5px',
                  }}
                >
                  {cmdKey}↵
                </span>
              </>
            )}
          </button>

          <button
            className="btn btn-ghost"
            onClick={() => {
              updateTab({ soql: '' });
              textareaRef.current?.focus();
            }}
          >
            Clear
          </button>
          <button
            className="btn btn-ghost"
            onClick={() => setShortcutsModalOpen(true)}
            title="Keyboard shortcuts (?)"
            aria-label="Keyboard shortcuts"
          >
            <Icon name="keyboard" />
          </button>

          <div className="spacer"></div>

          {(tab.state.includeDeleted || tab.state.bulkMode) && (
            <div style={{ display: 'flex', gap: '4px', marginRight: '8px' }}>
              {tab.state.includeDeleted && (
                <span className="pill pill-warn" title="Querying deleted records">
                  Deleted
                </span>
              )}
              {tab.state.bulkMode && (
                <span className="pill pill-warn" title="Using Bulk API v2">
                  Bulk v2
                </span>
              )}
            </div>
          )}

          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '12px',
              color: 'var(--text-dim)',
              cursor: 'pointer',
              marginRight: '8px',
            }}
          >
            <input
              type="checkbox"
              checked={tab.state.tooling || false}
              onChange={e => updateTabState({ tooling: e.target.checked })}
            />{' '}
            Use Tooling API
          </label>

          <button className="btn btn-ghost" onClick={() => setSavingModal(true)}>
            <Icon name="star" size={14} /> Save
          </button>

          <div className="menu-container" style={{ position: 'relative' }}>
            <button
              className={`btn btn-ghost ${activeMenu === 'settings' ? 'active' : ''}`}
              onClick={e => {
                setActiveMenu(activeMenu === 'settings' ? null : 'settings');
                e.stopPropagation();
              }}
              title="Query options"
            >
              <Icon name="sliders" size={14} /> Options <Icon name="chevronDown" size={12} />
            </button>
            {activeMenu === 'settings' && (
              <div className="dropdown-menu" style={{ width: '200px' }}>
                <label
                  className="dropdown-item"
                  style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}
                >
                  <input
                    type="checkbox"
                    checked={tab.state.includeDeleted || false}
                    onChange={e => updateTabState({ includeDeleted: e.target.checked })}
                  />{' '}
                  Include Deleted
                </label>
                <label
                  className="dropdown-item"
                  style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}
                >
                  <input
                    type="checkbox"
                    checked={tab.state.bulkMode || false}
                    onChange={e => updateTabState({ bulkMode: e.target.checked })}
                  />{' '}
                  Bulk API v2
                </label>
              </div>
            )}
          </div>

          <div className="menu-container" style={{ position: 'relative' }}>
            <button
              className={`btn btn-ghost ${activeMenu === 'more' ? 'active' : ''}`}
              onClick={e => {
                setActiveMenu(activeMenu === 'more' ? null : 'more');
                e.stopPropagation();
              }}
            >
              ⋮
            </button>
            {activeMenu === 'more' && (
              <div className="dropdown-menu dropdown-menu-right">
                <button
                  className="dropdown-item"
                  disabled={running}
                  onClick={() => {
                    handleExplain();
                    setActiveMenu(null);
                  }}
                >
                  <Icon name="search" size={14} /> Explain query plan
                </button>
              </div>
            )}
          </div>
        </div>

        <div
          id={`editor-wrap-${tab.id}`}
          className="soql-editor-wrap"
          style={{
            flex: `0 0 ${editorHeight}px`,
            position: 'relative',
          }}
        >
          <button
            className="btn btn-ghost btn-sm"
            onClick={handleBeautify}
            style={{
              position: 'absolute',
              top: '6px',
              right: '12px',
              zIndex: 10,
              color: 'var(--text-faint)',
            }}
            title={`Format SOQL (${cmdKey}+Shift+F)`}
          >
            <Icon name="wand" size={13} /> Format
          </button>
          <CustomSoqlEditor
            textareaRef={textareaRef}
            value={tab.soql}
            onChange={e => {
              updateTab({ soql: e.target.value });
              updateSuggestions(e.target.value);
            }}
            onKeyDown={handleKeyDown}
            onClick={() => updateSuggestions()}
            onKeyUp={e => {
              if (['ArrowLeft', 'ArrowRight'].includes(e.key)) updateSuggestions();
            }}
          />
          {suggestVisible && (
            <div
              className="suggest-popup"
              style={{ top: suggestPos.top, left: suggestPos.left }}
              onMouseDown={e => e.preventDefault()}
            >
              {suggestions.map((item, i) => (
                <div
                  key={i}
                  className={`suggest-item ${i === suggestIndex ? 'active' : ''}`}
                  onClick={e => {
                    e.preventDefault();
                    e.stopPropagation();
                    applySuggestion(item);
                  }}
                  ref={el => {
                    if (i === suggestIndex && el) el.scrollIntoView({ block: 'nearest' });
                  }}
                >
                  <span className="s-label">{item.label}</span>
                  <span className="s-detail">{item.detail || ''}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {!tab.soql?.trim() && (
          <div
            style={{
              padding: '6px 16px',
              display: 'flex',
              gap: '8px',
              alignItems: 'center',
              background: 'var(--surface-solid)',
              borderBottom: '1px solid var(--border-soft)',
              fontSize: '12px',
            }}
          >
            <span style={{ color: 'var(--text-dim)', fontWeight: 600 }}>Quick Starters:</span>
            <button
              className="pill"
              style={{ cursor: 'pointer' }}
              onClick={() =>
                updateTab({ soql: 'SELECT Id, Name, Type, Industry FROM Account LIMIT 20' })
              }
            >
              Account
            </button>
            <button
              className="pill"
              style={{ cursor: 'pointer' }}
              onClick={() =>
                updateTab({
                  soql: 'SELECT Id, Name, StageName, Amount, CloseDate FROM Opportunity ORDER BY Amount DESC LIMIT 20',
                })
              }
            >
              Opportunity
            </button>
            <button
              className="pill"
              style={{ cursor: 'pointer' }}
              onClick={() =>
                updateTab({ soql: 'SELECT Id, Name, Email, Phone FROM Contact LIMIT 20' })
              }
            >
              Contact
            </button>
            <button
              className="pill"
              style={{ cursor: 'pointer' }}
              onClick={() =>
                updateTab({
                  soql: 'SELECT Id, Username, Email, IsActive FROM User WHERE IsActive = true',
                })
              }
            >
              Active Users
            </button>
          </div>
        )}

        <div
          className="editor-resizer"
          onMouseDown={startResizingEditor}
          style={{
            height: '4px',
            cursor: 'row-resize',
            background: 'var(--border-soft)',
            zIndex: 20,
          }}
          title="Drag to resize editor"
        />

        {tab.state.error && (
          <div
            style={{
              marginTop: '10px',
              padding: '10px 12px',
              border: '1px solid var(--danger-bg)',
              background: 'var(--danger-bg)',
              color: 'var(--danger)',
              borderRadius: 'var(--radius-md)',
              fontSize: '12.5px',
            }}
          >
            {tab.state.error}
          </div>
        )}

        {tab.state.bulkStatus && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              padding: '24px',
              color: 'var(--text-dim)',
            }}
          >
            <div>{tab.state.bulkStatus}</div>
            {tab.state.bulkMode && tab.state.bulkStatus.includes('InProgress') && (
              <div style={{ color: 'var(--warn)', fontSize: '12px', marginTop: '12px' }}>
                Keep this tab open while the bulk export runs.
              </div>
            )}
          </div>
        )}

        {tab.state.explainData && tab.state.explainData.plans && (
          <div
            style={{
              marginTop: '10px',
              padding: '10px 12px',
              background: 'var(--surface-solid)',
              borderRadius: 'var(--radius-md)',
              fontSize: '12.5px',
            }}
          >
            <h4 style={{ margin: '0 0 8px 0' }}>
              Query Plan Analysis ({tab.state.explainData.plans.length} plan
              {tab.state.explainData.plans.length !== 1 ? 's' : ''} evaluated)
            </h4>
            <p style={{ margin: '0 0 12px 0', color: 'var(--text-dim)', fontSize: '11.5px' }}>
              Salesforce evaluates multiple execution plans (like index vs full scan) and chooses
              the one with the lowest relative cost.
            </p>
            {tab.state.explainData.plans.map((p, i) => (
              <div
                key={i}
                style={{
                  marginBottom: '8px',
                  padding: '8px',
                  borderLeft: `3px solid ${p.relativeCost > 1 ? 'var(--danger)' : 'var(--success)'}`,
                  background: 'var(--bg)',
                }}
              >
                <div>
                  <strong>Relative Cost:</strong> {p.relativeCost}{' '}
                  <em>
                    {p.relativeCost > 1
                      ? '(> 1 means full table scan likely)'
                      : '(< 1 means index will be used)'}
                  </em>
                </div>
                {p.leadingOperationType && (
                  <div>
                    <strong>Operation:</strong> {p.leadingOperationType}
                  </div>
                )}
                {p.sobjectType && (
                  <div>
                    <strong>Type:</strong> {p.sobjectType}
                  </div>
                )}
                {p.notes && p.notes.length > 0 && (
                  <div>
                    <strong>Notes:</strong> {p.notes.map(n => n.description).join('; ')}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {!tab.state.error && !tab.state.bulkMode && (
          <div
            style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              padding: '16px',
            }}
          >
            <div
              className="results-meta"
              style={{
                marginBottom: '8px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '8px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
                <div>
                  {tab.state.records.length > 0 && (
                    <>
                      Records:{' '}
                      <strong>
                        {tab.state.records.length.toLocaleString()}
                        {tab.state.totalSize > tab.state.records.length ? '+' : ''}
                      </strong>
                      <span style={{ margin: '0 8px', color: 'var(--border)' }}>|</span>
                    </>
                  )}
                  {tab.state.durationMs != null && (
                    <>
                      Duration: <strong>{tab.state.durationMs}ms</strong>
                    </>
                  )}
                  {tab.state.records.length === 0 && tab.state.durationMs != null && (
                    <span style={{ marginLeft: '12px' }}>No records returned</span>
                  )}
                </div>

                {hasPendingChanges && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      background: 'var(--accent-bg)',
                      border: '1px solid var(--accent)',
                      borderRadius: 'var(--radius-sm)',
                      padding: '4px 10px',
                    }}
                  >
                    <span style={{ color: 'var(--accent)', fontSize: '12px', fontWeight: '600' }}>
                      Pending Edits: {pendingEditsCount + pendingDeletesCount}
                    </span>
                    <button
                      className="btn btn-ghost btn-sm"
                      style={{
                        padding: '2px 6px',
                        fontSize: '11px',
                        border: '1px solid var(--accent-dim)',
                      }}
                      onClick={() => setDiffModalOpen(true)}
                    >
                      Inspect Diff
                    </button>
                    <button
                      className="btn btn-primary btn-sm"
                      style={{ background: 'var(--accent)', color: 'white', padding: '4px 8px' }}
                      disabled={running}
                      onClick={handleCommit}
                    >
                      {running ? (
                        'Saving...'
                      ) : (
                        <>
                          Commit Changes{' '}
                          <span style={{ opacity: 0.8, fontWeight: 'normal', marginLeft: '4px' }}>
                            ({cmdKey}+S)
                          </span>
                        </>
                      )}
                    </button>
                    <button
                      className="btn btn-ghost btn-sm"
                      disabled={running}
                      onClick={() =>
                        updateTabState({ pendingEdits: {}, pendingDeletes: new Set() })
                      }
                    >
                      Discard
                    </button>
                  </div>
                )}
              </div>

              {tab.state.records.length > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <input
                    type="text"
                    placeholder="Filter results..."
                    value={gridFilter}
                    onChange={e => setGridFilter(e.target.value)}
                    style={{
                      padding: '4px 8px',
                      fontSize: '12px',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border)',
                      background: 'var(--bg)',
                      width: '180px',
                    }}
                  />
                  <div className="menu-container" style={{ position: 'relative' }}>
                    <button
                      className={`btn btn-ghost btn-sm ${activeMenu === 'export' ? 'active' : ''}`}
                      onClick={e => {
                        setActiveMenu(activeMenu === 'export' ? null : 'export');
                        e.stopPropagation();
                      }}
                    >
                      <Icon name="download" size={14} /> Export{' '}
                      <Icon name="chevronDown" size={12} />
                    </button>
                    {activeMenu === 'export' && (
                      <div className="dropdown-menu dropdown-menu-right" style={{ zIndex: 60 }}>
                        <button
                          className="dropdown-item"
                          onClick={() => {
                            exportUtils.downloadCsv(
                              tab.state.records,
                              exportFilenameBase(tab.state.lastSoql, org)
                            );
                            setActiveMenu(null);
                          }}
                        >
                          Export as CSV
                        </button>
                        <button
                          className="dropdown-item"
                          onClick={() => {
                            exportUtils.downloadJson(
                              tab.state.records,
                              exportFilenameBase(tab.state.lastSoql, org)
                            );
                            setActiveMenu(null);
                          }}
                        >
                          Export as JSON
                        </button>
                        <div
                          className="dropdown-divider"
                          style={{ borderTop: '1px solid var(--border-color)', margin: '4px 0' }}
                        ></div>
                        <button
                          className="dropdown-item"
                          onClick={() => {
                            if (!tab.state.records || tab.state.records.length === 0) {
                              addToast('No records to generate schema from', 'error');
                            } else {
                              const map = inferSchemaFromJson(
                                tab.state.records,
                                'QueryResultWrapper'
                              );
                              const apexCode = generateApexFromSchema(map, 'QueryResultWrapper');
                              navigator.clipboard.writeText(apexCode);
                              addToast('Copied Apex Wrapper to clipboard', 'success');
                            }
                            setActiveMenu(null);
                          }}
                        >
                          Generate Apex Wrapper
                        </button>
                        <button
                          className="dropdown-item"
                          onClick={() => {
                            const q = tab.state.lastSoql || tab.soql;
                            navigator.clipboard.writeText(`[${q.trim()}]`);
                            addToast('Copied as Apex [SELECT]', 'success');
                            setActiveMenu(null);
                          }}
                        >
                          Copy as Apex [SELECT]
                        </button>
                        <button
                          className="dropdown-item"
                          onClick={() => {
                            const q = tab.state.lastSoql || tab.soql;
                            const lines = q.split('\n').map(l => `'${l.replace(/'/g, "\\'")}'`);
                            let apexStr = `String query = ${lines.join(' +\n               ')};`;
                            navigator.clipboard.writeText(apexStr);
                            addToast('Copied as Apex String', 'success');
                            setActiveMenu(null);
                          }}
                        >
                          Copy as Apex String
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            <ResultsTable
              tab={tab}
              updateTabState={updateTabState}
              handleAddTab={handleAddTab}
              isMac={isMac}
              org={org}
              gridFilter={gridFilter}
            />

            {tab.state.nextRecordsUrl && (
              <div style={{ display: 'flex', gap: '8px', marginTop: '10px' }}>
                <button
                  className="btn btn-sm"
                  disabled={running}
                  onClick={async () => {
                    setRunning(true);
                    try {
                      const page = await sfClient.queryMore(org, tab.state.nextRecordsUrl);
                      updateTabState({
                        records: [...tab.state.records, ...(page.records || [])],
                        nextRecordsUrl: page.nextRecordsUrl || null,
                      });
                    } catch (e) {
                      toast(e.message || 'Failed to load more.', 'error');
                    }
                    setRunning(false);
                  }}
                >
                  Load next 2,000 <Icon name="arrowRight" size={12} />
                </button>
                <button
                  className="btn btn-sm btn-ghost"
                  disabled={running}
                  onClick={async () => {
                    setRunning(true);
                    let guard = 0;
                    let currentUrl = tab.state.nextRecordsUrl;
                    let acc = [...tab.state.records];
                    while (currentUrl && guard < 25) {
                      const page = await sfClient.queryMore(org, currentUrl);
                      acc = acc.concat(page.records || []);
                      currentUrl = page.nextRecordsUrl || null;
                      guard++;
                    }
                    updateTabState({ records: acc, nextRecordsUrl: currentUrl });
                    if (currentUrl)
                      toast(
                        'Reached safety limit of 50,000 rows. Click again to load more.',
                        'warning'
                      );
                    setRunning(false);
                  }}
                >
                  Load all remaining
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {tab.state.inspectedRowId !== null && tab.state.inspectedRowId !== undefined && (
        <RecordInspector tab={tab} updateTabState={updateTabState} handleAddTab={handleAddTab} />
      )}

      {diffModalOpen && (
        <PendingDiffModal
          tab={tab}
          onCommit={handleCommit}
          onClose={() => setDiffModalOpen(false)}
          running={running}
        />
      )}

      {shortcutsModalOpen && (
        <ShortcutsModal isMac={isMac} onClose={() => setShortcutsModalOpen(false)} />
      )}

      {savingModal && (
        <SaveModal
          soql={tab.soql}
          org={org}
          onClose={() => setSavingModal(false)}
          onSuccess={() => {
            setSavingModal(false);
            loadSidebarData();
          }}
        />
      )}
    </div>
  );
}

// ---------------- Custom Syntax Highlighting Editor ----------------
const SOQL_TOKENS =
  /('[^'\\]*(?:\\.[^'\\]*)*')|\b(SELECT|FROM|WHERE|AND|OR|NOT|ORDER BY|GROUP BY|LIMIT|OFFSET|IN|NOT IN|LIKE|INCLUDES|EXCLUDES|NULL|TRUE|FALSE|ASC|DESC|NULLS FIRST|NULLS LAST|WITH SECURITY_ENFORCED|USING SCOPE|FOR VIEW|FOR REFERENCE|TODAY|YESTERDAY|THIS_WEEK|LAST_WEEK|THIS_MONTH|LAST_MONTH|THIS_YEAR|LAST_YEAR|LAST_N_DAYS:|NEXT_N_DAYS:|FIND|RETURNING|IN ALL FIELDS|IN EMAIL FIELDS|IN NAME FIELDS|IN PHONE FIELDS|IN SIDEBAR FIELDS|Mine|Everything|Delegated|My_Territory|My_Team_Territory|Team|TYPEOF|WHEN|THEN|ELSE|END)\b|\b(COUNT|SUM|AVG|MIN|MAX|DISTINCT|convertTimezone|convertCurrency|FORMAT|DAY_ONLY)\b|\b(\d+)\b/gi;

function highlightSOQL(code) {
  if (!code) return '';
  let html = code.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  html = html.replace(SOQL_TOKENS, (match, str, kw, fn, num) => {
    if (str) return `<span style="color: var(--syntax-string);">${str}</span>`;
    if (kw) return `<span style="color: var(--syntax-keyword); font-weight: bold;">${kw}</span>`;
    if (fn) return `<span style="color: var(--syntax-function);">${fn}</span>`;
    if (num) return `<span style="color: var(--syntax-number);">${num}</span>`;
    return match;
  });

  // Fix trailing newline rendering in <pre>
  return html + (code.endsWith('\n') ? ' ' : '');
}

function CustomSoqlEditor({ value, onChange, onKeyDown, onClick, onKeyUp, textareaRef }) {
  const preRef = useRef(null);

  const handleScroll = e => {
    if (preRef.current) {
      preRef.current.scrollTop = e.target.scrollTop;
      preRef.current.scrollLeft = e.target.scrollLeft;
    }
  };

  return (
    <div
      className="soql-editor mono"
      style={{ position: 'relative', padding: 0, overflow: 'hidden', display: 'flex', flex: 1 }}
    >
      <pre
        ref={preRef}
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          margin: 0,
          padding: '12px',
          pointerEvents: 'none',
          color: 'var(--text)',
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
          wordWrap: 'break-word',
          overflow: 'hidden',
          fontFamily: 'inherit',
          fontSize: 'inherit',
          lineHeight: 'inherit',
        }}
        dangerouslySetInnerHTML={{
          __html: value
            ? highlightSOQL(value)
            : '<span style="color: var(--text-dim); opacity: 0.8;">Type your SOQL query here...<br><br><span style="font-size: 11.5px; font-style: italic;">e.g. SELECT Id, Name FROM Account ORDER BY CreatedDate DESC LIMIT 50</span></span>',
        }}
      />
      <textarea
        ref={textareaRef}
        spellCheck="false"
        value={value}
        onChange={onChange}
        onKeyDown={onKeyDown}
        onClick={onClick}
        onKeyUp={onKeyUp}
        onScroll={handleScroll}
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          margin: 0,
          padding: '12px',
          color: 'transparent',
          background: 'transparent',
          caretColor: 'var(--text)',
          resize: 'none',
          outline: 'none',
          border: 'none',
          fontFamily: 'inherit',
          fontSize: 'inherit',
          lineHeight: 'inherit',
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
          wordWrap: 'break-word',
        }}
      />
    </div>
  );
}

// ---------------- Record Inspector Component ----------------
function RecordInspector({ tab, updateTabState, handleAddTab }) {
  const { toast } = useApp();
  const [searchQuery, setSearchQuery] = useState('');
  const [width, setWidth] = useState(320);

  const startResizing = React.useCallback(
    mouseDownEvent => {
      mouseDownEvent.preventDefault();
      const startWidth = width;
      const startX = mouseDownEvent.clientX;

      const onMouseMove = mouseMoveEvent => {
        const newWidth = startWidth - (mouseMoveEvent.clientX - startX);
        setWidth(Math.max(250, Math.min(newWidth, window.innerWidth * 0.8)));
      };

      const onMouseUp = () => {
        document.removeEventListener('mousemove', onMouseMove);
        document.removeEventListener('mouseup', onMouseUp);
        document.body.style.cursor = 'default';
      };

      document.body.style.cursor = 'col-resize';
      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);
    },
    [width]
  );

  try {
    const rowIdOrIndex = tab.state.selectedRowId;
    const isIndex = typeof rowIdOrIndex === 'number';
    const row = isIndex
      ? tab.state.records[rowIdOrIndex]
      : tab.state.records.find(r => r.Id === rowIdOrIndex);

    if (!row) return null;

    const flatRow = exportUtils.flattenRecords([row], true)[0];
    const columns = Object.keys(flatRow);

    const handleDrill = (id, e) => {
      e.preventDefault();
      const prefix = id.substring(0, 3);
      const objDef = (localCache.global || []).find(o => o.keyPrefix === prefix);
      const objName = objDef ? objDef.name : 'UnknownObject';
      const query = `SELECT FIELDS(ALL) FROM ${objName} WHERE Id = '${id}' LIMIT 200`;
      if (handleAddTab) handleAddTab(query, `Explore ${objName}`);
    };

    const filteredColumns = columns.filter(c => {
      if (!searchQuery) return true;
      const sq = searchQuery.toLowerCase();
      if (c.toLowerCase().includes(sq)) return true;
      const val = flatRow[c];
      if (val !== null && val !== undefined && String(val).toLowerCase().includes(sq)) return true;
      return false;
    });

    return (
      <div
        className="record-inspector-wrapper"
        style={{ display: 'flex', width: `${width}px`, flexShrink: 0, position: 'relative' }}
      >
        <div
          style={{
            width: '8px',
            cursor: 'col-resize',
            position: 'absolute',
            left: '-4px',
            top: 0,
            bottom: 0,
            zIndex: 10,
          }}
          onMouseDown={startResizing}
          onMouseOver={e => (e.target.style.background = 'var(--accent-dim)')}
          onMouseOut={e => (e.target.style.background = 'transparent')}
        />
        <div
          className="record-inspector"
          style={{
            flex: 1,
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-lg)',
            background: 'var(--surface)',
            display: 'flex',
            flexDirection: 'column',
            height: '100%',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              padding: '12px 16px',
              borderBottom: '1px solid var(--border-soft)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              background: 'var(--surface-solid)',
            }}
          >
            <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 600 }}>Record Inspector</h3>
            <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
              {row.Id && (
                <>
                  <button
                    className="btn btn-ghost btn-sm"
                    style={{ padding: '4px 8px', fontSize: '12px', color: 'var(--text-color)' }}
                    onClick={() => {
                      if (org && org.instanceUrl) {
                        window.open(`${org.instanceUrl}/${row.Id}`, '_blank');
                      }
                    }}
                    title="Open record in Salesforce"
                  >
                    <Icon name="external" size={12} /> Open
                  </button>
                  <button
                    className="btn btn-ghost btn-sm"
                    style={{ padding: '4px 8px', fontSize: '12px', color: 'var(--accent)' }}
                    onClick={e => handleDrill(row.Id, e)}
                    title="Query all fields"
                  >
                    <Icon name="arrowRight" size={12} /> Query all
                  </button>
                </>
              )}
              <button
                className="btn btn-ghost btn-sm"
                style={{ padding: '4px 8px' }}
                onClick={() => updateTabState({ selectedRowId: null })}
              >
                ×
              </button>
            </div>
          </div>
          <div
            style={{
              padding: '8px 16px',
              borderBottom: '1px solid var(--border-soft)',
              background: 'var(--surface)',
            }}
          >
            <input
              type="text"
              placeholder="Search fields or values..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              style={{
                width: '100%',
                padding: '6px 8px',
                fontSize: '12px',
                borderRadius: '4px',
                border: '1px solid var(--border)',
                background: 'var(--bg)',
              }}
            />
          </div>
          <div style={{ flex: 1, overflowY: 'auto', padding: '16px' }}>
            {filteredColumns.length === 0 && (
              <div
                style={{
                  color: 'var(--text-dim)',
                  fontSize: '12px',
                  textAlign: 'center',
                  marginTop: '20px',
                }}
              >
                No matches found.
              </div>
            )}
            {filteredColumns.map(c => {
              let val = flatRow[c];
              const isEdited =
                row.Id &&
                tab.state.pendingEdits[row.Id] &&
                tab.state.pendingEdits[row.Id].hasOwnProperty(c);
              if (isEdited) val = tab.state.pendingEdits[row.Id][c];

              const isNull = val === null || val === undefined || val === '';

              let displayVal;
              if (val && typeof val === 'object' && val.records) {
                displayVal = (
                  <span style={{ color: 'var(--accent)' }}>
                    {val.records.length} records (subquery)
                  </span>
                );
              } else if (
                !isEdited &&
                !isNull &&
                typeof val === 'string' &&
                /^[a-zA-Z0-9]{15,18}$/.test(val)
              ) {
                displayVal = (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <span>{val}</span>
                    <button
                      className="btn btn-ghost"
                      style={{
                        padding: '0 4px',
                        height: '20px',
                        minHeight: '0',
                        fontSize: '13px',
                        display: 'flex',
                        alignItems: 'center',
                        color: 'var(--accent)',
                      }}
                      onClick={e => handleDrill(val, e)}
                      title="Open record in new query tab"
                    >
                      →
                    </button>
                  </div>
                );
              } else {
                displayVal = isNull ? <span className="cell-null">—</span> : String(val);
              }

              return (
                <div
                  key={c}
                  style={{
                    marginBottom: '16px',
                    borderBottom: '1px solid var(--border-soft)',
                    paddingBottom: '8px',
                  }}
                >
                  <div
                    style={{
                      fontSize: '11px',
                      fontWeight: 600,
                      color: 'var(--text-dim)',
                      marginBottom: '6px',
                      wordBreak: 'break-all',
                    }}
                  >
                    {c}
                  </div>
                  <div
                    style={{
                      fontSize: '13.5px',
                      wordBreak: 'break-word',
                      whiteSpace: 'pre-wrap',
                      background: isEdited ? 'rgba(255, 193, 7, 0.2)' : 'transparent',
                      padding: isEdited ? '4px' : '0',
                      borderRadius: '4px',
                    }}
                  >
                    {displayVal}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  } catch (err) {
    return (
      <div
        className="record-inspector-wrapper"
        style={{
          display: 'flex',
          width: `${width}px`,
          flexShrink: 0,
          position: 'relative',
          borderLeft: '1px solid var(--danger)',
        }}
      >
        <div
          style={{
            padding: '16px',
            background: 'var(--danger-bg)',
            color: 'var(--danger)',
            flex: 1,
            fontSize: '13px',
          }}
        >
          <h4>Inspector Error</h4>
          <pre style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>{err.message}</pre>
          <button className="btn btn-sm" onClick={() => updateTabState({ selectedRowId: null })}>
            Close
          </button>
        </div>
      </div>
    );
  }
}

// ---------------- Results Table Component ----------------
function ResultsTable({ tab, updateTabState, handleAddTab, isMac, org, gridFilter = '' }) {
  const { toast } = useApp();
  const [editingCell, setEditingCell] = useState(null); // { rowId, col }
  const [copiedCell, setCopiedCell] = useState(null); // "rowKey|col" briefly after copying

  if (tab.state.records.length === 0 && tab.state.lastSoql) {
    return (
      <div className="results-table-wrap advanced">
        <div className="empty-state" style={{ border: 'none' }}>
          <p>Query ran but returned no rows.</p>
        </div>
      </div>
    );
  }
  if (tab.state.records.length === 0) return <div className="results-table-wrap advanced" />;

  const flatAll = exportUtils.flattenRecords(tab.state.records, true);

  // Sort logic
  let sortedFlat = [...flatAll];
  if (tab.state.sortCol) {
    sortedFlat.sort((a, b) => {
      const va = a[tab.state.sortCol];
      const vb = b[tab.state.sortCol];
      if (va === vb) return 0;
      if (va === undefined || va === null) return 1;
      if (vb === undefined || vb === null) return -1;
      return (va > vb ? 1 : -1) * tab.state.sortDir;
    });
  }

  // Filter logic
  if (gridFilter.trim()) {
    const q = gridFilter.trim().toLowerCase();
    sortedFlat = sortedFlat.filter(row => {
      return Object.values(row).some(
        v => v !== null && v !== undefined && String(v).toLowerCase().includes(q)
      );
    });
  }

  const columns = [];
  const seen = new Set();
  for (const row of flatAll) {
    for (const k of Object.keys(row)) {
      if (!seen.has(k)) {
        seen.add(k);
        columns.push(k);
      }
    }
  }

  const canEdit = columns.includes('Id');

  const handleSort = c => {
    const newDir = tab.state.sortCol === c ? -tab.state.sortDir : 1;
    updateTabState({ sortCol: c, sortDir: newDir });
  };

  const finishEdit = (rowId, col, newVal) => {
    setEditingCell(null);
    if (newVal === '—' || newVal === '') newVal = null;

    const row = tab.state.records.find(r => r.Id === rowId);
    let origVal = row ? row[col] : null;
    let strOrig = origVal === null || origVal === undefined ? null : String(origVal);

    const newEdits = { ...tab.state.pendingEdits };

    if (String(newVal) !== strOrig) {
      if (!newEdits[rowId]) newEdits[rowId] = {};
      newEdits[rowId][col] = newVal;
    } else {
      if (newEdits[rowId]) {
        delete newEdits[rowId][col];
        if (Object.keys(newEdits[rowId]).length === 0) {
          delete newEdits[rowId];
        }
      }
    }
    updateTabState({ pendingEdits: newEdits });
  };

  const handleDrill = (id, e) => {
    e.preventDefault();
    const prefix = id.substring(0, 3);
    const objDef = (localCache.global || []).find(o => o.keyPrefix === prefix);
    const objName = objDef ? objDef.name : 'UnknownObject';
    const query = `SELECT FIELDS(ALL) FROM ${objName} WHERE Id = '${id}' LIMIT 200`;
    if (handleAddTab) handleAddTab(query, `Explore ${objName}`);
  };

  const objMatch = tab.state.lastSoql?.match(/\bFROM\s+([A-Za-z_][A-Za-z0-9_]*)/i);
  const objectName = objMatch ? objMatch[1] : null;
  const objDescribe = objectName ? localCache.sobjects[objectName] : null;

  const handleRowKeyDown = (rowId, e) => {
    const isDeleteCmd = isMac ? e.metaKey && e.key === 'Backspace' : e.key === 'Delete';
    if (canEdit && isDeleteCmd) {
      e.preventDefault();
      const newDeletes = new Set(tab.state.pendingDeletes);
      const newEdits = { ...tab.state.pendingEdits };
      if (newDeletes.has(rowId)) {
        newDeletes.delete(rowId);
      } else {
        newDeletes.add(rowId);
        delete newEdits[rowId];
      }
      updateTabState({ pendingDeletes: newDeletes, pendingEdits: newEdits });
    }
    if (e.key === ' ' || e.key === 'Spacebar') {
      e.preventDefault();
      updateTabState({ inspectedRowId: tab.state.inspectedRowId === rowId ? null : rowId });
    }
  };

  return (
    <div className="results-table-wrap advanced">
      <table className="results-table advanced">
        <thead>
          <tr>
            <th className="row-num">#</th>
            {columns.map(c => (
              <th key={c} onClick={() => handleSort(c)}>
                {c}
                {tab.state.sortCol === c ? (tab.state.sortDir === 1 ? ' ↑' : ' ↓') : ''}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sortedFlat.map((row, i) => {
            const isDeleted = tab.state.pendingDeletes.has(row.Id);
            const rowIdentifier = row.Id || i;
            const hasError = tab.state.rowErrors && tab.state.rowErrors[row.Id];
            return (
              <tr
                key={rowIdentifier}
                tabIndex={0}
                style={{
                  outline: 'none',
                  opacity: isDeleted ? 0.4 : 1,
                  textDecoration: isDeleted ? 'line-through' : 'none',
                  background:
                    tab.state.selectedRowId === rowIdentifier
                      ? 'var(--surface-solid)'
                      : hasError
                        ? 'rgba(239, 68, 68, 0.1)'
                        : undefined,
                  borderLeft: hasError ? '3px solid var(--danger)' : 'none',
                  cursor: 'pointer',
                }}
                title={hasError ? tab.state.rowErrors[row.Id] : undefined}
                onClick={() => updateTabState({ selectedRowId: rowIdentifier })}
                onKeyDown={e => row.Id && handleRowKeyDown(row.Id, e)}
              >
                <td className="row-num">{i + 1}</td>
                {columns.map(c => {
                  let v = row[c];
                  const isEdited =
                    row.Id &&
                    tab.state.pendingEdits[row.Id] &&
                    tab.state.pendingEdits[row.Id].hasOwnProperty(c);
                  if (isEdited) v = tab.state.pendingEdits[row.Id][c];

                  const isNull = v === null || v === undefined || v === '';
                  const isRelation = c.includes('.');
                  const editable = canEdit && c !== 'Id' && !isRelation && !isDeleted;

                  if (v && typeof v === 'object' && v.records) {
                    return (
                      <td
                        key={c}
                        style={{ background: isEdited ? 'rgba(255, 193, 7, 0.2)' : undefined }}
                      >
                        <details>
                          <summary
                            style={{ cursor: 'pointer', color: 'var(--accent)', fontWeight: 600 }}
                          >
                            {v.records.length} {c}
                          </summary>
                          <div
                            style={{
                              marginTop: '8px',
                              borderLeft: '2px solid var(--accent)',
                              paddingLeft: '8px',
                            }}
                          >
                            <ResultsTable
                              tab={{
                                state: {
                                  records: v.records,
                                  pendingEdits: {},
                                  pendingDeletes: new Set(),
                                  lastSoql: '',
                                },
                              }}
                              isMac={isMac}
                              org={org}
                              updateTabState={() => {}}
                              handleAddTab={handleAddTab}
                            />
                          </div>
                        </details>
                      </td>
                    );
                  }

                  const isIdDrillable =
                    !isEdited && !isNull && typeof v === 'string' && /^[a-zA-Z0-9]{15,18}$/.test(v);
                  const isEditingThis =
                    editingCell && editingCell.rowId === row.Id && editingCell.col === c;

                  let cellContent;
                  if (isEditingThis) {
                    const fieldDef = objDescribe?.fields?.find(f => f.name === c);
                    if (fieldDef?.type === 'boolean') {
                      cellContent = (
                        <input
                          autoFocus
                          type="checkbox"
                          defaultChecked={v === true || v === 'true'}
                          onBlur={e => finishEdit(row.Id, c, e.target.checked)}
                        />
                      );
                    } else if (fieldDef?.type === 'picklist') {
                      cellContent = (
                        <select
                          autoFocus
                          defaultValue={v}
                          onBlur={e => finishEdit(row.Id, c, e.target.value)}
                        >
                          <option value="">--None--</option>
                          {fieldDef.picklistValues.map(p => (
                            <option key={p.value} value={p.value}>
                              {p.label}
                            </option>
                          ))}
                        </select>
                      );
                    } else if (fieldDef?.type === 'date' || fieldDef?.type === 'datetime') {
                      cellContent = (
                        <input
                          autoFocus
                          type={fieldDef.type === 'date' ? 'date' : 'datetime-local'}
                          defaultValue={v ? String(v).substring(0, 16) : ''}
                          onBlur={e => finishEdit(row.Id, c, e.target.value)}
                        />
                      );
                    } else {
                      cellContent = (
                        <input
                          autoFocus
                          type="text"
                          defaultValue={v || ''}
                          onBlur={e => finishEdit(row.Id, c, e.target.value)}
                          onKeyDown={e => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              e.target.blur();
                            }
                          }}
                        />
                      );
                    }
                  } else if (isIdDrillable) {
                    cellContent = (
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '4px',
                        }}
                      >
                        <span style={{ flex: 1 }}>{v}</span>
                        <div style={{ display: 'flex', gap: '4px' }}>
                          <button
                            className="btn btn-ghost"
                            style={{
                              padding: '0 4px',
                              height: '20px',
                              minHeight: '0',
                              fontSize: '12px',
                              display: 'flex',
                              alignItems: 'center',
                              color: 'var(--text-color)',
                            }}
                            onClick={e => {
                              e.stopPropagation();
                              if (org && org.instanceUrl) {
                                window.open(`${org.instanceUrl}/${v}`, '_blank');
                              }
                            }}
                            title="Open record in Salesforce"
                            aria-label="Open record in Salesforce"
                          >
                            <Icon name="external" size={12} />
                          </button>
                          <button
                            className="btn btn-ghost"
                            style={{
                              padding: '0 4px',
                              height: '20px',
                              minHeight: '0',
                              fontSize: '13px',
                              display: 'flex',
                              alignItems: 'center',
                              color: 'var(--accent)',
                            }}
                            onClick={e => handleDrill(v, e)}
                            title="Query all fields of this record"
                            aria-label="Query all fields of this record"
                          >
                            <Icon name="arrowRight" size={12} />
                          </button>
                        </div>
                      </div>
                    );
                  } else {
                    if (v === true || v === 'true') {
                      cellContent = <span style={{ color: 'var(--success)' }}>true</span>;
                    } else if (v === false || v === 'false') {
                      cellContent = <span style={{ color: 'var(--text-faint)' }}>false</span>;
                    } else if (isNull) {
                      cellContent = <span className="cell-null">null</span>;
                    } else if (
                      gridPrefs.dateDisplay !== 'raw' &&
                      typeof v === 'string' &&
                      SF_DATETIME.test(v)
                    ) {
                      cellContent = <span className="cell-date">{formatDateTime(v)}</span>;
                    } else {
                      cellContent = String(v);
                    }
                  }

                  return (
                    <td
                      key={c}
                      title={isNull ? 'null' : String(v)}
                      style={{
                        background: isEdited ? 'rgba(255, 193, 7, 0.2)' : undefined,
                        outline: 'none',
                      }}
                      className={[
                        typeof v === 'number' ? 'cell-num' : '',
                        copiedCell === `${rowIdentifier}|${c}` ? 'cell-copied' : '',
                      ].join(' ')}
                      onClick={e => {
                        // Alt+click copies the raw value without entering edit mode.
                        if (!e.altKey) return;
                        e.preventDefault();
                        e.stopPropagation();
                        navigator.clipboard.writeText(isNull ? '' : String(v));
                        setCopiedCell(`${rowIdentifier}|${c}`);
                        setTimeout(() => setCopiedCell(null), 700);
                      }}
                      onDoubleClick={() => {
                        if (editable) {
                          setEditingCell({ rowId: row.Id, col: c });
                        } else {
                          navigator.clipboard.writeText(isNull ? '' : String(v));
                          setCopiedCell(`${rowIdentifier}|${c}`);
                          setTimeout(() => setCopiedCell(null), 700);
                        }
                      }}
                    >
                      {cellContent}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ---------------- Save Modal ----------------
function SaveModal({ soql, org, onClose, onSuccess }) {
  const { toast } = useApp();
  const [name, setName] = useState('');
  const [tags, setTags] = useState('');

  const handleSave = async () => {
    if (!name.trim()) {
      toast('Give the query a name first.', 'error');
      return;
    }
    const tagArray = tags
      .split(',')
      .map(t => t.trim())
      .filter(Boolean);
    await storage.saveSavedQuery({
      id: crypto.randomUUID(),
      name: name.trim(),
      soql,
      orgId: org.id,
      tags: tagArray,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    toast('Query saved.', 'success');
    onSuccess();
  };

  return (
    <Modal onClose={onClose}>
      <h2>Save query</h2>
      <div className="form-row">
        <label>Name</label>
        <input
          placeholder="e.g. Accounts created this week"
          autoFocus
          value={name}
          onChange={e => setName(e.target.value)}
        />
      </div>
      <div className="form-row">
        <label>Tags (comma separated, optional)</label>
        <input
          placeholder="reporting, accounts"
          value={tags}
          onChange={e => setTags(e.target.value)}
        />
      </div>
      <div className="form-row">
        <label>SOQL</label>
        <textarea
          className="soql-editor mono"
          style={{ minHeight: '80px' }}
          readOnly
          value={soql}
        />
      </div>
      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose}>
          Cancel
        </button>
        <button className="btn btn-primary" onClick={handleSave}>
          Save
        </button>
      </div>
    </Modal>
  );
}

// ---------------- Pending Edits Diff Modal ----------------
function PendingDiffModal({ tab, onCommit, onClose, running }) {
  const { pendingEdits, pendingDeletes, records } = tab.state;
  const flatRecords = exportUtils.flattenRecords(records, true);

  const diffs = [];

  for (const [id, changes] of Object.entries(pendingEdits)) {
    const orig = flatRecords.find(r => r.Id === id) || {};
    for (const [field, newVal] of Object.entries(changes)) {
      diffs.push({
        id,
        field,
        oldVal: orig[field] === undefined || orig[field] === null ? '—' : String(orig[field]),
        newVal: newVal === null ? '—' : String(newVal),
        type: 'UPDATE',
      });
    }
  }

  for (const id of Array.from(pendingDeletes)) {
    const orig = flatRecords.find(r => r.Id === id) || {};
    diffs.push({
      id,
      field: 'RECORD',
      oldVal: orig.Name || orig.Subject || orig.Id || id,
      newVal: 'DELETED',
      type: 'DELETE',
    });
  }

  return (
    <Modal onClose={onClose}>
      <h2 style={{ fontSize: '16px', margin: '0 0 12px 0' }}>
        Review Pending Changes ({diffs.length})
      </h2>
      <p style={{ fontSize: '12px', color: 'var(--text-dim)', margin: '0 0 16px 0' }}>
        Review exact modifications below before committing them to Salesforce.
      </p>
      <div
        style={{
          maxHeight: '350px',
          overflowY: 'auto',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-md)',
          marginBottom: '16px',
        }}
      >
        <table className="results-table" style={{ width: '100%', fontSize: '12px' }}>
          <thead>
            <tr>
              <th>Type</th>
              <th>Record ID</th>
              <th>Field</th>
              <th>Original Value</th>
              <th>New Value</th>
            </tr>
          </thead>
          <tbody>
            {diffs.map((d, i) => (
              <tr key={i}>
                <td>
                  <span
                    className={`pill ${d.type === 'DELETE' ? 'pill-warn' : ''}`}
                    style={
                      d.type === 'UPDATE'
                        ? { background: 'var(--accent-bg)', color: 'var(--accent)' }
                        : {}
                    }
                  >
                    {d.type}
                  </span>
                </td>
                <td className="mono" style={{ fontSize: '11px' }}>
                  {d.id}
                </td>
                <td className="mono" style={{ fontWeight: 600 }}>
                  {d.field}
                </td>
                <td
                  style={{
                    color: 'var(--text-dim)',
                    textDecoration: d.type === 'DELETE' ? 'line-through' : 'none',
                  }}
                >
                  {d.oldVal}
                </td>
                <td
                  style={{
                    fontWeight: 600,
                    color: d.type === 'DELETE' ? 'var(--danger)' : 'var(--success)',
                  }}
                >
                  {d.newVal}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose} disabled={running}>
          Cancel
        </button>
        <button
          className="btn btn-primary"
          onClick={() => {
            onCommit();
            onClose();
          }}
          disabled={running}
        >
          {running ? 'Saving...' : 'Confirm & Save to Salesforce'}
        </button>
      </div>
    </Modal>
  );
}

// ---------------- Shortcuts Modal ----------------
function ShortcutsModal({ onClose, isMac }) {
  const mod = isMac ? '⌘' : 'Ctrl';
  const shortcuts = [
    { key: `${mod} + Enter`, desc: 'Execute active SOQL query' },
    { key: `${mod} + S`, desc: 'Commit pending row edits/deletions' },
    { key: `${mod} + Shift + F`, desc: 'Format SOQL' },
    { key: `${mod} + K`, desc: 'Open Global Command Palette' },
    { key: 'Space', desc: 'Toggle Record Inspector Quick Look' },
    { key: 'Ctrl + Space', desc: 'Trigger SOQL autocomplete suggestions' },
    { key: 'Delete / ⌘+Backspace', desc: 'Mark selected row for deletion' },
    { key: 'Esc', desc: 'Close active popups, modals, or Record Inspector' },
    { key: `${isMac ? '⌥' : 'Alt'} + Click`, desc: 'Copy a cell value' },
    { key: 'Double-click', desc: 'Edit a cell (or copy, if read-only)' },
    { key: `${isMac ? '⌥' : 'Alt'} + 1–9`, desc: 'Jump to another section' },
    { key: '?', desc: 'Open Keyboard Shortcuts cheat sheet' },
  ];

  return (
    <Modal onClose={onClose}>
      <h2
        style={{
          fontSize: '16px',
          margin: '0 0 16px 0',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
        }}
      >
        <Icon name="keyboard" /> Keyboard shortcuts
      </h2>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: '10px 16px',
          fontSize: '12.5px',
          marginBottom: '20px',
        }}
      >
        {shortcuts.map((s, i) => (
          <div
            key={i}
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '6px 8px',
              background: 'var(--surface-solid)',
              borderRadius: '6px',
              border: '1px solid var(--border-soft)',
            }}
          >
            <span style={{ color: 'var(--text-dim)' }}>{s.desc}</span>
            <kbd
              style={{
                background: 'var(--bg)',
                border: '1px solid var(--border)',
                padding: '2px 6px',
                borderRadius: '4px',
                fontFamily: 'var(--font-mono)',
                fontSize: '11px',
                fontWeight: 600,
              }}
            >
              {s.key}
            </kbd>
          </div>
        ))}
      </div>
      <div className="modal-actions">
        <button
          className="btn btn-primary"
          onClick={onClose}
          style={{ width: '100%', justifyContent: 'center' }}
        >
          Got it
        </button>
      </div>
    </Modal>
  );
}
