// @ts-check
// Bind variables in SOQL: write `WHERE AccountId = :accountId` and DevToolkit asks for
// the value, then substitutes a correctly quoted literal before sending. The REST API
// has no binds of its own, so this is plain text substitution, done safely.

const DATE_LITERAL =
  /^(YESTERDAY|TODAY|TOMORROW|(LAST|THIS|NEXT)_(WEEK|MONTH|QUARTER|YEAR|FISCAL_QUARTER|FISCAL_YEAR|90_DAYS)|(LAST|NEXT)_N_(DAYS|WEEKS|MONTHS|QUARTERS|YEARS|FISCAL_QUARTERS|FISCAL_YEARS):\d+|N_(DAYS|WEEKS|MONTHS|QUARTERS|YEARS|FISCAL_QUARTERS|FISCAL_YEARS)_AGO:\d+)$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/;
const NUMBER = /^-?\d+(\.\d+)?$/;

/**
 * Every `:name` outside strings and comments, in order.
 * Date literals like LAST_N_DAYS:30 and times like 10:30:00 are not binds (a bind name
 * starts with a letter or underscore and isn't glued to the word before it).
 * @returns {{name: string, start: number, end: number, inList: boolean}[]}
 */
export function scanBinds(soql) {
  const src = String(soql || '');
  const out = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === "'" || c === '"') {
      i++;
      while (i < n && src[i] !== c) i += src[i] === '\\' ? 2 : 1;
      i++;
      continue;
    }
    if (c === '-' && src[i + 1] === '-') {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end === -1 ? n : end + 2;
      continue;
    }
    if (c === ':' && /[A-Za-z_]/.test(src[i + 1] || '') && !/[A-Za-z0-9_]/.test(src[i - 1] || '')) {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_]/.test(src[j])) j++;
      const before = src.slice(0, i).replace(/\s+$/, '');
      out.push({
        name: src.slice(i + 1, j),
        start: i,
        end: j,
        inList: /\bIN$|\bINCLUDES$|\bEXCLUDES$/i.test(before),
      });
      i = j;
      continue;
    }
    i++;
  }
  return out;
}

/** Distinct bind names, in first-seen order. */
export function bindNames(soql) {
  return [...new Set(scanBinds(soql).map(b => b.name))];
}

const quote = s => `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

/**
 * SOQL literal for a value typed by the user.
 * Numbers, true/false/null, dates, date-times and date literals (LAST_N_DAYS:7) are
 * used as-is; text already in single quotes is kept; everything else is quoted.
 * For `IN :ids`, a comma-separated value becomes a list: ('a', 'b').
 */
export function bindLiteral(value, { inList = false } = {}) {
  const raw = String(value ?? '').trim();
  if (inList) {
    if (/^\(.*\)$/.test(raw)) return raw;
    const parts = raw
      .split(/[,\n]/)
      .map(s => s.trim())
      .filter(Boolean);
    return `(${parts.map(p => bindLiteral(p)).join(', ')})`;
  }
  if (/^'.*'$/.test(raw) && raw.length >= 2) return raw;
  // "007" keeps its quotes: a leading zero means text (codes, zip codes), not a number.
  if ((NUMBER.test(raw) && !/^-?0\d/.test(raw)) || /^(true|false|null)$/i.test(raw)) return raw;
  if (DATE.test(raw) || DATETIME.test(raw) || DATE_LITERAL.test(raw)) return raw;
  return quote(raw);
}

/**
 * Replace every bind with its value.
 * @param {string} soql
 * @param {Record<string,string>} values
 * @returns {{soql: string, missing: string[]}}
 */
export function applyBinds(soql, values = {}) {
  const binds = scanBinds(soql);
  const missing = [
    ...new Set(binds.filter(b => !String(values[b.name] ?? '').trim()).map(b => b.name)),
  ];
  if (missing.length) return { soql, missing };
  let out = '';
  let last = 0;
  for (const b of binds) {
    out += soql.slice(last, b.start) + bindLiteral(values[b.name], { inList: b.inList });
    last = b.end;
  }
  return { soql: out + soql.slice(last), missing: [] };
}
