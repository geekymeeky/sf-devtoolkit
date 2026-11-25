// Collapsible JSON viewer for REST responses.
import React, { useState, useEffect } from 'react';
import { useApp } from '../../AppContext.jsx';
import { Icon } from '../../icons.jsx';

// Custom Collapsible JSON Tree Node
export function JsonNode({ name, value, depth = 0, initialExpandedDepth = 2 }) {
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

export function JsonTreeView({ data, rawSize, forcePretty, onForcePretty }) {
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
