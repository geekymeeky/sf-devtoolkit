// This org's result vs. another org's ("Run in another org and compare"): added, removed
// and changed rows by a key column.
import React, { useMemo, useState } from 'react';
import { Dialog } from '../../Dialog.jsx';
import { diffResults, candidateKeys } from '../../../lib/resultDiff.js';
import { flattenRecords } from '../../../lib/exportUtils.js';

const show = v =>
  v === null || v === undefined || v === ''
    ? '∅'
    : typeof v === 'object'
      ? JSON.stringify(v)
      : String(v);

export default function CompareView({ pinned, current, currentOrgLabel, onClose }) {
  const keys = useMemo(() => candidateKeys(pinned.records, current), [pinned, current]);
  const sameOrg = pinned.orgLabel === currentOrgLabel;
  const [key, setKey] = useState(() =>
    sameOrg && keys.includes('Id') ? 'Id' : keys.find(k => k !== 'Id') || keys[0] || 'Id'
  );
  const [ignoreId, setIgnoreId] = useState(!sameOrg);
  const d = useMemo(
    () =>
      diffResults(pinned.records, current, { key, ignore: ignoreId && key !== 'Id' ? ['Id'] : [] }),
    [pinned, current, key, ignoreId]
  );
  const flatRow = r => flattenRecords([r])[0] || r;

  return (
    <Dialog onClose={onClose} width="900px" className="compare-dialog">
      <h2>Compare results</h2>
      <p className="sec-dim">
        {pinned.orgLabel}: {pinned.records.length.toLocaleString()} rows · {currentOrgLabel}:{' '}
        {current.length.toLocaleString()} rows
      </p>
      <div className="compare-controls">
        <label>
          Match rows by{' '}
          <select value={key} onChange={e => setKey(e.target.value)} aria-label="Match rows by">
            {(keys.length ? keys : ['Id']).map(k => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </label>
        {key !== 'Id' && (
          <label>
            <input
              type="checkbox"
              checked={ignoreId}
              onChange={e => setIgnoreId(e.target.checked)}
            />{' '}
            Ignore Id differences
          </label>
        )}
      </div>
      <div className="compare-summary" role="status">
        <span className="added">+{d.added.length} added</span>
        <span className="removed">−{d.removed.length} removed</span>
        <span className="changed">~{d.changed.length} changed</span>
        <span className="sec-dim">{d.unchanged} unchanged</span>
        {d.duplicateKeys.length > 0 && (
          <span className="warn">
            {d.duplicateKeys.length} duplicate {key} value(s): rows with the same key are compared
            once
          </span>
        )}
      </div>
      <div className="compare-body">
        {d.changed.length > 0 && (
          <>
            <h3>Changed</h3>
            <table className="table">
              <thead>
                <tr>
                  <th>{key}</th>
                  <th>Field</th>
                  <th>Pinned</th>
                  <th>Now</th>
                </tr>
              </thead>
              <tbody>
                {d.changed.slice(0, 500).flatMap(c =>
                  c.cells.map((cell, i) => (
                    <tr key={`${c.key}|${cell.column}`}>
                      <td className="mono">{i === 0 ? c.key : ''}</td>
                      <td className="mono">{cell.column}</td>
                      <td className="removed">{show(cell.before)}</td>
                      <td className="added">{show(cell.after)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </>
        )}
        {[
          ['Added', d.added, 'added'],
          ['Removed', d.removed, 'removed'],
        ].map(([title, rows, cls]) =>
          rows.length ? (
            <React.Fragment key={title}>
              <h3>{title}</h3>
              <ul className={`compare-list ${cls}`}>
                {rows.slice(0, 200).map((r, i) => {
                  const f = flatRow(r);
                  return (
                    <li key={i}>
                      <span className="mono">{show(f[key])}</span>{' '}
                      <span className="sec-dim">
                        {Object.entries(f)
                          .filter(([k]) => k !== key)
                          .slice(0, 4)
                          .map(([k, v]) => `${k}: ${show(v)}`)
                          .join(' · ')}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </React.Fragment>
          ) : null
        )}
        {!d.added.length && !d.removed.length && !d.changed.length && (
          <p className="compare-same">The results are identical.</p>
        )}
      </div>
      <div className="modal-actions">
        <button className="btn btn-primary" onClick={onClose}>
          Close
        </button>
      </div>
    </Dialog>
  );
}
