// SOQL editor: textarea with a syntax-highlighted overlay and caret tracking.
import React, { useRef } from 'react';

// ---------- Caret pixel position inside a <textarea> ----------
export const MIRROR_PROPS = [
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

export function getCaretCoords(textarea, position) {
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

// ---------------- Custom Syntax Highlighting Editor ----------------
export const SOQL_TOKENS =
  /('[^'\\]*(?:\\.[^'\\]*)*')|\b(SELECT|FROM|WHERE|AND|OR|NOT|ORDER BY|GROUP BY|LIMIT|OFFSET|IN|NOT IN|LIKE|INCLUDES|EXCLUDES|NULL|TRUE|FALSE|ASC|DESC|NULLS FIRST|NULLS LAST|WITH SECURITY_ENFORCED|USING SCOPE|FOR VIEW|FOR REFERENCE|TODAY|YESTERDAY|THIS_WEEK|LAST_WEEK|THIS_MONTH|LAST_MONTH|THIS_YEAR|LAST_YEAR|LAST_N_DAYS:|NEXT_N_DAYS:|FIND|RETURNING|IN ALL FIELDS|IN EMAIL FIELDS|IN NAME FIELDS|IN PHONE FIELDS|IN SIDEBAR FIELDS|Mine|Everything|Delegated|My_Territory|My_Team_Territory|Team|TYPEOF|WHEN|THEN|ELSE|END)\b|\b(COUNT|SUM|AVG|MIN|MAX|DISTINCT|convertTimezone|convertCurrency|FORMAT|DAY_ONLY)\b|\b(\d+)\b/gi;

export function highlightSOQL(code) {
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

export function CustomSoqlEditor({ value, onChange, onKeyDown, onClick, onKeyUp, textareaRef }) {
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
