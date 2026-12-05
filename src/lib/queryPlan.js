// @ts-check
// Query plan ("explain") results as a ranked table with plain-language advice.

/**
 * @param {object[]} plans  `plans` from /query/?explain=
 * @returns {{rows: {rank: number, chosen: boolean, operation: string, cost: number,
 *   cardinality: number, objectRows: number, fields: string[], notes: string[]}[],
 *   advice: string[]}}
 */
export function summarizePlans(plans = []) {
  const rows = [...plans]
    .map(p => ({
      operation: p.leadingOperationType || 'Unknown',
      cost: Number(p.relativeCost ?? NaN),
      cardinality: Number(p.cardinality ?? NaN),
      objectRows: Number(p.sobjectCardinality ?? NaN),
      object: p.sobjectType || '',
      fields: p.fields || [],
      notes: (p.notes || []).map(n => n.description).filter(Boolean),
    }))
    .sort((a, b) => (isNaN(a.cost) ? 1 : isNaN(b.cost) ? -1 : a.cost - b.cost))
    .map((r, i) => ({ ...r, rank: i + 1, chosen: i === 0 }));
  const advice = [];
  const best = rows[0];
  if (best) {
    if (best.cost > 1 || /TableScan/i.test(best.operation)) {
      advice.push(
        'Salesforce will scan the whole table. Add a selective filter on an indexed field (Id, Name, an external ID, a lookup, CreatedDate or SystemModstamp) to use an index.'
      );
    } else if (/Index/i.test(best.operation)) {
      advice.push(
        `Uses an index${best.fields.length ? ` on ${best.fields.join(', ')}` : ''}: this query is selective.`
      );
    } else if (/Sharing/i.test(best.operation)) {
      advice.push(
        'Driven by sharing: the running user can see few enough rows to start from them.'
      );
    }
    if (!isNaN(best.cardinality) && !isNaN(best.objectRows) && best.objectRows > 0) {
      const pct = Math.round((best.cardinality / best.objectRows) * 1000) / 10;
      advice.push(
        `Expected to return about ${best.cardinality.toLocaleString()} of ${best.objectRows.toLocaleString()} rows (${pct}%).`
      );
    }
  }
  return { rows, advice };
}
