// @ts-check
// Compare two query results row by row: what was added, removed or changed. Rows are
// matched by a key column (Id by default; pick another, such as an external ID or Name,
// to compare across orgs where Ids differ).
import { flattenRecords, columnsOf } from './exportUtils.js';

const norm = v =>
  v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);

/**
 * @param {object[]} before  pinned records
 * @param {object[]} after   current records
 * @param {{key?: string, ignore?: string[]}} [opts]
 * @returns {{key: string, columns: string[], added: object[], removed: object[],
 *   changed: {key: string, cells: {column: string, before: any, after: any}[]}[],
 *   unchanged: number, duplicateKeys: string[]}}
 */
export function diffResults(before, after, { key = 'Id', ignore = [] } = {}) {
  const a = flattenRecords(before || []);
  const b = flattenRecords(after || []);
  const skip = new Set(ignore);
  const columns = columnsOf([...a, ...b]).filter(c => c !== key && !skip.has(c));
  const duplicateKeys = [];
  const index = rows => {
    const m = new Map();
    for (const r of rows) {
      const k = norm(r[key]);
      if (m.has(k)) duplicateKeys.push(k);
      m.set(k, r);
    }
    return m;
  };
  const ma = index(a);
  const mb = index(b);
  const added = [];
  const removed = [];
  const changed = [];
  let unchanged = 0;
  for (const [k, rb] of mb) {
    const ra = ma.get(k);
    if (!ra) {
      added.push(rb);
      continue;
    }
    const cells = columns
      .filter(c => norm(ra[c]) !== norm(rb[c]))
      .map(c => ({ column: c, before: ra[c] ?? null, after: rb[c] ?? null }));
    if (cells.length) changed.push({ key: k, cells });
    else unchanged++;
  }
  for (const [k, ra] of ma) if (!mb.has(k)) removed.push(ra);
  return {
    key,
    columns,
    added,
    removed,
    changed,
    unchanged,
    duplicateKeys: [...new Set(duplicateKeys)],
  };
}

/** Columns that hold a value in every row of both sets: good candidates for a key. */
export function candidateKeys(before, after) {
  const rows = [...flattenRecords(before || []), ...flattenRecords(after || [])];
  return columnsOf(rows).filter(c => rows.every(r => norm(r[c]) !== ''));
}
