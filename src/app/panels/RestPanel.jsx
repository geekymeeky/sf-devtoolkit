// REST Explorer: requests, templates, history, anonymous Apex and debug logs.
import React, { useState, useEffect } from 'react';
import { useApp } from '../AppContext.jsx';
import { Icon } from '../icons.jsx';
import * as sfClient from '../../lib/sfClient.js';
import { ensureTraceFlag, traceFlagExpiry } from '../../lib/debugLogs.js';

/** Keep only USER_DEBUG entries (including their continuation lines). */
function userDebugLines(log) {
  const out = [];
  let keep = false;
  for (const line of log.split('\n')) {
    if (/^\d{2}:\d{2}:\d{2}\.\d+ \(\d+\)\|/.test(line)) keep = line.includes('|USER_DEBUG|');
    if (keep) out.push(line);
  }
  return out.join('\n') || '(No System.debug output in this log.)';
}
import { inferSchemaFromJson, generateApexFromSchema } from '../../lib/apexGenerator.js';
import { JsonTreeView } from './rest/JsonTree.jsx';
import { Modal } from './rest/Modal.jsx';
import { highlightLog, CustomCodeEditor } from './rest/codeEditor.jsx';
import { getMethodColor, TEMPLATE_API_VERSION, STANDARD_TEMPLATES } from './rest/templates.js';

export function RestPanel() {
  const { toast, navigate, getActiveOrg, confirmWrite } = useApp();
  const [org, setOrg] = useState(null);
  const [method, setMethod] = useState('GET');
  const [path, setPath] = useState('');
  const [reqBody, setReqBody] = useState('{\n  "Name": "New Account"\n}');
  const [urlFocused, setUrlFocused] = useState(false);

  const isApexMode = (path || '').toLowerCase().includes('/executeanonymous');

  // Dynamic parameters & headers
  const [queryParams, setQueryParams] = useState([{ key: '', value: '' }]);
  const [headers, setHeaders] = useState([
    { key: 'Content-Type', value: 'application/json' },
    { key: '', value: '' },
  ]);

  // Response states
  const [loading, setLoading] = useState(false);
  const [resBody, setResBody] = useState('');
  const [resStatus, setResStatus] = useState(null);
  const [resStatusText, setResStatusText] = useState('');
  const [resHeaders, setResHeaders] = useState([]);
  const [resSize, setResSize] = useState('');
  const [resTime, setResTime] = useState(null);
  const [parsedJson, setParsedJson] = useState(null);
  const [errorText, setErrorText] = useState('');
  const [debugLogText, setDebugLogText] = useState('');
  const [debugOnly, setDebugOnly] = useState(false);
  const [isSettingUpTraceFlag, setIsSettingUpTraceFlag] = useState(false);

  // Resizable Panels
  const [sidebarWidth, setSidebarWidth] = useState(280);
  const [responseWidth, setResponseWidth] = useState(400);

  const startSidebarResize = React.useCallback(
    mouseDownEvent => {
      mouseDownEvent.preventDefault();
      const startWidth = sidebarWidth;
      const startX = mouseDownEvent.clientX;

      const onMouseMove = mouseMoveEvent => {
        const newWidth = startWidth + (mouseMoveEvent.clientX - startX);
        setSidebarWidth(Math.max(200, Math.min(newWidth, window.innerWidth * 0.4)));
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
    [sidebarWidth]
  );

  const startResponseResize = React.useCallback(
    mouseDownEvent => {
      mouseDownEvent.preventDefault();
      const startWidth = responseWidth;
      const startX = mouseDownEvent.clientX;

      const onMouseMove = mouseMoveEvent => {
        const newWidth = startWidth - (mouseMoveEvent.clientX - startX);
        setResponseWidth(Math.max(250, Math.min(newWidth, window.innerWidth * 0.6)));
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
    [responseWidth]
  );

  // Navigation tabs
  const [activeMiddleTab, setActiveMiddleTab] = useState('params');
  const [activeRightTab, setActiveRightTab] = useState('response');
  const [activeSnippetLang, setActiveSnippetLang] = useState('curl');
  const [responseViewMode, setResponseViewMode] = useState('pretty');

  // History states
  const [restHistory, setRestHistory] = useState([]);
  const [historySearchText, setHistorySearchText] = useState('');
  const [activeTemplateId, setActiveTemplateId] = useState(null);
  const [activeHistoryId, setActiveHistoryId] = useState(null);
  const [rawResponseBytes, setRawResponseBytes] = useState(0);
  const [forcePretty, setForcePretty] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [responseCollapsed, setResponseCollapsed] = useState(false);

  // Schema builder modals
  const [schemaModal, setSchemaModal] = useState(null);
  const [apexModal, setApexModal] = useState(null);

  // Initialize & Load Draft
  useEffect(() => {
    const init = async () => {
      const activeOrg = await getActiveOrg();
      setOrg(activeOrg);
      if (activeOrg) {
        // Load rest history and layout preferences
        const data = await new Promise(r =>
          chrome.storage.local.get(
            ['restHistory', 'restSidebarCollapsed', 'restResponseCollapsed'],
            r
          )
        );
        setRestHistory(data.restHistory || []);
        setSidebarCollapsed(!!data.restSidebarCollapsed);
        setResponseCollapsed(!!data.restResponseCollapsed);

        // Load active draft state for this org
        const draftKey = `restDraft_${activeOrg.id}`;
        const draftData = await new Promise(r => chrome.storage.local.get([draftKey], r));
        const draft = draftData[draftKey];
        if (draft) {
          setMethod(draft.method || 'GET');
          setPath(draft.path || '');
          setReqBody(draft.reqBody || '{\n  "Name": "New Account"\n}');
          setHeaders(
            draft.headers || [
              { key: 'Content-Type', value: 'application/json' },
              { key: '', value: '' },
            ]
          );
          setQueryParams(draft.queryParams || [{ key: '', value: '' }]);
        } else {
          // Default fallback
          setMethod('GET');
          sfClient.dataPath('/limits').then(handleUrlChange);
        }
      }
    };
    init();
  }, []);

  // Scoped Auto-Save Working State
  useEffect(() => {
    if (!org) return;
    const saveDraft = async () => {
      const draftKey = `restDraft_${org.id}`;
      await chrome.storage.local.set({
        [draftKey]: {
          method,
          path,
          reqBody,
          headers,
          queryParams,
        },
      });
    };
    const timer = setTimeout(saveDraft, 400);
    return () => clearTimeout(timer);
  }, [org, method, path, reqBody, headers, queryParams]);

  // Persist Layout Preferences
  useEffect(() => {
    chrome.storage.local.set({
      restSidebarCollapsed: sidebarCollapsed,
      restResponseCollapsed: responseCollapsed,
    });
  }, [sidebarCollapsed, responseCollapsed]);

  // Sync URL Path changes to Query Params input table
  const handleUrlChange = newUrl => {
    setPath(newUrl);
    const qIndex = newUrl.indexOf('?');
    if (qIndex !== -1) {
      const search = newUrl.slice(qIndex + 1);
      const params = new URLSearchParams(search);
      const parsed = [];
      for (const [key, value] of params.entries()) {
        parsed.push({ key, value });
      }
      parsed.push({ key: '', value: '' }); // tail empty
      setQueryParams(parsed);
    } else {
      setQueryParams([{ key: '', value: '' }]);
    }
  };

  // Sync Query Params inputs to URL Path
  const handleParamChange = (index, field, val) => {
    const updated = [...queryParams];
    updated[index][field] = val;

    // Add trailing blank row
    if (index === updated.length - 1 && (updated[index].key || updated[index].value)) {
      updated.push({ key: '', value: '' });
    }

    setQueryParams(updated);

    const activeParams = updated.filter(p => p.key.trim() !== '');
    const qIndex = path.indexOf('?');
    const base = qIndex !== -1 ? path.slice(0, qIndex) : path;
    if (activeParams.length > 0) {
      const searchParams = new URLSearchParams();
      activeParams.forEach(p => searchParams.append(p.key, p.value));
      setPath(base + '?' + searchParams.toString());
    } else {
      setPath(base);
    }
  };

  const handleRemoveParam = index => {
    const updated = queryParams.filter((_, i) => i !== index);
    if (updated.length === 0) {
      updated.push({ key: '', value: '' });
    }
    setQueryParams(updated);

    const activeParams = updated.filter(p => p.key.trim() !== '');
    const qIndex = path.indexOf('?');
    const base = qIndex !== -1 ? path.slice(0, qIndex) : path;
    if (activeParams.length > 0) {
      const searchParams = new URLSearchParams();
      activeParams.forEach(p => searchParams.append(p.key, p.value));
      setPath(base + '?' + searchParams.toString());
    } else {
      setPath(base);
    }
  };

  // Headers management
  const handleHeaderChange = (index, field, val) => {
    const updated = [...headers];
    updated[index][field] = val;
    if (index === updated.length - 1 && (updated[index].key || updated[index].value)) {
      updated.push({ key: '', value: '' });
    }
    setHeaders(updated);
  };

  const handleRemoveHeader = index => {
    const updated = headers.filter((_, i) => i !== index);
    if (updated.length === 0) {
      updated.push({ key: '', value: '' });
    }
    setHeaders(updated);
  };

  // Format bytes helper
  const formatBytes = bytes => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  // Execution
  const handleSetupTraceFlag = async () => {
    if (!org) return;
    setIsSettingUpTraceFlag(true);
    try {
      const { expires } = await ensureTraceFlag(org, 60);
      toast(
        `Debug logging is on until ${expires.toLocaleTimeString()}. Run your Apex again.`,
        'success'
      );
      setDebugLogText("Debug logging is now active. Hit 'Send' again to see your log here.");
    } catch (e) {
      toast('Could not turn on debug logging: ' + e.message, 'error');
    } finally {
      setIsSettingUpTraceFlag(false);
    }
  };

  const executeRequest = async () => {
    let p = path.trim() || '/services/data/';
    if (!p.startsWith('/')) p = '/' + p;
    setPath(p);

    let fetchPath = p;
    // Auto-inject anonymousBody for Apex if body is provided
    if (p.includes('/tooling/executeAnonymous') && reqBody.trim()) {
      try {
        const urlObj = new URL('https://dummy.com' + p);
        urlObj.searchParams.set('anonymousBody', reqBody.trim());
        fetchPath = urlObj.pathname + urlObj.search;
      } catch (e) {}
    }

    let body = undefined;
    if (
      !p.includes('/tooling/executeAnonymous') &&
      method !== 'GET' &&
      method !== 'DELETE' &&
      reqBody.trim()
    ) {
      try {
        body = JSON.parse(reqBody.trim());
      } catch (e) {
        setErrorText('Invalid Request Body JSON: ' + e.message);
        toast('Invalid JSON format in request body', 'error');
        return;
      }
    }

    if (sfClient.isMutatingRequest(method, fetchPath)) {
      const isApex = /executeAnonymous/i.test(fetchPath);
      const ok = await confirmWrite({
        org,
        title: isApex ? 'Run anonymous Apex?' : `Send ${method} request?`,
        summary: isApex
          ? 'Anonymous Apex runs with your permissions and can change any data.'
          : `${method} ${p}`,
        detail: isApex
          ? reqBody.trim().slice(0, 2000)
          : body
            ? JSON.stringify(body, null, 2).slice(0, 2000)
            : undefined,
        actionLabel: isApex ? 'Run Apex' : `Send ${method}`,
      });
      if (!ok) return;
      // Make sure the run produces a debug log (ported from the Apex auto-pilot branch).
      if (isApex) {
        try {
          if (!(await traceFlagExpiry(org))) await ensureTraceFlag(org, 30);
        } catch {
          /* logging is best-effort; the Apex still runs */
        }
      }
    }

    // Auto-expand response panel on request run for immediate feedback/inspection
    if (responseCollapsed) {
      setResponseCollapsed(false);
    }

    setLoading(true);
    setErrorText('');
    setResBody('');
    setParsedJson(null);
    setResHeaders([]);
    setResStatus(null);
    setResStatusText('');
    setDebugLogText('');

    // Construct headers object
    const customHeaders = {};
    headers.forEach(h => {
      if (h.key.trim() && h.key.toLowerCase() !== 'authorization') {
        customHeaders[h.key.trim()] = h.value;
      }
    });

    const start = performance.now();
    try {
      const res = await sfClient.authedFetch(org, fetchPath, {
        method,
        body,
        headers: customHeaders,
        raw: true,
      });
      const durationMs = Math.round(performance.now() - start);
      setResTime(durationMs);
      setResStatus(res.status);
      setResStatusText(res.statusText);

      // Parse headers
      const resHeadersList = [];
      res.headers.forEach((val, key) => {
        resHeadersList.push({ key, value: val });
      });
      setResHeaders(resHeadersList.sort((a, b) => a.key.localeCompare(b.key)));

      // Parse body size & content
      const text = await res.text();
      const rawBytes = new Blob([text]).size;
      setResSize(formatBytes(rawBytes));
      setRawResponseBytes(rawBytes);
      setForcePretty(false);

      let prettyText = text;
      try {
        const json = JSON.parse(text);
        prettyText = JSON.stringify(json, null, 2);
        setParsedJson(json);
        if (rawBytes > 150 * 1024) {
          setResponseViewMode('raw');
          toast('Large payload received. Defaulted to Raw view for tab stability.', 'warning');
        } else {
          setResponseViewMode('pretty');
        }
      } catch {
        setResponseViewMode('raw');
      }

      setResBody(prettyText || '(Empty Response)');

      if (!res.ok) {
        setErrorText(`HTTP ${res.status}: ${res.statusText}`);
      } else {
        toast('Request succeeded', 'success');

        // Auto-fetch debug log for Apex Mode
        if (p.toLowerCase().includes('/executeanonymous')) {
          try {
            const qRes = await sfClient.authedFetch(
              org,
              await sfClient.dataPath(
                `/tooling/query?q=SELECT+Id+FROM+ApexLog+ORDER+BY+StartTime+DESC+LIMIT+1`
              ),
              { method: 'GET' }
            );
            if (qRes.records && qRes.records.length > 0) {
              const logId = qRes.records[0].Id;
              const logRes = await sfClient.authedFetch(
                org,
                await sfClient.dataPath(`/tooling/sobjects/ApexLog/${logId}/Body/`),
                { method: 'GET', raw: true }
              );
              const logText = await logRes.text();
              setDebugLogText(logText);
              setResponseViewMode('debug');
            } else {
              setDebugLogText(
                'No debug log found. Please ensure you have an active TraceFlag setup in Salesforce for this user.'
              );
              setResponseViewMode('debug');
            }
          } catch (logErr) {
            setDebugLogText('Failed to retrieve debug log: ' + logErr.message);
          }
        }
      }

      // Add to history list
      await saveToHistory({ method, path: p, body: reqBody, headers });
    } catch (e) {
      const durationMs = Math.round(performance.now() - start);
      setResTime(durationMs);
      setResStatus('Error');
      setResStatusText(e.message || 'Failed');
      setResSize('0 B');
      setErrorText(e.message || 'Request failed.');
      toast(e.message || 'Request failed.', 'error');
    } finally {
      setLoading(false);
      setActiveRightTab('response');
    }
  };

  const handleKeyDown = e => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      executeRequest();
    }
  };

  // Save history
  const saveToHistory = async item => {
    const key = 'restHistory';
    const data = await new Promise(r => chrome.storage.local.get([key], r));
    const currentHistory = data[key] || [];

    // De-duplicate
    const filtered = currentHistory.filter(
      h => !(h.method === item.method && h.path === item.path)
    );
    const newItem = {
      id: Math.random().toString(36).substring(2, 9),
      method: item.method,
      path: item.path,
      body: item.body,
      headers: item.headers,
      timestamp: Date.now(),
    };

    filtered.unshift(newItem);
    if (filtered.length > 30) filtered.length = 30; // cap history size
    await new Promise(r => chrome.storage.local.set({ [key]: filtered }, r));

    setRestHistory(filtered);
    setActiveHistoryId(newItem.id);
    setActiveTemplateId(null);
  };

  const clearHistoryList = async () => {
    await new Promise(r => chrome.storage.local.remove('restHistory', r));
    setRestHistory([]);
    setActiveHistoryId(null);
    toast('History cleared', 'success');
  };

  // Selecting items
  const handleSelectTemplate = async template => {
    const v = await sfClient.apiVersion();
    const swap = str => (str ? str.split(TEMPLATE_API_VERSION).join(v) : str);
    const tpl = { ...template, path: swap(template.path), body: swap(template.body) };
    setActiveTemplateId(tpl.id);
    setActiveHistoryId(null);
    setMethod(tpl.method);
    handleUrlChange(tpl.path);
    if (tpl.body) {
      setReqBody(tpl.body);
    } else {
      setReqBody('{\n  "Name": "New Account"\n}');
    }
    setActiveMiddleTab(
      tpl.method === 'GET' && !(tpl.path || '').toLowerCase().includes('/executeanonymous')
        ? 'params'
        : 'body'
    );
  };

  const handleSelectHistory = hist => {
    setActiveHistoryId(hist.id);
    setActiveTemplateId(null);
    setMethod(hist.method);
    handleUrlChange(hist.path);
    if (hist.body) setReqBody(hist.body);
    if (hist.headers) setHeaders(hist.headers);
    setActiveMiddleTab(
      hist.method === 'GET' && !(hist.path || '').toLowerCase().includes('/executeanonymous')
        ? 'params'
        : 'body'
    );
  };

  // Apex wrapper generator handlers
  const handleGenerateApex = () => {
    if (!parsedJson) return;
    try {
      const schemaMap = inferSchemaFromJson(parsedJson, 'RootClass');
      const classes = Object.values(schemaMap).map(cls => ({
        ...cls,
        fields: cls.fields.map(f => ({ ...f })),
      }));
      setSchemaModal(classes);
    } catch (e) {
      toast('Failed to build schema: ' + e.message, 'error');
    }
  };

  const submitSchema = () => {
    const map = {};
    for (const cls of schemaModal) {
      map[cls.className] = cls;
    }
    const apexCode = generateApexFromSchema(map, 'RootClass');
    setSchemaModal(null);
    setApexModal(apexCode);
  };

  // Snippets Generator
  const getCurlSnippet = () => {
    if (!org) return '';
    let fetchPath = path;
    const isApexMode = (path || '').toLowerCase().includes('/executeanonymous');
    if (isApexMode && reqBody.trim()) {
      try {
        const urlObj = new URL('https://dummy.com' + path);
        urlObj.searchParams.set('anonymousBody', reqBody.trim());
        fetchPath = urlObj.pathname + urlObj.search;
      } catch (e) {}
    }

    let snippet = `curl -X ${method} "${org.instanceUrl}${fetchPath}" \\\n`;
    snippet += `  -H "Authorization: Bearer <sessionId>" \\\n`;
    const activeHeaders = headers.filter(h => h.key.trim() !== '');
    activeHeaders.forEach(h => {
      snippet += `  -H "${h.key.trim()}: ${h.value}" \\\n`;
    });
    if (!isApexMode && method !== 'GET' && method !== 'DELETE' && reqBody.trim()) {
      snippet += `  -d '${reqBody.replace(/'/g, "'\\''")}'`;
    } else {
      snippet = snippet.slice(0, -3); // trim trailing slash + newline
    }
    return snippet;
  };

  const getFetchSnippet = () => {
    if (!org) return '';
    let fetchPath = path;
    const isApexMode = (path || '').toLowerCase().includes('/executeanonymous');
    if (isApexMode && reqBody.trim()) {
      try {
        const urlObj = new URL('https://dummy.com' + path);
        urlObj.searchParams.set('anonymousBody', reqBody.trim());
        fetchPath = urlObj.pathname + urlObj.search;
      } catch (e) {}
    }

    const fetchHeaders = {
      Authorization: 'Bearer <sessionId>',
    };
    headers
      .filter(h => h.key.trim() !== '')
      .forEach(h => {
        fetchHeaders[h.key.trim()] = h.value;
      });
    const options = { method };
    if (Object.keys(fetchHeaders).length > 0) {
      options.headers = fetchHeaders;
    }
    if (!isApexMode && method !== 'GET' && method !== 'DELETE' && reqBody.trim()) {
      try {
        options.body = JSON.parse(reqBody);
      } catch {
        options.body = reqBody;
      }
    }
    return `fetch("${org.instanceUrl}${fetchPath}", ${JSON.stringify(options, null, 2)})\n  .then(res => res.json())\n  .then(console.log)\n  .catch(console.error);`;
  };

  const getApexSnippet = () => {
    if (!org) return '';
    let fetchPath = path;
    const isApexMode = (path || '').toLowerCase().includes('/executeanonymous');
    if (isApexMode && reqBody.trim()) {
      try {
        const urlObj = new URL('https://dummy.com' + path);
        urlObj.searchParams.set('anonymousBody', reqBody.trim());
        fetchPath = urlObj.pathname + urlObj.search;
      } catch (e) {}
    }

    let snippet = `HttpRequest req = new HttpRequest();\n`;
    snippet += `req.setEndpoint('${org.instanceUrl}${fetchPath}');\n`;
    snippet += `req.setMethod('${method}');\n`;
    snippet += `req.setHeader('Authorization', 'Bearer ' + UserInfo.getSessionId());\n`;
    headers
      .filter(h => h.key.trim() !== '')
      .forEach(h => {
        snippet += `req.setHeader('${h.key.trim()}', '${h.value}');\n`;
      });
    if (!isApexMode && method !== 'GET' && method !== 'DELETE' && reqBody.trim()) {
      snippet += `req.setBody('${reqBody.replace(/'/g, "\\'")}');\n`;
    }
    snippet += `Http http = new Http();\n`;
    snippet += `HTTPResponse res = http.send(req);\n`;
    snippet += `System.debug(res.getBody());`;
    return snippet;
  };

  const filteredHistory = restHistory.filter(
    h =>
      h.path.toLowerCase().includes(historySearchText.toLowerCase()) ||
      h.method.toLowerCase().includes(historySearchText.toLowerCase())
  );

  if (!org) {
    return (
      <div className="empty-state">
        <h3>No org connected</h3>
        <p>Connect a Salesforce org to start exploring REST APIs.</p>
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

  return (
    <>
      <div className="rest-container">
        {/* Left Column (Sidebar) */}
        <div
          className={`rest-sidebar ${sidebarCollapsed ? 'collapsed' : ''}`}
          style={
            sidebarCollapsed ? {} : { width: `${sidebarWidth}px`, flexBasis: `${sidebarWidth}px` }
          }
        >
          <div
            style={{
              padding: '16px 16px 8px 16px',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              borderBottom: '1px solid var(--border-soft)',
            }}
          >
            <Icon name="globe" size={14} />
            <strong style={{ fontSize: '13px', letterSpacing: '-0.1px', color: 'var(--text)' }}>
              REST Explorer
            </strong>
          </div>

          {/* Templates list */}
          <div className="rest-sidebar-section" style={{ flex: '0 0 auto', maxHeight: '45%' }}>
            <div
              className="rest-sidebar-header"
              style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
            >
              <span>Templates</span>
              <button
                className="panel-collapse-btn"
                onClick={() => setSidebarCollapsed(true)}
                title="Collapse Sidebar"
              >
                ◀
              </button>
            </div>
            <div style={{ overflowY: 'auto', flex: 1 }}>
              {STANDARD_TEMPLATES.map(t => (
                <div
                  key={t.id}
                  className={`rest-sidebar-item ${activeTemplateId === t.id ? 'active' : ''}`}
                  onClick={() => handleSelectTemplate(t)}
                  title={t.desc}
                >
                  <span className={`rest-method-tag ${t.method}`}>{t.method}</span>
                  <span style={{ fontSize: '11.5px' }}>{t.name}</span>
                </div>
              ))}
            </div>
          </div>

          {/* History list */}
          <div className="rest-sidebar-section">
            <div
              className="rest-sidebar-header"
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '8px',
              }}
            >
              <span>History</span>
              {restHistory.length > 0 && (
                <button
                  onClick={clearHistoryList}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--text-faint)',
                    fontSize: '10px',
                    cursor: 'pointer',
                    padding: 0,
                  }}
                >
                  Clear
                </button>
              )}
            </div>

            {restHistory.length > 0 && (
              <div style={{ padding: '0 var(--space-3) 8px' }}>
                <input
                  type="text"
                  className="rest-kv-input"
                  placeholder="Filter history..."
                  value={historySearchText}
                  onChange={e => setHistorySearchText(e.target.value)}
                  style={{
                    width: '100%',
                    fontSize: '11px',
                    padding: '4px 8px',
                    background: 'var(--rest-kv-bg)',
                    border: '1px solid var(--border)',
                  }}
                />
              </div>
            )}

            <div style={{ overflowY: 'auto', flex: 1 }}>
              {restHistory.length === 0 ? (
                <div
                  style={{
                    padding: '20px var(--space-3)',
                    color: 'var(--text-faint)',
                    fontSize: '11.5px',
                    fontStyle: 'italic',
                  }}
                >
                  No requests sent yet
                </div>
              ) : filteredHistory.length === 0 ? (
                <div
                  style={{
                    padding: '20px var(--space-3)',
                    color: 'var(--text-faint)',
                    fontSize: '11.5px',
                    fontStyle: 'italic',
                  }}
                >
                  No matches found
                </div>
              ) : (
                filteredHistory.map(h => (
                  <div
                    key={h.id}
                    className={`rest-sidebar-item ${activeHistoryId === h.id ? 'active' : ''}`}
                    onClick={() => handleSelectHistory(h)}
                    title={h.path}
                  >
                    <span className={`rest-method-tag ${h.method}`}>{h.method}</span>
                    <span style={{ fontSize: '11px', fontFamily: 'var(--font-mono)' }}>
                      {h.path}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Resizer for Left Panel */}
        {!sidebarCollapsed && (
          <div
            style={{
              width: '6px',
              cursor: 'col-resize',
              background: 'transparent',
              zIndex: 10,
              margin: '0 -3px',
            }}
            onMouseDown={startSidebarResize}
            onMouseOver={e => (e.target.style.background = 'var(--accent)')}
            onMouseOut={e => (e.target.style.background = 'transparent')}
          />
        )}

        {/* Middle Column (Workspace) */}
        <div className="rest-workspace">
          <div
            className="rest-workspace-header"
            style={{ display: 'flex', gap: '8px', alignItems: 'center' }}
          >
            {sidebarCollapsed && (
              <button
                className="panel-collapse-btn"
                onClick={() => setSidebarCollapsed(false)}
                title="Expand Templates & History"
                style={{ padding: '6px 8px', fontSize: '12px' }}
              >
                ▶
              </button>
            )}

            <div
              className="rest-url-bar"
              style={{
                flex: 1,
                ...(urlFocused
                  ? {
                      boxShadow: `0 0 0 2px ${getMethodColor(method)}33`,
                      borderColor: getMethodColor(method),
                    }
                  : {}),
              }}
            >
              <select
                className="rest-method-select"
                value={method}
                style={{ color: getMethodColor(method) }}
                onChange={e => {
                  setMethod(e.target.value);
                  if (e.target.value !== 'GET' && activeMiddleTab === 'params') {
                    setActiveMiddleTab('body');
                  }
                }}
              >
                <option value="GET">GET</option>
                <option value="POST">POST</option>
                <option value="PUT">PUT</option>
                <option value="PATCH">PATCH</option>
                <option value="DELETE">DELETE</option>
              </select>

              <input
                className="rest-url-input"
                placeholder="/services/data/vXX.X/limits"
                value={path}
                onChange={e => handleUrlChange(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && executeRequest()}
                onFocus={() => setUrlFocused(true)}
                onBlur={() => setUrlFocused(false)}
              />

              <button
                className="btn btn-primary"
                disabled={loading}
                onClick={executeRequest}
                style={{
                  padding: '6px 16px',
                  borderRadius: '4px',
                  fontSize: '12.5px',
                  background: getMethodColor(method),
                  borderColor: getMethodColor(method),
                }}
              >
                {loading ? 'Sending…' : 'Send'}
              </button>
            </div>

            {responseCollapsed && (
              <button
                className="panel-collapse-btn"
                onClick={() => setResponseCollapsed(false)}
                title="Expand Response Panel"
                style={{ padding: '6px 8px', fontSize: '12px' }}
              >
                ◀
              </button>
            )}
          </div>

          <div className="rest-workspace-content">
            <div className="rest-tabs-header">
              <button
                className={`rest-tab-btn ${activeMiddleTab === 'params' ? 'active' : ''}`}
                onClick={() => setActiveMiddleTab('params')}
              >
                Query Params ({queryParams.filter(p => p.key.trim() !== '').length})
              </button>

              <button
                className={`rest-tab-btn ${activeMiddleTab === 'headers' ? 'active' : ''}`}
                onClick={() => setActiveMiddleTab('headers')}
              >
                Headers ({headers.filter(h => h.key.trim() !== '').length + 1})
              </button>

              <button
                className={`rest-tab-btn ${activeMiddleTab === 'body' ? 'active' : ''}`}
                onClick={() => setActiveMiddleTab('body')}
                disabled={!isApexMode && (method === 'GET' || method === 'DELETE')}
                style={
                  !isApexMode && (method === 'GET' || method === 'DELETE')
                    ? { opacity: 0.4, cursor: 'not-allowed' }
                    : {}
                }
              >
                {isApexMode ? 'Apex Code' : 'Body (JSON)'}
              </button>
            </div>

            {/* TAB: Query Params */}
            {activeMiddleTab === 'params' && (
              <div className="rest-kv-grid">
                <div
                  style={{
                    display: 'flex',
                    gap: '8px',
                    fontSize: '11px',
                    fontWeight: 700,
                    color: 'var(--text-faint)',
                    textTransform: 'uppercase',
                    marginBottom: '4px',
                  }}
                >
                  <span style={{ flex: 1, paddingLeft: '4px' }}>Parameter Key</span>
                  <span style={{ flex: 1 }}>Value</span>
                  <span style={{ width: '28px' }}></span>
                </div>

                {queryParams.map((param, index) => (
                  <div key={index} className="rest-kv-row">
                    <input
                      className="rest-kv-input mono"
                      placeholder="key"
                      value={param.key}
                      onChange={e => handleParamChange(index, 'key', e.target.value)}
                      onKeyDown={handleKeyDown}
                    />
                    <input
                      className="rest-kv-input mono"
                      placeholder="value"
                      value={param.value}
                      onChange={e => handleParamChange(index, 'value', e.target.value)}
                      onKeyDown={handleKeyDown}
                    />
                    {index < queryParams.length - 1 ? (
                      <button
                        className="btn btn-ghost btn-sm btn-danger"
                        style={{ padding: '6px 8px', borderRadius: '4px' }}
                        onClick={() => handleRemoveParam(index)}
                      >
                        ✕
                      </button>
                    ) : (
                      <div style={{ width: '28px' }}></div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* TAB: Headers */}
            {activeMiddleTab === 'headers' && (
              <div className="rest-kv-grid">
                <div
                  style={{
                    display: 'flex',
                    gap: '8px',
                    fontSize: '11px',
                    fontWeight: 700,
                    color: 'var(--text-faint)',
                    textTransform: 'uppercase',
                    marginBottom: '4px',
                  }}
                >
                  <span style={{ flex: 1, paddingLeft: '4px' }}>Header Name</span>
                  <span style={{ flex: 1 }}>Value</span>
                  <span style={{ width: '28px' }}></span>
                </div>

                {/* Authorization Pre-fill (Internal OAuth) */}
                <div className="rest-kv-row" style={{ opacity: 0.8 }}>
                  <input className="rest-kv-input mono readonly" readOnly value="Authorization" />
                  <input
                    className="rest-kv-input mono readonly"
                    readOnly
                    value="Bearer <AccessToken>"
                  />
                  <div style={{ width: '28px' }}></div>
                </div>

                {headers.map((h, index) => (
                  <div key={index} className="rest-kv-row">
                    <input
                      className="rest-kv-input mono"
                      placeholder="Content-Type"
                      value={h.key}
                      onChange={e => handleHeaderChange(index, 'key', e.target.value)}
                      onKeyDown={handleKeyDown}
                    />
                    <input
                      className="rest-kv-input mono"
                      placeholder="application/json"
                      value={h.value}
                      onChange={e => handleHeaderChange(index, 'value', e.target.value)}
                      onKeyDown={handleKeyDown}
                    />
                    {index < headers.length - 1 ? (
                      <button
                        className="btn btn-ghost btn-sm btn-danger"
                        style={{ padding: '6px 8px', borderRadius: '4px' }}
                        onClick={() => handleRemoveHeader(index)}
                      >
                        ✕
                      </button>
                    ) : (
                      <div style={{ width: '28px' }}></div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* TAB: Request Body */}
            {activeMiddleTab === 'body' &&
              (isApexMode || (method !== 'GET' && method !== 'DELETE')) && (
                <div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
                  <CustomCodeEditor
                    value={reqBody}
                    onChange={e => setReqBody(e.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder={
                      isApexMode ? "System.debug('Hello World');" : '{\n  "Name": "New Account"\n}'
                    }
                    isApex={isApexMode}
                  />
                </div>
              )}
          </div>
        </div>

        {/* Resizer for Right Panel */}
        {!responseCollapsed && (
          <div
            style={{
              width: '6px',
              cursor: 'col-resize',
              background: 'transparent',
              zIndex: 10,
              margin: '0 -3px',
            }}
            onMouseDown={startResponseResize}
            onMouseOver={e => (e.target.style.background = 'var(--accent)')}
            onMouseOut={e => (e.target.style.background = 'transparent')}
          />
        )}

        {/* Right Column (Response / Snippets Panel) */}
        <div
          className={`rest-response ${responseCollapsed ? 'collapsed' : ''}`}
          style={
            responseCollapsed
              ? {}
              : { width: `${responseWidth}px`, flexBasis: `${responseWidth}px` }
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
                  <span
                    style={{ background: 'var(--border)', width: '1px', height: '10px' }}
                  ></span>
                  <span
                    style={{
                      fontSize: '11px',
                      color: 'var(--text-dim)',
                      fontFamily: 'var(--font-mono)',
                    }}
                  >
                    {resTime} ms
                  </span>
                  <span
                    style={{ background: 'var(--border)', width: '1px', height: '10px' }}
                  ></span>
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
                              responseViewMode === 'pretty'
                                ? 'var(--surface-raised)'
                                : 'transparent',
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
                                responseViewMode === 'debug'
                                  ? 'var(--surface-raised)'
                                  : 'transparent',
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
                              responseViewMode === 'headers'
                                ? 'var(--surface-raised)'
                                : 'transparent',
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

                      {responseViewMode === 'debug' && (
                        <div
                          style={{
                            flex: 1,
                            display: 'flex',
                            flexDirection: 'column',
                            overflow: 'hidden',
                          }}
                        >
                          {debugLogText && (
                            <label className="rest-debug-only">
                              <input
                                type="checkbox"
                                checked={debugOnly}
                                onChange={e => setDebugOnly(e.target.checked)}
                              />
                              Only System.debug output
                            </label>
                          )}
                          {debugLogText && debugLogText.includes('No debug log found') && (
                            <div
                              style={{
                                padding: '12px',
                                background: 'var(--surface-raised)',
                                borderBottom: '1px solid var(--border)',
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                              }}
                            >
                              <span style={{ fontSize: '12px', color: 'var(--text)' }}>
                                Salesforce requires an active TraceFlag to generate debug logs.
                              </span>
                              <button
                                className="btn btn-primary btn-sm"
                                onClick={handleSetupTraceFlag}
                                disabled={isSettingUpTraceFlag}
                              >
                                {isSettingUpTraceFlag ? 'Setting up...' : 'Auto-Setup TraceFlag'}
                              </button>
                            </div>
                          )}
                          <div
                            className="soql-editor mono"
                            style={{
                              flex: 1,
                              width: '100%',
                              minHeight: '320px',
                              fontSize: '11.5px',
                              color: 'var(--text)',
                              padding: '10px',
                              background: '#1e1e1e',
                              border: 'none',
                              outline: 'none',
                              overflowY: 'auto',
                              whiteSpace: 'pre-wrap',
                              wordBreak: 'break-all',
                              fontFamily: 'var(--font-mono)',
                            }}
                            dangerouslySetInnerHTML={{
                              __html: debugLogText
                                ? highlightLog(
                                    debugOnly ? userDebugLines(debugLogText) : debugLogText
                                  )
                                : '<span style="color: var(--text-dim)">No debug log available. Execute an Apex script to generate one.</span>',
                            }}
                          />
                        </div>
                      )}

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
            {activeRightTab === 'snippets' && (
              <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
                <div
                  className="rest-tabs-header"
                  style={{ borderBottom: 'none', marginBottom: '12px', gap: '8px' }}
                >
                  <button
                    className={`btn btn-sm ${activeSnippetLang === 'curl' ? 'btn-primary' : 'btn-ghost'}`}
                    style={{ padding: '4px 10px', fontSize: '11px' }}
                    onClick={() => setActiveSnippetLang('curl')}
                  >
                    cURL
                  </button>
                  <button
                    className={`btn btn-sm ${activeSnippetLang === 'fetch' ? 'btn-primary' : 'btn-ghost'}`}
                    style={{ padding: '4px 10px', fontSize: '11px' }}
                    onClick={() => setActiveSnippetLang('fetch')}
                  >
                    Fetch (JS)
                  </button>
                  <button
                    className={`btn btn-sm ${activeSnippetLang === 'apex' ? 'btn-primary' : 'btn-ghost'}`}
                    style={{ padding: '4px 10px', fontSize: '11px' }}
                    onClick={() => setActiveSnippetLang('apex')}
                  >
                    Apex Callout
                  </button>
                </div>

                <div style={{ position: 'relative', flex: 1 }}>
                  <textarea
                    className="rest-snippet-pre mono"
                    readOnly
                    style={{
                      width: '100%',
                      minHeight: '280px',
                      height: '100%',
                      color: 'var(--syntax-keyword)',
                      padding: '12px',
                    }}
                    value={
                      activeSnippetLang === 'curl'
                        ? getCurlSnippet()
                        : activeSnippetLang === 'fetch'
                          ? getFetchSnippet()
                          : getApexSnippet()
                    }
                  />

                  <button
                    className="btn btn-ghost btn-sm"
                    style={{
                      position: 'absolute',
                      top: '8px',
                      right: '8px',
                      fontSize: '10px',
                      padding: '4px 8px',
                      background: 'var(--surface-solid)',
                      border: '1px solid var(--border)',
                    }}
                    onClick={async () => {
                      const text =
                        activeSnippetLang === 'curl'
                          ? getCurlSnippet()
                          : activeSnippetLang === 'fetch'
                            ? getFetchSnippet()
                            : getApexSnippet();
                      await navigator.clipboard.writeText(text);
                      toast('Snippet copied to clipboard.', 'success');
                    }}
                  >
                    Copy
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Schema builder modal */}
      {schemaModal && (
        <Modal onClose={() => setSchemaModal(null)}>
          <h2>Apex Schema Builder</h2>
          <p
            style={{
              fontSize: '12px',
              color: 'var(--text-dim)',
              marginTop: '-10px',
              marginBottom: '16px',
            }}
          >
            Customize the inferred schema before generating Apex.
          </p>
          <div style={{ flex: 1, overflowY: 'auto', marginBottom: '20px', paddingRight: '10px' }}>
            {schemaModal.map((cls, cIdx) => (
              <div key={cls.className} style={{ marginBottom: '24px' }}>
                <h3
                  style={{
                    marginBottom: '8px',
                    fontSize: '14px',
                    fontFamily: 'var(--font-mono)',
                    color: 'var(--accent)',
                  }}
                >
                  {cls.className}
                </h3>
                <table className="results-table" style={{ width: '100%', margin: 0 }}>
                  <thead>
                    <tr>
                      <th style={{ width: '40px', textAlign: 'center' }}>Inc</th>
                      <th>JSON Key</th>
                      <th>Apex Name</th>
                      <th>Type</th>
                      <th style={{ width: '60px', textAlign: 'center' }}>Req?</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cls.fields.map((f, fIdx) => (
                      <tr key={f.jsonKey}>
                        <td style={{ textAlign: 'center' }}>
                          <input
                            type="checkbox"
                            checked={f.isIncluded}
                            onChange={e => {
                              const newModal = [...schemaModal];
                              newModal[cIdx].fields[fIdx].isIncluded = e.target.checked;
                              setSchemaModal(newModal);
                            }}
                          />
                        </td>
                        <td
                          style={{
                            fontFamily: 'var(--font-mono)',
                            fontSize: '12px',
                            color: 'var(--text-dim)',
                          }}
                        >
                          {f.jsonKey}
                        </td>
                        <td>
                          <input
                            type="text"
                            value={f.apexName}
                            style={{
                              width: '100%',
                              fontFamily: 'var(--font-mono)',
                              fontSize: '12px',
                            }}
                            onChange={e => {
                              const newModal = [...schemaModal];
                              newModal[cIdx].fields[fIdx].apexName =
                                e.target.value.trim() || f.jsonKey;
                              setSchemaModal(newModal);
                            }}
                          />
                        </td>
                        <td>
                          <select
                            value={f.type}
                            style={{
                              width: '100%',
                              fontFamily: 'var(--font-mono)',
                              fontSize: '12px',
                            }}
                            onChange={e => {
                              const newModal = [...schemaModal];
                              newModal[cIdx].fields[fIdx].type = e.target.value;
                              setSchemaModal(newModal);
                            }}
                          >
                            {Array.from(
                              new Set([
                                'String',
                                'Integer',
                                'Decimal',
                                'Boolean',
                                'Date',
                                'Datetime',
                                'Id',
                                'Object',
                                'List<String>',
                                'List<Integer>',
                                'List<Id>',
                                'List<Object>',
                                f.type,
                              ])
                            ).map(t => (
                              <option key={t} value={t}>
                                {t}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <input
                            type="checkbox"
                            checked={f.isRequired}
                            onChange={e => {
                              const newModal = [...schemaModal];
                              newModal[cIdx].fields[fIdx].isRequired = e.target.checked;
                              setSchemaModal(newModal);
                            }}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
          <div className="modal-actions">
            <button className="btn btn-ghost" onClick={() => setSchemaModal(null)}>
              Cancel
            </button>
            <button className="btn btn-primary" onClick={submitSchema}>
              Generate Code
            </button>
          </div>
        </Modal>
      )}

      {/* Generated Apex code modal */}
      {apexModal && (
        <Modal onClose={() => setApexModal(null)} width="720px">
          <h2>Generated Apex Classes</h2>
          <p
            style={{
              fontSize: '12px',
              color: 'var(--text-dim)',
              marginTop: '-10px',
              marginBottom: '12px',
            }}
          >
            Ready to copy into your Salesforce org. Uses @AuraEnabled for LWC/Aura compatibility.
          </p>
          <div className="form-row">
            <textarea
              className="soql-editor mono"
              style={{ minHeight: '360px', fontSize: '11.5px', whiteSpace: 'pre' }}
              readOnly
              value={apexModal}
            />
          </div>
          <div className="modal-actions">
            <button className="btn btn-ghost" onClick={() => setApexModal(null)}>
              Close
            </button>
            <button
              className="btn btn-primary"
              onClick={async () => {
                await navigator.clipboard.writeText(apexModal);
                toast('Apex code copied to clipboard.', 'success');
              }}
            >
              Copy to Clipboard
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
