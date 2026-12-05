// Web Worker: sorts and filters large result sets off the main thread.
// Protocol:
//   { type: 'load', id, rows }                       keep rows for dataset `id`
//   { type: 'run', id, seq, sortCol, sortDir, filter } → { id, seq, indexes: Int32Array }
import { sortFilterIndexes } from '../../../lib/gridOps.js';

let current = { id: null, rows: [] };

self.onmessage = e => {
  const msg = e.data || {};
  if (msg.type === 'load') {
    current = { id: msg.id, rows: msg.rows || [] };
    return;
  }
  if (msg.type === 'run') {
    if (msg.id !== current.id) return; // stale request for an old dataset
    const indexes = Int32Array.from(sortFilterIndexes(current.rows, msg));
    self.postMessage({ id: msg.id, seq: msg.seq, indexes }, [indexes.buffer]);
  }
};
