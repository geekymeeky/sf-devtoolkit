import React, { useState, useEffect, useRef, useCallback } from 'react';
import * as storage from "../../lib/storage.js";
import * as sfClient from "../../lib/sfClient.js";
import * as ac from "../../lib/soqlAutocomplete.js";
import * as exportUtils from "../../lib/exportUtils.js";

const DEFAULT_QUERY = "SELECT Id, Name\nFROM Account\nORDER BY CreatedDate DESC\nLIMIT 50";
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

let pendingQuery = null;
export function setPendingQuery(soql) {
  pendingQuery = soql;
}

// ---------- Caret pixel position inside a <textarea> ----------
const MIRROR_PROPS = [
  "boxSizing", "width", "height", "overflowX", "overflowY",
  "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth", "borderStyle",
  "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
  "fontStyle", "fontVariant", "fontWeight", "fontSize", "lineHeight", "fontFamily",
  "textAlign", "textTransform", "textIndent", "letterSpacing", "wordSpacing", "tabSize", "whiteSpace", "wordWrap",
];
function getCaretCoords(textarea, position) {
  const div = document.createElement("div");
  const computed = getComputedStyle(textarea);
  MIRROR_PROPS.forEach((p) => (div.style[p] = computed[p]));
  div.style.position = "absolute";
  div.style.visibility = "hidden";
  div.style.whiteSpace = "pre-wrap";
  div.style.wordWrap = "break-word";
  div.style.left = "-9999px";
  div.style.top = "0";
  document.body.appendChild(div);
  div.textContent = textarea.value.substring(0, position);
  const span = document.createElement("span");
  span.textContent = textarea.value.substring(position) || ".";
  div.appendChild(span);
  const coords = {
    top: span.offsetTop - textarea.scrollTop,
    left: span.offsetLeft - textarea.scrollLeft,
  };
  document.body.removeChild(div);
  return coords;
}

function escapeHtmlLocal(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function exportFilenameBase(soql, org) {
  const m = soql.match(/\bFROM\s+([A-Za-z_][A-Za-z0-9_]*)/i);
  const obj = m ? m[1] : "query";
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  return `${org.label.replace(/[^a-z0-9]+/gi, "_")}_${obj}_${stamp}`;
}

function Modal({ children, onClose }) {
  return (
    <div className="modal-backdrop" onClick={(e) => { if (e.target.className === 'modal-backdrop') onClose(); }}>
      <div className="modal-card">
        {children}
      </div>
    </div>
  );
}

// --- Local Cache ---
const localCache = { global: null, sobjects: {} };

export function QueryPanel({ ctx }) {
  const [org, setOrg] = useState(null);
  const [loading, setLoading] = useState(true);

  // Layout State
  const [sidebarVisible, setSidebarVisible] = useState(false);
  const [savedQueriesOpen, setSavedQueriesOpen] = useState(true);
  const [historyOpen, setHistoryOpen] = useState(true);

  // Data
  const [savedQueries, setSavedQueries] = useState([]);
  const [historyQueries, setHistoryQueries] = useState([]);

  // Tabs State
  const [tabs, setTabs] = useState([]);
  const [activeTabId, setActiveTabId] = useState(null);

  // Load Data
  const loadSidebarData = async (currentOrg) => {
    const allSaved = await storage.getSavedQueries();
    setSavedQueries(Object.values(allSaved).filter(q => q.orgId === currentOrg.id));
    const allHistory = await storage.getHistory();
    setHistoryQueries(allHistory.filter(q => q.orgId === currentOrg.id).slice(0, 50));
  };

  useEffect(() => {
    const init = async () => {
      setLoading(true);
      const activeOrg = await ctx.getActiveOrg();
      setOrg(activeOrg);
      if (activeOrg) {
        // Hydrate local cache
        const persisted = await storage.getMetadataCache(activeOrg.id);
        if (persisted.global && Date.now() - persisted.global.fetchedAt < CACHE_TTL_MS) {
          localCache.global = persisted.global.data.sobjects.map((o) => ({ name: o.name, label: o.label }));
        }
        for (const [name, entry] of Object.entries(persisted.sobjects || {})) {
          if (Date.now() - entry.fetchedAt < CACHE_TTL_MS) localCache.sobjects[name] = entry.data;
        }
        
        const ensureGlobalDescribe = async () => {
          if (localCache.global) return;
          try {
            const data = await sfClient.describeGlobal(activeOrg);
            await storage.setGlobalDescribeCache(activeOrg.id, data);
            localCache.global = data.sobjects.map((o) => ({ name: o.name, label: o.label }));
          } catch {}
        };
        ensureGlobalDescribe();

        await loadSidebarData(activeOrg);

        const draft = pendingQuery ?? (await storage.getDraftQuery(activeOrg.id)) ?? "";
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

  const createTab = (initialSoql = "") => {
    return {
      id: crypto.randomUUID(),
      name: `Query`, // Auto-naming will happen on run
      soql: initialSoql,
      state: { 
        records: [], nextRecordsUrl: null, totalSize: 0, lastSoql: "", 
        sortCol: null, sortDir: 1, error: null, durationMs: null, 
        pendingEdits: {}, pendingDeletes: new Set(), tooling: false, includeDeleted: false
      }
    };
  };

  const handleAddTab = (soql = DEFAULT_QUERY, name = "Query") => {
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
    setTabs(prev => prev.map(t => t.id === id ? { ...t, ...newProps } : t));
  };

  const updateTabState = (id, newStateProps) => {
    setTabs(prev => prev.map(t => t.id === id ? { ...t, state: { ...t.state, ...newStateProps } } : t));
  };

  if (loading) return <div style={{ padding: '24px' }}>Loading...</div>;

  if (!org) {
    return (
      <div className="empty-state">
        <h3>No org connected</h3>
        <p>Connect a Salesforce org to start querying. Your credentials stay on this device — nothing is sent anywhere but Salesforce.</p>
        <button className="btn btn-primary" style={{ marginTop: '8px' }} onClick={() => ctx.navigate("orgs")}>Connect an org</button>
      </div>
    );
  }

  const activeTab = tabs.find(t => t.id === activeTabId);

  return (
    <div className="query-workspace-split">
      <div className="query-workspace-sidebar" style={{ display: sidebarVisible ? 'flex' : 'none' }}>
        <div className="sidebar-header" style={{ cursor: 'pointer', userSelect: 'none' }} onClick={() => setSavedQueriesOpen(!savedQueriesOpen)}>
          {savedQueriesOpen ? "▼ Saved Queries" : "▶ Saved Queries"}
        </div>
        <div className="sidebar-content" style={{ display: savedQueriesOpen ? 'block' : 'none', flex: '0 0 auto', maxHeight: '40%' }}>
          {savedQueries.map(sq => (
            <div key={sq.id} className="sidebar-item" title={sq.soql} onDoubleClick={() => handleAddTab(sq.soql, sq.name)}>
              {sq.name}
            </div>
          ))}
        </div>
        
        <div className="sidebar-header" style={{ cursor: 'pointer', userSelect: 'none' }} onClick={() => setHistoryOpen(!historyOpen)}>
          {historyOpen ? "▼ History" : "▶ History"}
        </div>
        <div className="sidebar-content" style={{ display: historyOpen ? 'block' : 'none' }}>
          {historyQueries.length === 0 ? (
            <div className="sidebar-item-sub" style={{ padding: '10px 16px' }}>No query history yet</div>
          ) : (
            historyQueries.map(hq => (
              <div key={hq.id} className="sidebar-item" title={hq.soql} onDoubleClick={() => handleAddTab(hq.soql)}>
                <div>{hq.soql.replace(/\s+/g, " ").substring(0, 40) + "..."}</div>
                <div className="sidebar-item-sub">{new Date(hq.ranAt).toLocaleString()}</div>
              </div>
            ))
          )}
        </div>
      </div>

      <div className="query-workspace-main">
        <div className="query-tabs-bar">
          <div className="query-tab-add" style={{ marginRight: '4px', borderRight: '1px solid var(--border)' }} title="Toggle Sidebar" onClick={() => setSidebarVisible(!sidebarVisible)}>
            ◨
          </div>
          {tabs.map(tab => (
            <div key={tab.id} className={`query-tab ${tab.id === activeTabId ? 'active' : ''}`} onClick={() => setActiveTabId(tab.id)}>
              <div className="query-tab-title">{tab.name}</div>
              <div className="query-tab-close" onClick={(e) => handleCloseTab(tab.id, e)}>×</div>
            </div>
          ))}
          <div className="query-tab-add" onClick={() => handleAddTab()}>+</div>
        </div>
        
        <div className="query-tab-content">
          {activeTab && (
            <QueryTabContent 
              key={activeTab.id} 
              tab={activeTab} 
              org={org} 
              ctx={ctx} 
              updateTab={(props) => updateTab(activeTab.id, props)} 
              updateTabState={(props) => updateTabState(activeTab.id, props)}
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
function QueryTabContent({ tab, org, ctx, updateTab, updateTabState, handleAddTab, loadSidebarData }) {
  const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;
  const cmdKey = isMac ? "⌘" : "Ctrl";

  const textareaRef = useRef(null);
  
  const [running, setRunning] = useState(false);
  const [savingModal, setSavingModal] = useState(false);
  
  const [suggestVisible, setSuggestVisible] = useState(false);
  const [suggestions, setSuggestions] = useState([]);
  const [suggestIndex, setSuggestIndex] = useState(-1);
  const [suggestPos, setSuggestPos] = useState({ top: 0, left: 0 });

  const hasPendingChanges = Object.keys(tab.state.pendingEdits).length > 0 || tab.state.pendingDeletes.size > 0;

  // Describe helpers
  const ensureSObjectDescribe = async (name) => {
    if (!name || localCache.sobjects[name]) return localCache.sobjects[name] || null;
    try {
      const data = await sfClient.describeSObject(org, name);
      await storage.setSObjectDescribeCache(org.id, name, data);
      localCache.sobjects[name] = data;
      return data;
    } catch { return null; }
  };

  const describeLookup = (name) => {
    if (name === "__global__") return localCache.global || [];
    return localCache.sobjects[name] || null;
  };

  // Autocomplete logic
  const updateSuggestions = useCallback((currentText) => {
    if (!textareaRef.current) return;
    const cursor = textareaRef.current.selectionStart;
    const textToUse = typeof currentText === 'string' ? currentText : tab.soql;
    
    const missingObjects = new Set();
    const trackingDescribeLookup = (name) => {
        const res = describeLookup(name);
        if (!res && name && name !== "__global__") missingObjects.add(name);
        return res;
    };

    const result = ac.getSuggestions(textToUse, cursor, trackingDescribeLookup);
    setSuggestions(result.items);
    setSuggestIndex(result.items.length ? 0 : -1);
    setSuggestVisible(result.items.length > 0);

    if (result.items.length > 0) {
      const coords = getCaretCoords(textareaRef.current, cursor);
      setSuggestPos({ 
        top: coords.top + 20, 
        left: Math.min(coords.left, textareaRef.current.clientWidth - 240) 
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
             if (document.activeElement === textareaRef.current && textareaRef.current.selectionStart === cursor) {
                 updateSuggestions();
             }
        });
    }
  }, [tab.soql, org.id]);

  const applySuggestion = (item) => {
    if (!textareaRef.current) return;
    const textarea = textareaRef.current;
    const cursor = textarea.selectionStart;
    const before = tab.soql.slice(0, cursor);
    const after = tab.soql.slice(cursor);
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

  const handleRun = async () => {
    const soql = getStatementToRun();
    if (!soql) return;

    setRunning(true);
    updateTabState({ error: null });
    const start = performance.now();
    
    try {
      const page = await sfClient.query(org, soql, { tooling: tab.state.tooling, includeDeleted: tab.state.includeDeleted });
      const durationMs = Math.round(performance.now() - start);
      
      let name = tab.name;
      const m = soql.match(/\bFROM\s+([A-Za-z_][A-Za-z0-9_]*)/i);
      if (m && tab.name.startsWith("Query ")) name = m[1];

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
        pendingDeletes: new Set()
      });

      await storage.pushHistory({
        id: crypto.randomUUID(), orgId: org.id, soql,
        rowCount: page.totalSize ?? (page.records ? page.records.length : 0),
        ranAt: Date.now(), durationMs, success: true,
      });
      loadSidebarData();
    } catch (e) {
      updateTabState({
        error: e.message || "Query failed.", records: [], nextRecordsUrl: null
      });
      await storage.pushHistory({
        id: crypto.randomUUID(), orgId: org.id, soql, rowCount: 0,
        ranAt: Date.now(), durationMs: Math.round(performance.now() - start),
        success: false, error: e.message,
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
    let newTotalSize = tab.state.totalSize;

    // Process Edits
    for (const [id, changes] of Object.entries(tab.state.pendingEdits)) {
        try {
            await sfClient.updateRecord(org, objectName, id, changes);
            const rIdx = newRecords.findIndex(r => r.Id === id);
            if (rIdx >= 0) newRecords[rIdx] = { ...newRecords[rIdx], ...changes };
            delete newPendingEdits[id];
            successCount++;
        } catch(e) {
            ctx.toast(`Failed to update ${id}: ${e.message}`, "error");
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
            successCount++;
        } catch(e) {
            ctx.toast(`Failed to delete ${id}: ${e.message}`, "error");
            hasError = true;
            errorCount++;
        }
    }

    updateTabState({ records: newRecords, pendingEdits: newPendingEdits, pendingDeletes: newPendingDeletes, totalSize: newTotalSize });
    if (!hasError) {
      ctx.toast("Changes saved successfully", "success");
    } else if (successCount > 0) {
      ctx.toast(`Saved ${successCount} changes. Failed to save ${errorCount} items.`, "warning");
    }
    setRunning(false);
  };

  const handleKeyDown = (e) => {
    if (suggestVisible && suggestions.length) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSuggestIndex((suggestIndex + 1) % suggestions.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setSuggestIndex((suggestIndex - 1 + suggestions.length) % suggestions.length);
        return;
      }
      if (e.key === "Tab" || e.key === "Enter") {
        if (suggestIndex >= 0) {
          e.preventDefault();
          applySuggestion(suggestions[suggestIndex]);
          return;
        }
      }
      if (e.key === "Escape") {
        setSuggestVisible(false);
        return;
      }
    }

    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      handleRun();
    }
    if ((e.metaKey || e.ctrlKey) && e.key === "t") {
      e.preventDefault();
      handleAddTab();
    }
    if ((e.metaKey || e.ctrlKey) && e.key === "s") {
      e.preventDefault();
      if (hasPendingChanges && !running) handleCommit();
    }
  };

  // Close suggestions on outside click
  useEffect(() => {
    const handler = (e) => {
      if (!e.target.closest('.soql-editor-wrap')) setSuggestVisible(false);
    };
    document.addEventListener("click", handler);
    return () => document.removeEventListener("click", handler);
  }, []);

  // Global keyboard shortcuts (Cmd+S to save)
  useEffect(() => {
    const handler = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "s") {
        e.preventDefault();
        if (hasPendingChanges && !running) handleCommit();
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [hasPendingChanges, running, handleCommit]);

  return (
    <>
      <div className="query-toolbar">
        <button className="btn btn-primary" disabled={running} onClick={handleRun}>
          {running ? "Running…" : <>▶ Run <span className='kbd' style={{ marginLeft: '6px' }}>{cmdKey}+↵</span></>}
        </button>
        {hasPendingChanges && (
          <button className="btn btn-primary" style={{ background: 'var(--accent)', color: 'white' }} disabled={running} onClick={handleCommit}>
            {running ? "Saving..." : "Commit Changes"}
          </button>
        )}
        <button className="btn btn-ghost" onClick={() => setSavingModal(true)}>☆ Save query</button>
        <button className="btn btn-ghost" onClick={() => { updateTab({ soql: "" }); textareaRef.current?.focus(); }}>Clear</button>
        <div style={{ display: 'flex', gap: '16px', marginLeft: '8px' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--text-dim)' }}>
            <input type="checkbox" style={{ width: 'auto' }} checked={tab.state.tooling || false} onChange={(e) => updateTabState({ tooling: e.target.checked })} /> Tooling API
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--text-dim)' }}>
            <input type="checkbox" style={{ width: 'auto' }} checked={tab.state.includeDeleted || false} onChange={(e) => updateTabState({ includeDeleted: e.target.checked })} /> Include Deleted
          </label>
        </div>
        <div className="spacer"></div>
        <button className="btn btn-ghost btn-sm" disabled={tab.state.records.length === 0} onClick={() => exportUtils.downloadCsv(tab.state.records, exportFilenameBase(tab.state.lastSoql, org))}>⬇ CSV</button>
        <button className="btn btn-ghost btn-sm" disabled={tab.state.records.length === 0} onClick={() => exportUtils.downloadJson(tab.state.records, exportFilenameBase(tab.state.lastSoql, org))}>⬇ JSON</button>
      </div>

      <div className="soql-editor-wrap">
        <CustomSoqlEditor 
          textareaRef={textareaRef}
          value={tab.soql}
          onChange={(e) => { updateTab({ soql: e.target.value }); updateSuggestions(e.target.value); }}
          onKeyDown={handleKeyDown}
          onClick={() => updateSuggestions()}
          onKeyUp={(e) => {
              if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) updateSuggestions();
          }}
        />
        {suggestVisible && (
          <div className="suggest-popup" style={{ top: suggestPos.top, left: suggestPos.left }}>
            {suggestions.map((item, i) => (
              <div key={i} className={`suggest-item ${i === suggestIndex ? 'active' : ''}`} onMouseDown={(e) => { e.preventDefault(); applySuggestion(item); }}>
                <span className="s-label">{item.label}</span>
                <span className="s-detail">{item.detail || ""}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {tab.state.error && (
        <div style={{ marginTop: '10px', padding: '10px 12px', border: '1px solid var(--danger-bg)', background: 'var(--danger-bg)', color: 'var(--danger)', borderRadius: 'var(--radius-md)', fontSize: '12.5px' }}>
          {tab.state.error}
        </div>
      )}

      {!tab.state.error && (
        <>
          <div className="results-meta">
            {tab.state.records.length > 0 && (
              <>
                <span><strong>{tab.state.totalSize.toLocaleString()}</strong> total</span>
                <span><strong>{tab.state.records.length.toLocaleString()}</strong> loaded</span>
                {tab.state.durationMs !== undefined && <span><strong>{tab.state.durationMs}</strong> ms</span>}
              </>
            )}
          </div>
          
          <ResultsTable tab={tab} updateTabState={updateTabState} isMac={isMac} org={org} ctx={ctx} />

          {tab.state.nextRecordsUrl && (
            <div style={{ display: 'flex', gap: '8px', marginTop: '10px' }}>
              <button className="btn btn-sm" disabled={running} onClick={async () => {
                setRunning(true);
                try {
                  const page = await sfClient.queryMore(org, tab.state.nextRecordsUrl);
                  updateTabState({ records: [...tab.state.records, ...(page.records || [])], nextRecordsUrl: page.nextRecordsUrl || null });
                } catch (e) {
                  ctx.toast(e.message || "Failed to load more.", "error");
                }
                setRunning(false);
              }}>Load next 2,000 →</button>
              <button className="btn btn-sm btn-ghost" disabled={running} onClick={async () => {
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
                if (currentUrl) ctx.toast("Reached safety limit of 50,000 rows. Click again to load more.", "warning");
                setRunning(false);
              }}>Load all remaining</button>
            </div>
          )}
        </>
      )}

      {savingModal && (
        <SaveModal 
          soql={tab.soql} 
          org={org} 
          ctx={ctx} 
          onClose={() => setSavingModal(false)} 
          onSuccess={() => { setSavingModal(false); loadSidebarData(); }} 
        />
      )}
    </>
  );
}

// ---------------- Custom Syntax Highlighting Editor ----------------
const SOQL_TOKENS = /('[^'\\]*(?:\\.[^'\\]*)*')|\b(SELECT|FROM|WHERE|AND|OR|NOT|ORDER BY|GROUP BY|LIMIT|OFFSET|IN|NOT IN|LIKE|INCLUDES|EXCLUDES|NULL|TRUE|FALSE|ASC|DESC|NULLS FIRST|NULLS LAST|WITH SECURITY_ENFORCED|USING SCOPE|FOR VIEW|FOR REFERENCE|TODAY|YESTERDAY|THIS_WEEK|LAST_WEEK|THIS_MONTH|LAST_MONTH|THIS_YEAR|LAST_YEAR|LAST_N_DAYS:|NEXT_N_DAYS:|FIND|RETURNING|IN ALL FIELDS|IN EMAIL FIELDS|IN NAME FIELDS|IN PHONE FIELDS|IN SIDEBAR FIELDS|Mine|Everything|Delegated|My_Territory|My_Team_Territory|Team|TYPEOF|WHEN|THEN|ELSE|END)\b|\b(COUNT|SUM|AVG|MIN|MAX|DISTINCT|convertTimezone|convertCurrency|FORMAT|DAY_ONLY)\b|\b(\d+)\b/gi;

function highlightSOQL(code) {
  if (!code) return "";
  let html = code
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  html = html.replace(SOQL_TOKENS, (match, str, kw, fn, num) => {
    if (str) return `<span style="color: #A3E635;">${str}</span>`;
    if (kw) return `<span style="color: #38BDF8; font-weight: bold;">${kw}</span>`;
    if (fn) return `<span style="color: #FBBF24;">${fn}</span>`;
    if (num) return `<span style="color: #F87171;">${num}</span>`;
    return match;
  });

  // Fix trailing newline rendering in <pre>
  return html + (code.endsWith('\n') ? ' ' : '');
}

function CustomSoqlEditor({ value, onChange, onKeyDown, onClick, onKeyUp, textareaRef }) {
  const preRef = useRef(null);
  
  const handleScroll = (e) => {
    if (preRef.current) {
      preRef.current.scrollTop = e.target.scrollTop;
      preRef.current.scrollLeft = e.target.scrollLeft;
    }
  };

  return (
    <div className="soql-editor mono" style={{ position: 'relative', padding: 0, overflow: 'hidden', display: 'flex', flex: 1 }}>
      <pre 
        ref={preRef}
        style={{ 
          position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, 
          margin: 0, padding: '12px', pointerEvents: 'none', 
          color: 'var(--text)',
          whiteSpace: 'pre-wrap', wordBreak: 'break-word', wordWrap: 'break-word',
          overflow: 'hidden',
          fontFamily: 'inherit', fontSize: 'inherit', lineHeight: 'inherit'
        }}
        dangerouslySetInnerHTML={{ __html: highlightSOQL(value) }}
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
          position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
          margin: 0, padding: '12px',
          color: 'transparent',
          background: 'transparent',
          caretColor: 'var(--text)',
          resize: 'none',
          outline: 'none',
          border: 'none',
          fontFamily: 'inherit', fontSize: 'inherit', lineHeight: 'inherit',
          whiteSpace: 'pre-wrap', wordBreak: 'break-word', wordWrap: 'break-word',
        }}
      />
    </div>
  );
}

// ---------------- Results Table Component ----------------
function ResultsTable({ tab, updateTabState, isMac, org, ctx }) {
  if (tab.state.records.length === 0 && tab.state.lastSoql) {
    return <div className="results-table-wrap advanced"><div className="empty-state" style={{border:'none'}}><p>Query ran but returned no rows.</p></div></div>;
  }
  if (tab.state.records.length === 0) return <div className="results-table-wrap advanced" />;

  const flatAll = exportUtils.flattenRecords(tab.state.records);
  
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

  const columns = [];
  const seen = new Set();
  for (const row of flatAll) {
    for (const k of Object.keys(row)) {
      if (!seen.has(k)) { seen.add(k); columns.push(k); }
    }
  }

  const canEdit = columns.includes('Id');

  const handleSort = (c) => {
    const newDir = tab.state.sortCol === c ? -tab.state.sortDir : 1;
    updateTabState({ sortCol: c, sortDir: newDir });
  };

  const handleCellBlur = (rowId, col, e) => {
    let newVal = e.target.textContent.trim();
    if (newVal === "—" || newVal === "") newVal = null;
    
    const row = tab.state.records.find(r => r.Id === rowId);
    let origVal = row ? row[col] : null;
    let strOrig = origVal === null || origVal === undefined ? null : String(origVal);

    const newEdits = { ...tab.state.pendingEdits };
    
    if (newVal !== strOrig) {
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

  const handleRowKeyDown = (rowId, e) => {
    const isDeleteCmd = isMac ? (e.metaKey && e.key === "Backspace") : (e.key === "Delete");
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
  };

  return (
    <div className="results-table-wrap advanced">
      <table className="results-table advanced">
        <thead>
          <tr>
            <th className="row-num">#</th>
            {columns.map(c => (
              <th key={c} onClick={() => handleSort(c)}>
                {c}{tab.state.sortCol === c ? (tab.state.sortDir === 1 ? " ↑" : " ↓") : ""}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sortedFlat.map((row, i) => {
            const isDeleted = tab.state.pendingDeletes.has(row.Id);
            return (
              <tr key={row.Id || i} tabIndex={0} style={{ outline: 'none', opacity: isDeleted ? 0.4 : 1, textDecoration: isDeleted ? 'line-through' : 'none' }} onKeyDown={(e) => row.Id && handleRowKeyDown(row.Id, e)}>
                <td className="row-num">{i + 1}</td>
                {columns.map(c => {
                  let v = row[c];
                  const isEdited = row.Id && tab.state.pendingEdits[row.Id] && tab.state.pendingEdits[row.Id].hasOwnProperty(c);
                  if (isEdited) v = tab.state.pendingEdits[row.Id][c];
                  
                  const isNull = v === null || v === undefined || v === "";
                  const isRelation = c.includes('.');
                  const editable = canEdit && c !== 'Id' && !isRelation && !isDeleted;

                  return (
                    <td 
                      key={c} 
                      title={isNull ? "" : String(v)}
                      style={{ background: isEdited ? "rgba(255, 193, 7, 0.2)" : undefined, outline: 'none' }}
                      className={!isEdited && isNull ? "cell-null" : ""}
                      contentEditable={editable ? "true" : "false"}
                      suppressContentEditableWarning={true}
                      onBlur={(e) => editable && handleCellBlur(row.Id, c, e)}
                      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.target.blur(); } }}
                      onDoubleClick={() => {
                        navigator.clipboard.writeText(String(v));
                        ctx.toast("Copied cell value", "success");
                      }}
                    >
                      {isNull ? "—" : String(v)}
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
function SaveModal({ soql, org, ctx, onClose, onSuccess }) {
  const [name, setName] = useState("");
  const [tags, setTags] = useState("");

  const handleSave = async () => {
    if (!name.trim()) {
      ctx.toast("Give the query a name first.", "error");
      return;
    }
    const tagArray = tags.split(",").map(t => t.trim()).filter(Boolean);
    await storage.saveSavedQuery({
      id: crypto.randomUUID(),
      name: name.trim(),
      soql,
      orgId: org.id,
      tags: tagArray,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    ctx.toast("Query saved.", "success");
    onSuccess();
  };

  return (
    <Modal onClose={onClose}>
      <h2>Save query</h2>
      <div className="form-row">
        <label>Name</label>
        <input placeholder="e.g. Accounts created this week" autoFocus value={name} onChange={e => setName(e.target.value)} />
      </div>
      <div className="form-row">
        <label>Tags (comma separated, optional)</label>
        <input placeholder="reporting, accounts" value={tags} onChange={e => setTags(e.target.value)} />
      </div>
      <div className="form-row">
        <label>SOQL</label>
        <textarea className="soql-editor mono" style={{ minHeight: '80px' }} readOnly value={soql} />
      </div>
      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" onClick={handleSave}>Save</button>
      </div>
    </Modal>
  );
}
