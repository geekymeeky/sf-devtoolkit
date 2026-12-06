// The last look before an import runs: object, operation, rows, target org, the dry-run
// result and whether a rollback file will be saved, in one card.
import React from 'react';
import { EnvBadge } from '../../icons.jsx';
import { ROLLBACK_OPS } from '../../../lib/importTools.js';

/** Counts for the card and the Run button (pure, unit-tested). */
export function preflightSummary({ fileData = [], mapping = {}, dryRunResult, skipInvalid }) {
  const total = fileData.length;
  const bad = dryRunResult && !dryRunResult.fromServer ? dryRunResult.badRows.size : 0;
  const toSend = skipInvalid ? total - bad : total;
  const mapped = Object.values(mapping).filter(Boolean).length;
  return { total, bad, toSend, mapped, checked: !!dryRunResult && !dryRunResult.fromServer };
}

export function Preflight({ imp }) {
  const { org, selectedObject, operation, saveRollback, skipInvalid } = imp;
  const s = preflightSummary(imp);
  const isProd = org?.env === 'production';
  const canRollback = ROLLBACK_OPS.has(operation);
  return (
    <dl className={`preflight ${isProd ? 'is-prod' : ''}`} aria-label="Import summary">
      <h3>Before you run</h3>
      <dt>Org</dt>
      <dd>
        {org?.label} {org && <EnvBadge env={org.env} compact />}
        {isProd && <span className="warn"> · you'll type the org name to confirm</span>}
      </dd>
      <dt>Action</dt>
      <dd>
        <strong>{operation}</strong> {selectedObject} records
      </dd>
      <dt>Rows</dt>
      <dd>
        {s.toSend.toLocaleString()} of {s.total.toLocaleString()} will be sent
        {s.bad > 0 && skipInvalid && ` (${s.bad.toLocaleString()} skipped by the check)`}
      </dd>
      <dt>Fields</dt>
      <dd>{s.mapped} mapped</dd>
      <dt>Data check</dt>
      <dd>
        {!s.checked ? (
          <span className="warn">Not run. "Check data" catches most errors before sending.</span>
        ) : s.bad === 0 ? (
          <span className="ok">All rows passed</span>
        ) : (
          <span className="warn">
            {s.bad.toLocaleString()} row{s.bad === 1 ? '' : 's'} with problems
            {skipInvalid ? ', skipped' : ', will be sent anyway'}
          </span>
        )}
      </dd>
      <dt>Rollback file</dt>
      <dd>
        {!canRollback ? (
          <span className="sec-dim">Not available for {operation}</span>
        ) : saveRollback ? (
          <span className="ok">Saved before the job starts</span>
        ) : (
          <span className="warn">Off. Turn it on above to be able to undo.</span>
        )}
      </dd>
    </dl>
  );
}
