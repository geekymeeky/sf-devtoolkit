// Explain results: every plan Salesforce considered, cheapest (the one it uses) first,
// with plain-language advice.
import React from 'react';
import { summarizePlans } from '../../../lib/queryPlan.js';

export function QueryPlan({ plans, onClose }) {
  const { rows, advice } = summarizePlans(plans);
  return (
    <section className="query-plan" aria-label="Query plan">
      <div className="query-plan-head">
        <h4>
          Query plan · {rows.length} plan{rows.length === 1 ? '' : 's'} considered
        </h4>
        {onClose && (
          <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close query plan">
            ×
          </button>
        )}
      </div>
      {advice.map((a, i) => (
        <p key={i} className={`query-plan-advice ${i === 0 && rows[0]?.cost > 1 ? 'warn' : ''}`}>
          {a}
        </p>
      ))}
      <table className="table query-plan-table">
        <thead>
          <tr>
            <th>#</th>
            <th>Operation</th>
            <th>Relative cost</th>
            <th>Expected rows</th>
            <th>Object rows</th>
            <th>Fields</th>
            <th>Notes</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.rank} className={r.chosen ? 'chosen' : ''}>
              <td>{r.chosen ? <span title="Salesforce uses this plan">✓</span> : r.rank}</td>
              <td className="mono">{r.operation}</td>
              <td className={r.cost > 1 ? 'bad' : 'good'}>{isNaN(r.cost) ? '—' : r.cost}</td>
              <td>{isNaN(r.cardinality) ? '—' : r.cardinality.toLocaleString()}</td>
              <td>{isNaN(r.objectRows) ? '—' : r.objectRows.toLocaleString()}</td>
              <td className="mono">{r.fields.join(', ') || '—'}</td>
              <td>{r.notes.join('; ') || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
