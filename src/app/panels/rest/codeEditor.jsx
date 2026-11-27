// Lightweight highlighted editor for Apex, JSON and debug logs.
import React from 'react';
import { CodeArea } from '../../editor/CodeArea.jsx';

export { highlightApex } from '../../editor/highlight.js';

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
  return (
    <CodeArea
      lang={isApex ? 'apex' : 'json'}
      className="ce-rest"
      ariaLabel={isApex ? 'Apex code' : 'Request body'}
      value={value}
      onChange={onChange}
      onKeyDown={onKeyDown}
      placeholder={placeholder}
    />
  );
}
