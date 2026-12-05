// @ts-check
// Sorting and filtering for the results grid, as plain functions over flattened rows.
// Used inline for small results and inside a Web Worker for large ones (gridWorker.js),
// so both paths give identical results.

/** Compare two cell values; nulls last whatever the direction. */
export function compareCells(va, vb, dir = 1) {
  if (va === vb) return 0;
  if (va === undefined || va === null) return 1;
  if (vb === undefined || vb === null) return -1;
  if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
  return String(va).localeCompare(String(vb), undefined, { numeric: true }) * dir;
}

/** True if any scalar cell of the row contains `q` (already lowercased). */
export function rowMatches(row, q) {
  for (const v of Object.values(row)) {
    if (v !== null && v !== undefined && typeof v !== 'object') {
      if (String(v).toLowerCase().includes(q)) return true;
    }
  }
  return false;
}

/**
 * Indexes of `rows` in display order: sorted by `sortCol` (stable), then filtered by a
 * case-insensitive text match.
 * @param {object[]} rows  flattened records
 * @param {{sortCol?: string|null, sortDir?: number, filter?: string}} opts
 * @returns {number[]}
 */
export function sortFilterIndexes(rows, { sortCol = null, sortDir = 1, filter = '' } = {}) {
  let idx = rows.map((_, i) => i);
  if (sortCol) {
    idx.sort((a, b) => compareCells(rows[a][sortCol], rows[b][sortCol], sortDir) || a - b);
  }
  const q = String(filter || '')
    .trim()
    .toLowerCase();
  if (q) idx = idx.filter(i => rowMatches(rows[i], q));
  return idx;
}

/** Rows at or above this count are sorted and filtered off the main thread. */
export const WORKER_THRESHOLD = 20000;
