// REST Explorer: requests, templates, history, anonymous Apex and debug logs.
// Layout only; request logic lives in rest/useRestRequest.js and each column is its
// own component under rest/.
import React, { useState, useEffect, useCallback } from 'react';
import { useApp } from '../AppContext.jsx';
import { inferSchemaFromJson, generateApexFromSchema } from '../../lib/apexGenerator.js';
import { useRestRequest } from './rest/useRestRequest.js';
import { HistoryList } from './rest/HistoryList.jsx';
import { RequestBar } from './rest/RequestBar.jsx';
import { ParamsEditor } from './rest/ParamsEditor.jsx';
import { ResponseView } from './rest/ResponseView.jsx';
import { SchemaModals } from './rest/SchemaModals.jsx';

/** Drag handler for a column resizer. `dir` is +1 for a left column, -1 for a right one. */
function useColumnResize(width, setWidth, dir, min, maxFraction) {
  return useCallback(
    mouseDownEvent => {
      mouseDownEvent.preventDefault();
      const startWidth = width;
      const startX = mouseDownEvent.clientX;
      const onMouseMove = e => {
        const next = startWidth + dir * (e.clientX - startX);
        setWidth(Math.max(min, Math.min(next, window.innerWidth * maxFraction)));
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
    [width, setWidth, dir, min, maxFraction]
  );
}

function Resizer({ onMouseDown }) {
  return (
    <div
      style={{
        width: '6px',
        cursor: 'col-resize',
        background: 'transparent',
        zIndex: 10,
        margin: '0 -3px',
      }}
      onMouseDown={onMouseDown}
      onMouseOver={e => (e.target.style.background = 'var(--accent)')}
      onMouseOut={e => (e.target.style.background = 'transparent')}
    />
  );
}

export function RestPanel() {
  const { toast, navigate } = useApp();

  // Layout
  const [sidebarWidth, setSidebarWidth] = useState(280);
  const [responseWidth, setResponseWidth] = useState(400);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [responseCollapsed, setResponseCollapsed] = useState(false);
  const [activeMiddleTab, setActiveMiddleTab] = useState('params');
  const [activeRightTab, setActiveRightTab] = useState('response');
  const [historySearchText, setHistorySearchText] = useState('');
  const [urlFocused, setUrlFocused] = useState(false);
  const startSidebarResize = useColumnResize(sidebarWidth, setSidebarWidth, 1, 200, 0.4);
  const startResponseResize = useColumnResize(responseWidth, setResponseWidth, -1, 250, 0.6);

  // Apex wrapper generator
  const [schemaModal, setSchemaModal] = useState(null);
  const [apexModal, setApexModal] = useState(null);

  const r = useRestRequest({
    onSendStart: () => setResponseCollapsed(false),
    onSendEnd: () => setActiveRightTab('response'),
  });

  // Layout preferences
  useEffect(() => {
    chrome.storage.local.get(['restSidebarCollapsed', 'restResponseCollapsed'], data => {
      setSidebarCollapsed(!!data.restSidebarCollapsed);
      setResponseCollapsed(!!data.restResponseCollapsed);
    });
  }, []);
  useEffect(() => {
    chrome.storage.local.set({
      restSidebarCollapsed: sidebarCollapsed,
      restResponseCollapsed: responseCollapsed,
    });
  }, [sidebarCollapsed, responseCollapsed]);

  const handleGenerateApex = () => {
    if (!r.parsedJson) return;
    try {
      const schemaMap = inferSchemaFromJson(r.parsedJson, 'RootClass');
      setSchemaModal(
        Object.values(schemaMap).map(cls => ({ ...cls, fields: cls.fields.map(f => ({ ...f })) }))
      );
    } catch (e) {
      toast('Failed to build schema: ' + e.message, 'error');
    }
  };

  const submitSchema = () => {
    const map = {};
    for (const cls of schemaModal) map[cls.className] = cls;
    setSchemaModal(null);
    setApexModal(generateApexFromSchema(map, 'RootClass'));
  };

  if (!r.org) {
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

  const q = historySearchText.toLowerCase();
  const ui = {
    toast,
    sidebarCollapsed,
    setSidebarCollapsed,
    responseCollapsed,
    setResponseCollapsed,
    sidebarWidth,
    responseWidth,
    activeMiddleTab,
    setActiveMiddleTab,
    activeRightTab,
    setActiveRightTab,
    historySearchText,
    setHistorySearchText,
    urlFocused,
    setUrlFocused,
    handleGenerateApex,
    filteredHistory: r.restHistory.filter(
      h => h.path.toLowerCase().includes(q) || h.method.toLowerCase().includes(q)
    ),
    selectTemplate: async t => setActiveMiddleTab(await r.handleSelectTemplate(t)),
    selectHistory: h => setActiveMiddleTab(r.handleSelectHistory(h)),
  };

  return (
    <>
      <div className="rest-container">
        <HistoryList r={r} ui={ui} />
        {!sidebarCollapsed && <Resizer onMouseDown={startSidebarResize} />}

        <div className="rest-workspace">
          <RequestBar r={r} ui={ui} />
          <ParamsEditor r={r} ui={ui} />
        </div>

        {!responseCollapsed && <Resizer onMouseDown={startResponseResize} />}
        <ResponseView r={r} ui={ui} />
      </div>

      <SchemaModals
        schemaModal={schemaModal}
        setSchemaModal={setSchemaModal}
        submitSchema={submitSchema}
        apexModal={apexModal}
        setApexModal={setApexModal}
        toast={toast}
      />
    </>
  );
}
