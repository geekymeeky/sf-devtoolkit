// Two import steps that call Salesforce before a job: resolving lookups by name, and
// saving a rollback file of the values a job will overwrite.
import * as storage from '../../../lib/storage.js';
import * as sfClient from '../../../lib/sfClient.js';
import { downloadBlob } from '../../../lib/exportUtils.js';
import { mapLimit } from '../../../lib/concurrency.js';
import {
  rollbackFields,
  rollbackQueries,
  rollbackCsv,
  resolveByName,
} from '../../../lib/importTools.js';
import { mappedFields, evaluateMapping, isRequiredField } from '../../../lib/importMapping.js';
import { generateCSV } from '../../../lib/csvParser.js';

const listOf = (label, arr) =>
  arr.length
    ? `${label} (${arr.length}): ${arr.slice(0, 8).join(', ')}${arr.length > 8 ? '…' : ''}\n`
    : '';

/**
 * Resolve lookups mapped by name to Ids, one batched query per 100 names.
 * @returns {Promise<Record<string, Map<string,string>>|null>} null if the user stopped
 */
export async function resolveNameLookupsFor({
  org,
  mapping,
  objectFields,
  lookupTargets,
  rows,
  headers,
  customFields,
  onStatus,
  confirm = msg => window.confirm(msg),
}) {
  const lookupMaps = {};
  const ctx = { headers, customFields };
  for (const name of mappedFields(mapping)) {
    const cfg = mapping[name];
    if (cfg.type !== 'lookup' || cfg.matchBy !== 'Name') continue;
    const field = objectFields.find(f => f.name === name);
    const target = field?.referenceTo?.[0];
    const nameField = lookupTargets[target]?.nameField || 'Name';
    onStatus(`Resolving ${field?.label || name} by name…`);
    const values = rows.map(row => evaluateMapping({ type: 'column', value: cfg.value }, row, ctx));
    const res = await resolveByName(values, {
      object: target,
      nameField,
      query: async soql => (await sfClient.queryAll(org, soql)).records,
    });
    lookupMaps[name] = res.map;
    if (res.ambiguous.length || res.missing.length) {
      const go = confirm(
        `${field?.label || name}: some ${target} names didn't resolve to exactly one record.\n\n` +
          listOf('Matched more than one', res.ambiguous) +
          listOf('Not found', res.missing) +
          '\nThose rows will upload with this lookup blank. Continue?'
      );
      if (!go) return null;
    }
  }
  return lookupMaps;
}

/**
 * Save the current values of the records a job will change, as a CSV that can be
 * re-imported to undo it. Returns false if the user chose to stop.
 */
export async function saveRollbackFor({
  org,
  output,
  objectFields,
  operation,
  selectedObject,
  onStatus,
  confirm = msg => window.confirm(msg),
}) {
  const idCol = output[0].indexOf('Id');
  if (idCol < 0) return true;
  const ids = output.slice(1).map(r => r[idCol]);
  const fields = rollbackFields(objectFields, output[0], operation);
  const queries = rollbackQueries(selectedObject, fields, ids);
  if (!queries.length) return true;
  if (
    sfClient.exceedsApiBudget(org.id, queries.length) &&
    !confirm(
      `Saving the rollback file takes ${queries.length} API calls (over 1% of today's limit). Continue?`
    )
  ) {
    return false;
  }
  onStatus(`Saving rollback file (0 of ${queries.length})…`);
  let done = 0;
  const results = await mapLimit(queries, 4, async soql => {
    const res = await sfClient.queryAll(org, soql, { maxRecords: Infinity });
    onStatus(`Saving rollback file (${++done} of ${queries.length})…`);
    return res.records;
  });
  const failed = results.find(r => !r.ok);
  if (failed) throw new Error(`Couldn't read current values: ${failed.error.message}`);
  const records = results.flatMap(r => r.value);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  downloadBlob(
    rollbackCsv(records, fields),
    `${org.label}_${selectedObject}_rollback_${stamp}.csv`,
    'text/csv;charset=utf-8'
  );
  storage.addAudit({
    orgId: org.id,
    orgLabel: org.label,
    env: org.env,
    method: 'SNAPSHOT',
    path: `rollback file for ${operation} of ${selectedObject}`,
    ok: true,
    status: 200,
    kind: 'rollback-snapshot',
    objectName: selectedObject,
    body: { records: records.length, fields },
  });
  return true;
}

/** A run can span several Bulk jobs; their ids are kept comma-separated. */
export const splitJobIds = jobId =>
  String(jobId || '')
    .split(',')
    .map(x => x.trim())
    .filter(Boolean);

/** One CSV of a run's successful, failed or unprocessed rows across all its jobs. */
export async function fetchJobResults(org, ids, type) {
  const fetchOne = id =>
    type === 'success'
      ? sfClient.getBulkIngestJobSuccessfulResults(org, id)
      : type === 'failed'
        ? sfClient.getBulkIngestJobFailedResults(org, id)
        : sfClient.getBulkIngestJobUnprocessedRecords(org, id);
  let data = '';
  for (const [i, id] of ids.entries()) {
    let part = await fetchOne(id);
    if (i > 0) part = part.slice(part.indexOf('\n') + 1); // drop repeated header
    if (data && part && !data.endsWith('\n')) data += '\n';
    data += part;
  }
  return data;
}

/** Poll an ingest job every 3 seconds until it finishes; reports each state. */
export async function waitForJob(org, id, onState) {
  for (;;) {
    const status = await sfClient.getBulkIngestJobStatus(org, id);
    onState(status.state);
    if (['JobComplete', 'Failed', 'Aborted'].includes(status.state)) return status;
    await new Promise(r => setTimeout(r, 3000));
  }
}

/** Header-only CSV for an object: required fields first, then the other createable ones. */
export function templateCsv(fields) {
  const req = fields.filter(isRequiredField).map(f => f.name);
  const opt = fields.filter(f => !req.includes(f.name) && f.createable).map(f => f.name);
  return generateCSV([[...req, ...opt]]);
}
