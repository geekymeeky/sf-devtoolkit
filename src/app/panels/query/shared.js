// Shared state and helpers for the Query panel.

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

export let pendingQuery = null;

export function setPendingQuery(soql) {
  pendingQuery = soql;
}
/**
 * Opens a query in the Query panel from anywhere: a new tab when Query is already open,
 * otherwise the panel opens with it.
 * @param {string} soql
 * @param {(route: string) => void} navigate
 */
export function openInQuery(soql, navigate) {
  if (/^#\/query(\/|\?|$)/.test(window.location.hash || '#/query')) {
    window.dispatchEvent(new CustomEvent('dtk:open-query', { detail: soql }));
  } else {
    setPendingQuery(soql);
    navigate('query');
  }
}
/** Returns and clears a query handed over from another panel. */

export function takePendingQuery() {
  const q = pendingQuery;
  pendingQuery = null;
  return q;
}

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

// Pinned result for "Compare with pinned". Module-level so it survives switching tabs
// and orgs (the Query panel remounts per org), which is what cross-org compare needs.
const pinListeners = new Set();
export const pinnedResult = {
  value: null, // { records, soql, orgLabel, pinnedAt }
  set(v) {
    this.value = v;
    pinListeners.forEach(fn => fn(v));
  },
  subscribe(fn) {
    pinListeners.add(fn);
    return () => pinListeners.delete(fn);
  },
};
