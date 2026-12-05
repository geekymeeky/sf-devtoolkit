// Before running an import: check every row against the describe (dry run), save a
// rollback file, and choose whether rows with problems are skipped.
import React from 'react';
import { ROLLBACK_OPS } from '../../../lib/importTools.js';

export function SafetyChecks({ imp }) {
  const {
    operation,
    saveRollback,
    setSaveRollback,
    skipInvalid,
    setSkipInvalid,
    dryRunResult,
    runDryRun,
    jobStatus,
  } = imp;
  const canRollback = ROLLBACK_OPS.has(operation);
  const r = dryRunResult;
  return (
    <section className="import-safety" aria-label="Checks before importing">
      <div className="import-safety-row">
        <button className="btn btn-sm" onClick={runDryRun} disabled={!!jobStatus}>
          {jobStatus || 'Check data'}
        </button>
        <span className="sec-dim">
          Checks types, required fields, lengths, picklist values and Id prefixes, without changing
          anything.
        </span>
      </div>
      <label className="import-safety-opt">
        <input
          type="checkbox"
          checked={skipInvalid}
          onChange={e => setSkipInvalid(e.target.checked)}
        />
        Skip rows that fail the check
      </label>
      <label className={`import-safety-opt ${canRollback ? '' : 'disabled'}`}>
        <input
          type="checkbox"
          checked={canRollback && saveRollback}
          disabled={!canRollback}
          onChange={e => setSaveRollback(e.target.checked)}
        />
        Save a rollback file first
        <span className="sec-dim">
          {canRollback
            ? operation === 'update'
              ? ' (current values of the mapped fields; re-import it as an update to undo)'
              : ' (every field of the records; re-import it as an insert, with new Ids)'
            : ' (for update and delete)'}
        </span>
      </label>

      {r && (
        <div className="import-check-result" role="status">
          {r.fromServer ? (
            <strong>Salesforce errors from the last run</strong>
          ) : r.badRows.size === 0 ? (
            <strong className="ok">All {r.checked.toLocaleString()} rows passed.</strong>
          ) : (
            <strong className="bad">
              {r.badRows.size.toLocaleString()} of {r.checked.toLocaleString()} rows have problems
              {r.truncated ? ' (first 500 shown)' : ''}.
            </strong>
          )}
          {r.issues.length > 0 && (
            <div className="import-check-table">
              <table className="table">
                <thead>
                  <tr>
                    <th>Row</th>
                    <th>Field</th>
                    <th>Problem</th>
                  </tr>
                </thead>
                <tbody>
                  {r.issues.slice(0, 200).map((i, k) => (
                    <tr key={k}>
                      <td className="mono">{i.row + 1}</td>
                      <td className="mono">{i.field}</td>
                      <td>{i.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
