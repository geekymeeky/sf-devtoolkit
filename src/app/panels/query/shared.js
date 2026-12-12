// Shared state and helpers for the Query panel.
import { scanBinds } from '../../../lib/soqlBinds.js';

// Grid display preferences (from Settings → Appearance). Read on panel mount.
export const gridPrefs = { dateDisplay: 'local' };

export const SF_DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:?\d{2})$/;

export const pad2 = n => String(n).padStart(2, '0');
/** "2026-11-25T17:48:11.000+0000" -> "2026-11-25 17:48:11" in the viewer's local time. */

export function formatDateTime(v) {
  const d = new Date(String(v).replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
  if (isNaN(d)) return String(v);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

export const DEFAULT_QUERY = '';

export const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export function formatSoql(query) {
  if (!query) return '';
  let strings = [];
  let masked = query.replace(/'[^']*'/g, match => {
    strings.push(match);
    return `__STR_${strings.length - 1}__`;
  });
  let out = masked.replace(/\s+/g, ' ');
  const keywords =
    /\b(select|from|where|and|or|order by|group by|limit|offset|with|nulls last|nulls first|asc|desc|like|in|not|having|for update|for view|for reference)\b/gi;
  out = out.replace(keywords, match => match.toUpperCase());
  out = out.replace(/\b(FROM|WHERE|ORDER BY|GROUP BY|LIMIT|OFFSET|HAVING|WITH)\b/g, '\n$1');
  out = out.replace(/\b(AND|OR)\b/g, '\n  $1');
  out = out.replace(/,/g, ', ');
  out = out.replace(/  +/g, ' ');
  out = out.replace(/\( /g, '(').replace(/ \)/g, ')');
  let lines = out.split('\n');
  let indent = 0;
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].trim();
    if (!line) continue;
    let opens = (line.match(/\(/g) || []).length;
    let closes = (line.match(/\)/g) || []).length;
    if (line.startsWith(')')) {
      indent = Math.max(0, indent - 1);
    }
    lines[i] = '  '.repeat(indent) + line;
    if (opens > closes) {
      indent += opens - closes;
    } else if (closes > opens && !line.startsWith(')')) {
      indent = Math.max(0, indent - (closes - opens));
    }
  }
  let formatted = lines.join('\n');
  strings.forEach((str, i) => {
    formatted = formatted.replace(`__STR_${i}__`, str);
  });
  return formatted.trim();
}

/**
 * A query handed to the Query panel from elsewhere (palette, Saved, Metadata, logs, the
 * search on Salesforce pages). `run` asks for it to run once its tab opens.
 * @typedef {{soql: string, run?: boolean, name?: string}} Handoff
 */
/** @type {Handoff | null} */
let pendingQuery = null;

/** @param {string} soql @param {{run?: boolean, name?: string}} [opts] */
export function setPendingQuery(soql, opts = {}) {
  pendingQuery = { soql, ...opts };
}
/**
 * Opens a query in the Query panel from anywhere, in a new tab next to the ones already
 * open. With `run`, it runs straight away (reads only: see canAutoRun).
 * @param {string} soql
 * @param {(route: string) => void} navigate
 * @param {{run?: boolean, name?: string}} [opts]
 */
export function openInQuery(soql, navigate, opts = {}) {
  if (/^#\/query(\/|\?|$)/.test(window.location.hash || '#/query')) {
    window.dispatchEvent(new CustomEvent('dtk:open-query', { detail: { soql, ...opts } }));
  } else {
    setPendingQuery(soql, opts);
    navigate('query');
  }
}
/** Returns and clears a query handed over from another panel. @returns {Handoff | null} */
export function takePendingQuery() {
  const q = pendingQuery;
  pendingQuery = null;
  return q;
}

/**
 * Whether a handed-over statement may run without a click: a plain SELECT or FIND with no
 * :bind variables to fill in. Writes never come through here; this only skips the Run click.
 * @param {string} soql
 */
export function canAutoRun(soql) {
  return /^\s*(SELECT|FIND)\b/i.test(soql || '') && scanBinds(soql).length === 0;
}

/** A Salesforce record Id: 15 or 18 characters, letters and digits. */
export const RECORD_ID = /^[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/;

/**
 * The query that shows every field of one record, with its object found from the Id's
 * 3-character prefix in the org's object list. Null when the prefix isn't known.
 * @param {string} id
 * @param {Array<{name: string, keyPrefix?: string}> | null} objects
 */
export function recordLookup(id, objects) {
  const clean = String(id || '').trim();
  if (!RECORD_ID.test(clean)) return null;
  const obj = (objects || []).find(o => o.keyPrefix && o.keyPrefix === clean.slice(0, 3));
  if (!obj) return null;
  return {
    object: obj.name,
    soql: `SELECT FIELDS(ALL) FROM ${obj.name} WHERE Id = '${clean}' LIMIT 1`,
  };
}

/**
 * Query tabs (with their results) kept while you visit other sections, for this page and
 * one org. Leaving Query used to throw them away.
 * @type {{orgId: string | null, tabs: any[] | null, activeTabId: string | null}}
 */
export const tabSession = { orgId: null, tabs: null, activeTabId: null };

export function escapeHtmlLocal(s) {
  return String(s ?? '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
}

export function exportFilenameBase(soql, org) {
  const m = soql.match(/\bFROM\s+([A-Za-z_][A-Za-z0-9_]*)/i);
  const obj = m ? m[1] : 'query';
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  return `${org.label.replace(/[^a-z0-9]+/gi, '_')}_${obj}_${stamp}`;
}

// --- Local Cache ---
export const localCache = { orgId: null, global: null, sobjects: {} };

export function extractObjectName(soql) {
  if (!soql) return null;
  const match = soql.match(/\bfrom\s+([a-z0-9_]+)\b/i);
  return match ? match[1] : null;
}
