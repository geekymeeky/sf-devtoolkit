import React, { useState, useEffect, useRef } from 'react';
import { useApp } from '../AppContext.jsx';
import { Icon } from '../icons.jsx';
import * as storage from '../../lib/storage.js';
import * as sfClient from '../../lib/sfClient.js';
import { inferSchemaFromJson, generateApexFromSchema } from '../../lib/apexGenerator.js';

function Modal({ children, onClose, width = '800px' }) {
  return (
    <div
      className="modal-backdrop"
      onClick={e => {
        if (e.target.className === 'modal-backdrop') onClose();
      }}
    >
      <div
        className="modal-card"
        style={{
          width,
          maxWidth: '95vw',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {children}
      </div>
    </div>
  );
}

// Custom Collapsible JSON Tree Node
function JsonNode({ name, value, depth = 0, initialExpandedDepth = 2 }) {
  const [expanded, setExpanded] = useState(depth < initialExpandedDepth);
  const isObject = value !== null && typeof value === 'object';
  const isArray = Array.isArray(value);

  const toggle = e => {
    e.stopPropagation();
    setExpanded(!expanded);
  };

  const renderKey = () => {
    if (name === undefined) return null;
    return <span style={{ color: 'var(--syntax-json-key)', fontWeight: 600 }}>"{name}"</span>;
  };

  const renderSeparator = () => {
    if (name === undefined) return null;
    return <span style={{ color: 'var(--text-dim)' }}>: </span>;
  };

  if (value === null) {
    return (
      <div style={{ paddingLeft: '20px', whiteSpace: 'nowrap' }}>
        <div className="json-node-row">
          {renderKey()}
          {renderSeparator()}
          <span style={{ color: 'var(--text-faint)' }}>null</span>
        </div>
      </div>
    );
  }

  if (typeof value === 'boolean') {
    return (
      <div style={{ paddingLeft: '20px', whiteSpace: 'nowrap' }}>
        <div className="json-node-row">
          {renderKey()}
          {renderSeparator()}
          <span style={{ color: 'var(--syntax-json-boolean)' }}>{value ? 'true' : 'false'}</span>
        </div>
      </div>
    );
  }

  if (typeof value === 'number') {
    return (
      <div style={{ paddingLeft: '20px', whiteSpace: 'nowrap' }}>
        <div className="json-node-row">
          {renderKey()}
          {renderSeparator()}
          <span style={{ color: 'var(--syntax-json-number)' }}>{value}</span>
        </div>
      </div>
    );
  }

  if (typeof value === 'string') {
    return (
      <div style={{ paddingLeft: '20px', wordBreak: 'break-word', whiteSpace: 'pre-wrap' }}>
        <div className="json-node-row">
          {renderKey()}
          {renderSeparator()}
          <span style={{ color: 'var(--syntax-json-string)' }}>"{value}"</span>
        </div>
      </div>
    );
  }

  const keys = Object.keys(value);
  const isEmpty = keys.length === 0;
  const opener = isArray ? '[' : '{';
  const closer = isArray ? ']' : '}';

  return (
    <div style={{ display: 'block' }}>
      <div
        className="json-node-row"
        style={{ cursor: 'pointer', whiteSpace: 'nowrap' }}
        onClick={toggle}
      >
        <span
          style={{
            display: 'inline-block',
            width: '14px',
            textAlign: 'center',
            color: 'var(--text-faint)',
            marginRight: '2px',
            userSelect: 'none',
            fontSize: '9px',
          }}
          onClick={toggle}
        >
          {isEmpty ? '' : expanded ? '▼' : '▶'}
        </span>
        {renderKey()}
        {renderSeparator()}
        <span style={{ color: 'var(--text-dim)' }}>{opener}</span>
        {!expanded && !isEmpty && (
          <span style={{ color: 'var(--text-faint)', fontSize: '11px', margin: '0 4px' }}>...</span>
        )}
        {!expanded && <span style={{ color: 'var(--text-dim)' }}>{closer}</span>}
      </div>
      {expanded && !isEmpty && (
        <div
          style={{ borderLeft: '1px solid var(--border)', marginLeft: '8px', paddingLeft: '14px' }}
        >
          {keys.map(key => {
            return (
              <JsonNode
                key={key}
                name={isArray ? undefined : key}
                value={value[key]}
                depth={depth + 1}
                initialExpandedDepth={initialExpandedDepth}
              />
            );
          })}
        </div>
      )}
      {expanded && (
        <div style={{ paddingLeft: '16px', whiteSpace: 'nowrap' }}>
          <span style={{ color: 'var(--text-dim)' }}>{closer}</span>
        </div>
      )}
    </div>
  );
}

function JsonTreeView({ data, rawSize, forcePretty, onForcePretty }) {
  const { toast } = useApp();
  const [expandAllKey, setExpandAllKey] = useState(0);
  const [initialExpandedDepth, setInitialExpandedDepth] = useState(2);

  // Reset expansion depth to default (2) when new data is received
  useEffect(() => {
    setInitialExpandedDepth(2);
    setExpandAllKey(prev => prev + 1);
  }, [data]);

  const isLarge = rawSize > 150 * 1024; // > 150 KB

  if (isLarge && !forcePretty) {
    return (
      <div
        style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'var(--text-dim)',
          padding: '24px',
          textAlign: 'center',
          background: 'var(--rest-workspace-bg)',
          borderRadius: 'var(--radius-sm)',
          border: '1px solid var(--border)',
          minHeight: '280px',
        }}
      >
        <span style={{ marginBottom: '8px', color: 'var(--warn)' }}>
          <Icon name="help" size={22} />
        </span>
        <h4 style={{ margin: '0 0 6px', color: 'var(--warn)', fontSize: '13px' }}>
          Large JSON Payload ({Math.round(rawSize / 1024)} KB)
        </h4>
        <p
          style={{
            margin: '0 0 16px',
            fontSize: '12px',
            maxWidth: '320px',
            lineHeight: '1.4',
            color: 'var(--text-dim)',
          }}
        >
          Rendering thousands of interactive JSON tree elements can cause your browser tab to
          temporarily freeze.
        </p>
        <button className="btn btn-primary btn-sm" onClick={onForcePretty}>
          Render Tree Anyway
        </button>
      </div>
    );
  }

  return (
    <div
      className="json-tree-view mono"
      style={{ fontSize: '12px', lineHeight: '1.6', flex: 1, padding: '4px' }}
    >
      <div style={{ marginBottom: '10px', display: 'flex', gap: '8px' }}>
        <button
          className="btn btn-sm btn-ghost"
          style={{ fontSize: '11px', padding: '4px 8px' }}
          onClick={() => {
            setInitialExpandedDepth(0);
            setExpandAllKey(prev => prev + 1);
          }}
        >
          Collapse All
        </button>
        <button
          className="btn btn-sm btn-ghost"
          style={{ fontSize: '11px', padding: '4px 8px' }}
          onClick={() => {
            setInitialExpandedDepth(100);
            setExpandAllKey(prev => prev + 1);
          }}
        >
          Expand All
        </button>
        <button
          className="btn btn-sm btn-ghost"
          style={{ fontSize: '11px', padding: '4px 8px', marginLeft: 'auto' }}
          onClick={async () => {
            await navigator.clipboard.writeText(JSON.stringify(data, null, 2));
            toast('Copied entire response payload.', 'success');
          }}
        >
          Copy JSON
        </button>
      </div>
      <div style={{ overflow: 'auto', maxHeight: '420px', padding: '4px' }}>
        <JsonNode
          key={expandAllKey}
          value={data}
          depth={0}
          initialExpandedDepth={initialExpandedDepth}
        />
      </div>
    </div>
  );
}

const getMethodColor = m => {
  switch (m) {
    case 'GET':
      return '#10b981';
    case 'POST':
      return '#fb923c';
    case 'PUT':
      return '#3b82f6';
    case 'PATCH':
      return '#a78bfa';
    case 'DELETE':
      return '#ef4444';
    default:
      return 'var(--accent)';
  }
};

// Template paths are written against TEMPLATE_API_VERSION and rewritten to the
// configured API version when a template is selected.
const TEMPLATE_API_VERSION = 'v66.0';

const STANDARD_TEMPLATES = [
  {
    id: 'limits',
    name: 'Limits Explorer',
    method: 'GET',
    path: '/services/data/v66.0/limits',
    desc: 'Check API limits and usage',
  },
  {
    id: 'resources',
    name: 'REST Resources',
    method: 'GET',
    path: '/services/data/v66.0/',
    desc: 'List available REST resources',
  },
  {
    id: 'query',
    name: 'Query Template',
    method: 'GET',
    path: '/services/data/v66.0/query?q=SELECT+Id,Name,Type+FROM+Account+LIMIT+10',
    desc: 'Execute SOQL via REST',
  },
  {
    id: 'sobjects',
    name: 'SObjects List',
    method: 'GET',
    path: '/services/data/v66.0/sobjects/',
    desc: 'List all objects metadata',
  },
  {
    id: 'describe',
    name: 'Account Describe',
    method: 'GET',
    path: '/services/data/v66.0/sobjects/Account/describe',
    desc: 'View Account fields metadata',
  },
  {
    id: 'create',
    name: 'Create Account',
    method: 'POST',
    path: '/services/data/v66.0/sobjects/Account/',
    body: '{\n  "Name": "New Account",\n  "Phone": "555-555-5555"\n}',
    desc: 'Create Account record',
  },
  {
    id: 'userinfo',
    name: 'User Info',
    method: 'GET',
    path: '/services/oauth2/userinfo',
    desc: 'Get logged in user details',
  },
  {
    id: 'apexExec',
    name: 'Execute Anonymous Apex',
    method: 'GET',
    path: '/services/data/v66.0/tooling/executeAnonymous/',
    body: "System.debug('Hello World');\n",
    desc: 'Run Apex script via Tooling API',
  },
  {
    id: 'composite',
    name: 'Composite Batch Request',
    method: 'POST',
    path: '/services/data/v66.0/composite/batch',
    body: '{\n  "batchRequests": [\n    { "method": "GET", "url": "v66.0/sobjects/Account/limit/5" },\n    { "method": "GET", "url": "v66.0/limits" }\n  ]\n}',
    desc: 'Execute multiple REST requests in one roundtrip',
  },
];

const APEX_TOKENS =
  /('[^'\\]*(?:\\.[^'\\]*)*')|\b(public|private|protected|global|class|interface|enum|extends|implements|virtual|abstract|static|final|void|try|catch|finally|if|else|for|while|do|break|continue|return|new|throw|this|super|System|String|Integer|Boolean|Decimal|Double|Long|Date|Datetime|Id|List|Set|Map|Object|true|false|null)\b|\b(\d+(?:\.\d+)?)\b/g;

function highlightApex(code) {
  if (!code) return '';
  let html = code.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  html = html.replace(APEX_TOKENS, (match, str, kw, num) => {
    if (str) return `<span style="color: var(--syntax-string);">${str}</span>`;
    if (kw) return `<span style="color: var(--syntax-keyword); font-weight: bold;">${kw}</span>`;
    if (num) return `<span style="color: var(--syntax-number);">${num}</span>`;
    return match;
  });

  return html + (code.endsWith('\n') ? ' ' : '');
}

function highlightLog(log) {
  if (!log) return '';
  let html = log.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  html = html.replace(
    /^(\d{2}:\d{2}:\d{2}\.\d+ \(\d+\))/gm,
    '<span style="color: var(--text-dim);">$1</span>'
  );
  html = html.replace(/\|([A-Z_]+)(?=\||$)/g, (match, p1) => {
    let color = 'var(--syntax-keyword)';
    if (p1 === 'ERROR' || p1 === 'FATAL_ERROR') color = 'var(--danger)';
    if (p1 === 'DEBUG' || p1 === 'USER_DEBUG') color = 'var(--syntax-string)';
    return `|<span style="color: ${color}; font-weight: bold;">${p1}</span>`;
  });
  html = html.replace(/\|(\[\d+\])\|/g, '|<span style="color: var(--syntax-number);">$1</span>|');

  return html;
}

function CustomCodeEditor({ value, onChange, onKeyDown, placeholder, isApex }) {
  const preRef = useRef(null);

  const handleScroll = e => {
    if (preRef.current) {
      preRef.current.scrollTop = e.target.scrollTop;
      preRef.current.scrollLeft = e.target.scrollLeft;
    }
  };

  const html = isApex
    ? highlightApex(value)
    : value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') +
      (value.endsWith('\n') ? ' ' : '');

  return (
    <div
      style={{
        position: 'relative',
        flex: 1,
        display: 'flex',
        minHeight: '260px',
        background: 'var(--rest-kv-bg)',
        borderRadius: 'var(--radius-sm)',
      }}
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
          fontFamily: 'var(--font-mono)',
          fontSize: '11.5px',
          lineHeight: '1.4',
        }}
        dangerouslySetInnerHTML={{
          __html: value
            ? html
            : `<span style="color: var(--text-dim); opacity: 0.8;">${placeholder}</span>`,
        }}
      />
      <textarea
        className="soql-editor mono"
        spellCheck="false"
        value={value}
        onChange={onChange}
        onKeyDown={onKeyDown}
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
          fontFamily: 'var(--font-mono)',
          fontSize: '11.5px',
          lineHeight: '1.4',
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
          wordWrap: 'break-word',
        }}
      />
    </div>
  );
}

export function RestPanel() {
  const { toast, navigate, getActiveOrg } = useApp();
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
      // 1. Get current user ID from identity URL
      const infoRes = await sfClient.authedFetch(org, await sfClient.dataPath('/'), {
        method: 'GET',
      });
      if (!infoRes.identity) throw new Error('Could not resolve user identity.');
      const identityParts = infoRes.identity.split('/');
      const userId = identityParts[identityParts.length - 1];

      // 2. Find or create DebugLevel
      let debugLevelId;
      const dlRes = await sfClient.authedFetch(
        org,
        await sfClient.dataPath(
          `/tooling/query?q=SELECT+Id+FROM+DebugLevel+WHERE+DeveloperName='SFDevToolkit'+LIMIT+1`
        ),
        { method: 'GET' }
      );
      if (dlRes.records && dlRes.records.length > 0) {
        debugLevelId = dlRes.records[0].Id;
      } else {
        const createDlRes = await sfClient.authedFetch(
          org,
          await sfClient.dataPath('/tooling/sobjects/DebugLevel/'),
          {
            method: 'POST',
            body: {
              DeveloperName: 'SFDevToolkit',
              MasterLabel: 'SFDevToolkit Debug Level',
              ApexCode: 'DEBUG',
              ApexProfiling: 'INFO',
              Callout: 'INFO',
              Database: 'INFO',
              System: 'DEBUG',
              Validation: 'INFO',
              Visualforce: 'INFO',
              Workflow: 'INFO',
            },
          }
        );
        if (!createDlRes.id)
          throw new Error(createDlRes[0]?.message || 'Failed to create DebugLevel');
        debugLevelId = createDlRes.id;
      }

      // 3. Create TraceFlag
      const now = new Date();
      const expiration = new Date(now.getTime() + 12 * 60 * 60 * 1000); // +12 hours
      const tfRes = await sfClient.authedFetch(
        org,
        await sfClient.dataPath('/tooling/sobjects/TraceFlag/'),
        {
          method: 'POST',
          body: {
            TracedEntityId: userId,
            DebugLevelId: debugLevelId,
            LogType: 'USER_DEBUG',
            StartDate: now.toISOString(),
            ExpirationDate: expiration.toISOString(),
          },
        }
      );

      if (tfRes.id) {
        toast('TraceFlag successfully created! Please re-run your Apex script.', 'success');
        setDebugLogText("TraceFlag is now active. Hit 'Send' again to see your logs here.");
      } else {
        throw new Error(tfRes[0]?.message || 'Failed to create TraceFlag');
      }
    } catch (e) {
      toast('Error setting up TraceFlag: ' + e.message, 'error');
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
                                ? highlightLog(debugLogText)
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
