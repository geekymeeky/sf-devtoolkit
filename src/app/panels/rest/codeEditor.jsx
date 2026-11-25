// Lightweight highlighted editor for Apex, JSON and debug logs.
import React, { useRef } from 'react';

export const APEX_TOKENS =
  /('[^'\\]*(?:\\.[^'\\]*)*')|\b(public|private|protected|global|class|interface|enum|extends|implements|virtual|abstract|static|final|void|try|catch|finally|if|else|for|while|do|break|continue|return|new|throw|this|super|System|String|Integer|Boolean|Decimal|Double|Long|Date|Datetime|Id|List|Set|Map|Object|true|false|null)\b|\b(\d+(?:\.\d+)?)\b/g;

export function highlightApex(code) {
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

export function highlightLog(log) {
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

export function CustomCodeEditor({ value, onChange, onKeyDown, placeholder, isApex }) {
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
