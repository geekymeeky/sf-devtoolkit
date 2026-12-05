// Display order for the results grid. Small results are sorted and filtered inline;
// large ones (WORKER_THRESHOLD rows and up) in a Web Worker so typing a filter or
// clicking a column header never freezes the page.
import { useEffect, useMemo, useRef, useState } from 'react';
import { sortFilterIndexes, WORKER_THRESHOLD } from '../../../lib/gridOps.js';

let datasetSeq = 0;

function makeWorker() {
  try {
    return new Worker(new URL('./gridWorker.js', import.meta.url), { type: 'module' });
  } catch {
    return null; // no worker support: fall back to inline
  }
}

/**
 * @param {object[]} rows  flattened records
 * @param {{sortCol?: string|null, sortDir?: number, filter?: string}} opts
 * @returns {{indexes: ArrayLike<number>, pending: boolean}}
 */
export function useSortedRows(rows, { sortCol, sortDir, filter }) {
  const [workerOk, setWorkerOk] = useState(() => typeof Worker !== 'undefined');
  const useWorker = workerOk && rows.length >= WORKER_THRESHOLD;
  const workerRef = useRef(null);
  const datasetRef = useRef(null);
  const seqRef = useRef(0);
  const [result, setResult] = useState({ id: null, seq: -1, indexes: null });

  const inline = useMemo(
    () => (useWorker ? null : sortFilterIndexes(rows, { sortCol, sortDir, filter })),
    [useWorker, rows, sortCol, sortDir, filter]
  );

  // Hand each new large dataset to the worker once; later runs send only the options.
  useEffect(() => {
    if (!useWorker) return;
    if (!workerRef.current) workerRef.current = makeWorker();
    const w = workerRef.current;
    if (!w) {
      setWorkerOk(false);
      return;
    }
    const id = ++datasetSeq;
    datasetRef.current = id;
    w.onmessage = e => {
      const { id: rid, seq, indexes } = e.data || {};
      if (rid === datasetRef.current && seq === seqRef.current) {
        setResult({ id: rid, seq, indexes });
      }
    };
    w.onerror = () => setWorkerOk(false);
    w.postMessage({ type: 'load', id, rows });
  }, [useWorker, rows]);

  useEffect(() => {
    if (!useWorker || !workerRef.current) return;
    const seq = ++seqRef.current;
    workerRef.current.postMessage({
      type: 'run',
      id: datasetRef.current,
      seq,
      sortCol,
      sortDir,
      filter,
    });
  }, [useWorker, rows, sortCol, sortDir, filter]);

  useEffect(() => () => workerRef.current?.terminate(), []);

  if (!useWorker) return { indexes: inline, pending: false };
  const sameData = result.id === datasetRef.current;
  const fresh = sameData && result.seq === seqRef.current;
  if (fresh) return { indexes: result.indexes, pending: false };
  // Until the worker answers, keep the previous order for this dataset, else natural order.
  return {
    indexes: sameData && result.indexes ? result.indexes : rows.map((_, i) => i),
    pending: true,
  };
}
