// Syntax highlighting to HTML for the editor overlay. Strings and comments are found
// with the same scanner the editor uses, so highlighting and bracket matching agree.
import { scanSkippable } from './editorCore.js';

export const escapeHtml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const span = (cls, text) => `<span class="${cls}">${escapeHtml(text)}</span>`;

export const SOQL_KEYWORDS =
  /\b(SELECT|FROM|WHERE|AND|OR|NOT|ORDER BY|GROUP BY|HAVING|LIMIT|OFFSET|IN|NOT IN|LIKE|INCLUDES|EXCLUDES|NULL|TRUE|FALSE|ASC|DESC|NULLS FIRST|NULLS LAST|WITH SECURITY_ENFORCED|WITH USER_MODE|WITH SYSTEM_MODE|USING SCOPE|FOR VIEW|FOR REFERENCE|FOR UPDATE|TODAY|YESTERDAY|TOMORROW|THIS_WEEK|LAST_WEEK|NEXT_WEEK|THIS_MONTH|LAST_MONTH|NEXT_MONTH|THIS_YEAR|LAST_YEAR|NEXT_YEAR|LAST_N_DAYS|NEXT_N_DAYS|FIND|RETURNING|IN ALL FIELDS|IN EMAIL FIELDS|IN NAME FIELDS|IN PHONE FIELDS|IN SIDEBAR FIELDS|TYPEOF|WHEN|THEN|ELSE|END)\b|\b(COUNT|COUNT_DISTINCT|SUM|AVG|MIN|MAX|DISTINCT|convertTimezone|convertCurrency|toLabel|FORMAT|DAY_ONLY|CALENDAR_YEAR|CALENDAR_MONTH|FISCAL_YEAR|FIELDS)\b|\b(\d+(?:\.\d+)?)\b/gi;

export const APEX_KEYWORDS =
  /\b(public|private|protected|global|class|interface|enum|extends|implements|virtual|abstract|override|static|final|transient|with sharing|without sharing|inherited sharing|void|try|catch|finally|if|else|for|while|do|break|continue|return|new|throw|this|super|insert|update|upsert|delete|undelete|merge|instanceof|switch on|when|testMethod|true|false|null)\b|\b(System|String|Integer|Boolean|Decimal|Double|Long|Date|Datetime|Time|Id|List|Set|Map|Object|SObject|Blob|Database|Schema|Test|Limits|JSON|Math)\b|\b(\d+(?:\.\d+)?)\b/g;

function highlightCode(code, keywords, lang) {
  if (!code) return '';
  let html = '';
  let last = 0;
  const plain = text =>
    escapeHtml(text).replace(keywords, (m, kw, fn, num) => {
      if (kw) return `<span class="tok-kw">${kw}</span>`;
      if (fn) return `<span class="tok-fn">${fn}</span>`;
      if (num) return `<span class="tok-num">${num}</span>`;
      return m;
    });
  for (const [s, e, kind] of scanSkippable(code, lang)) {
    html += plain(code.slice(last, s));
    html += span(kind === 'string' ? 'tok-str' : 'tok-comment', code.slice(s, e));
    last = e;
  }
  html += plain(code.slice(last));
  // A trailing newline needs content after it to take up a line in <pre>.
  return html + (code.endsWith('\n') ? ' ' : '');
}

export const highlightSOQL = code => highlightCode(code, SOQL_KEYWORDS, 'soql');
export const highlightApex = code => highlightCode(code, APEX_KEYWORDS, 'apex');

export function highlightJson(code) {
  if (!code) return '';
  const html = escapeHtml(code).replace(
    /("(?:[^"\\\n]|\\.)*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g,
    (m, str, colon, lit, num) => {
      if (str) return `<span class="${colon ? 'tok-key' : 'tok-str'}">${str}</span>${colon || ''}`;
      if (lit) return `<span class="tok-lit">${lit}</span>`;
      if (num) return `<span class="tok-num">${num}</span>`;
      return m;
    }
  );
  return html + (code.endsWith('\n') ? ' ' : '');
}

export function highlightText(code) {
  if (!code) return '';
  return escapeHtml(code) + (code.endsWith('\n') ? ' ' : '');
}

export const HIGHLIGHTERS = {
  soql: highlightSOQL,
  apex: highlightApex,
  json: highlightJson,
  text: highlightText,
};

/**
 * HTML for the marks layer: one block per line (so line numbers and the current
 * line can be styled), with `marks` wrapped in spans. The text itself is drawn
 * transparent by CSS; only backgrounds and underlines show.
 * @param {string} src
 * @param {Array<{start:number, end:number, cls:string}>} marks
 * @param {number} currentLine 0-based, or -1
 */
export function renderMarks(src, marks, currentLine = -1) {
  const lines = src.split('\n');
  const sorted = marks.filter(m => m.end > m.start).sort((a, b) => a.start - b.start);
  let offset = 0;
  let out = '';
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    const ls = offset;
    const le = offset + line.length;
    const here = sorted.filter(m => m.start < le + (m.end > le ? 1 : 0) && m.end > ls);
    let body;
    if (!here.length) {
      body = escapeHtml(line);
    } else {
      const points = new Set([ls, le]);
      for (const m of here) {
        points.add(Math.max(ls, m.start));
        points.add(Math.min(le, m.end));
      }
      const cuts = [...points].sort((a, b) => a - b);
      body = '';
      for (let i = 0; i < cuts.length - 1; i++) {
        const a = cuts[i];
        const b = cuts[i + 1];
        const text = escapeHtml(src.slice(a, b));
        const cls = here.filter(m => m.start <= a && m.end >= b).map(m => m.cls);
        body += cls.length ? `<span class="${cls.join(' ')}">${text}</span>` : text;
      }
      // A mark on an empty line or at the newline still needs something to show.
      if (!line.length) {
        const cls = here.filter(m => m.start <= ls && m.end > ls).map(m => m.cls);
        if (cls.length) body = `<span class="${cls.join(' ')}"> </span>`;
      }
    }
    out += `<div class="ce-line${li === currentLine ? ' cur' : ''}">${body || '&#8203;'}</div>`;
    offset = le + 1;
  }
  return out;
}
