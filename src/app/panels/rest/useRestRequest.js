// Request/response state and actions for the REST Explorer.
import { useState, useEffect } from 'react';
import { useApp } from '../../AppContext.jsx';
import * as sfClient from '../../../lib/sfClient.js';
import { ensureTraceFlag, traceFlagExpiry } from '../../../lib/debugLogs.js';
import { TEMPLATE_API_VERSION } from './templates.js';
import { formatBytes } from './snippets.js';

/**
 * @param {object} ui  callbacks into the panel layout
 * @param {() => void} ui.onSendStart  before a request goes out (e.g. expand the response panel)
 * @param {() => void} ui.onSendEnd    after it finishes (e.g. show the Response tab)
 */
export function useRestRequest(ui = {}) {
  const { toast, getActiveOrg, confirmWrite } = useApp();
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

  const [responseViewMode, setResponseViewMode] = useState('pretty');
  const [restHistory, setRestHistory] = useState([]);
  const [activeTemplateId, setActiveTemplateId] = useState(null);
  const [activeHistoryId, setActiveHistoryId] = useState(null);
  const [rawResponseBytes, setRawResponseBytes] = useState(0);
  const [forcePretty, setForcePretty] = useState(false);

  // Initialize & Load Draft
  useEffect(() => {
    const init = async () => {
      const activeOrg = await getActiveOrg();
      setOrg(activeOrg);
      if (activeOrg) {
        // Load rest history
        const data = await new Promise(r => chrome.storage.local.get(['restHistory'], r));
        setRestHistory(data.restHistory || []);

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

    // Auto-expand the response panel for immediate feedback.
    ui.onSendStart?.();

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
      ui.onSendEnd?.();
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
    const v = await sfClient.apiVersion(org);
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
    return tpl.method === 'GET' && !(tpl.path || '').toLowerCase().includes('/executeanonymous')
      ? 'params'
      : 'body';
  };

  const handleSelectHistory = hist => {
    setActiveHistoryId(hist.id);
    setActiveTemplateId(null);
    setMethod(hist.method);
    handleUrlChange(hist.path);
    if (hist.body) setReqBody(hist.body);
    if (hist.headers) setHeaders(hist.headers);
    return hist.method === 'GET' && !(hist.path || '').toLowerCase().includes('/executeanonymous')
      ? 'params'
      : 'body';
  };

  return {
    org,
    method,
    setMethod,
    path,
    setPath,
    reqBody,
    setReqBody,
    isApexMode,
    queryParams,
    headers,
    loading,
    resBody,
    resStatus,
    resStatusText,
    resHeaders,
    resSize,
    resTime,
    parsedJson,
    errorText,
    debugLogText,
    debugOnly,
    setDebugOnly,
    isSettingUpTraceFlag,
    responseViewMode,
    setResponseViewMode,
    restHistory,
    activeTemplateId,
    activeHistoryId,
    rawResponseBytes,
    forcePretty,
    setForcePretty,
    handleUrlChange,
    handleParamChange,
    handleRemoveParam,
    handleHeaderChange,
    handleRemoveHeader,
    handleSetupTraceFlag,
    executeRequest,
    handleKeyDown,
    clearHistoryList,
    handleSelectTemplate,
    handleSelectHistory,
  };
}
