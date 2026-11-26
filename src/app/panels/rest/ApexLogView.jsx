// Debug log for an anonymous Apex run, with the TraceFlag shortcut.
import React from 'react';
import { highlightLog } from './codeEditor.jsx';
import { userDebugLines } from './snippets.js';

export function ApexLogView({ r, ui }) {
  const { debugLogText, debugOnly, setDebugOnly, isSettingUpTraceFlag, handleSetupTraceFlag } = r;
  return (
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
            ? highlightLog(debugOnly ? userDebugLines(debugLogText) : debugLogText)
            : '<span style="color: var(--text-dim)">No debug log available. Execute an Apex script to generate one.</span>',
        }}
      />
    </div>
  );
}
