// @ts-check
// Data loader helpers with no UI: re-running failed rows, rollback snapshots, dry-run
// validation against the describe, and lookup resolution by name or external ID.
import { parseCSV, generateCSV } from './csvParser.js';

// ---------- Re-run failed rows ----------

/**
 * Turn a Bulk API failedResults CSV back into importable rows: the `sf__Id` and
 * `sf__Error` columns are dropped (the errors are returned separately, one per row).
 * @returns {{headers: string[], rows: string[][], errors: string[]}}
 */
export function retryRowsFromFailed(csv) {
  const parsed = parseCSV(String(csv || ''));
  if (parsed.length < 2) return { headers: [], rows: [], errors: [] };
  const [head, ...body] = parsed;
  const keep = head.map((h, i) => (/^sf__/i.test(h) ? -1 : i)).filter(i => i >= 0);
  const errIdx = head.findIndex(h => /^sf__Error$/i.test(h));
  return {
    headers: keep.map(i => head[i]),
    rows: body.map(r => keep.map(i => r[i] ?? '')),
    errors: body.map(r => (errIdx >= 0 ? r[errIdx] || '' : '')),
  };
}

/** Mapping that sends each column to the field of the same name (failed-row CSVs use API names). */
export function identityMapping(headers, fields) {
  const byLower = new Map(fields.map(f => [f.name.toLowerCase(), f.name]));
  const map = {};
  for (const h of headers) {
    const name = byLower.get(String(h).toLowerCase());
    if (name) map[name] = { type: 'column', value: h };
    // Relationship columns such as "Account.External_Id__c" keep working as-is.
    else if (h.includes('.')) map[h] = { type: 'column', value: h };
  }
  return map;
}

// ---------- SOQL helpers ----------

/** Quote a value for a SOQL string literal. */
export function soqlString(v) {
  return `'${String(v ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')}'`;
}

/** Split values into groups for `IN (...)` filters that keep the URL well under limits. */
export function inBatches(values, size = 200) {
  const out = [];
  for (let i = 0; i < values.length; i += size) out.push(values.slice(i, i + size));
  return out;
}

const isId = v => /^[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?$/.test(String(v || ''));

// ---------- Rollback snapshot ----------

/** Operations a rollback file can help undo. */
export const ROLLBACK_OPS = new Set(['update', 'delete', 'hardDelete']);

const SKIP_ON_REINSERT = new Set([
  'Id',
  'IsDeleted',
  'CreatedDate',
  'CreatedById',
  'LastModifiedDate',
  'LastModifiedById',
  'SystemModstamp',
  'LastActivityDate',
  'LastViewedDate',
  'LastReferencedDate',
]);

/**
 * Fields to snapshot before a job.
 * - update: the fields the job changes (re-import the file as an update to restore them).
 * - delete / hardDelete: every field that can be set on insert (re-import as an insert;
 *   the records get new Ids). For a plain delete, the Recycle Bin is usually better.
 */
export function rollbackFields(objectFields, mappedNames, operation) {
  if (operation === 'update') {
    const settable = new Set(objectFields.filter(f => f.updateable).map(f => f.name));
    return mappedNames.filter(n => n !== 'Id' && settable.has(n));
  }
  return objectFields
    .filter(
      f =>
        f.createable &&
        !SKIP_ON_REINSERT.has(f.name) &&
        f.type !== 'address' &&
        f.type !== 'location'
    )
    .map(f => f.name);
}

/** SOQL statements that read the current values of `fields` for `ids`. */
export function rollbackQueries(object, fields, ids, batch = 200) {
  const clean = [...new Set(ids.filter(isId))];
  const select = ['Id', ...fields.filter(f => f !== 'Id')].join(', ');
  return inBatches(clean, batch).map(
    group => `SELECT ${select} FROM ${object} WHERE Id IN (${group.map(soqlString).join(', ')})`
  );
}

/** CSV for the rollback file: Id plus the snapshotted fields, values as Salesforce returned them. */
export function rollbackCsv(records, fields) {
  const cols = ['Id', ...fields.filter(f => f !== 'Id')];
  const cell = v =>
    v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
  return generateCSV([cols, ...records.map(r => cols.map(c => cell(r[c])))]);
}

// ---------- Dry run ----------

const NUMERIC = new Set(['int', 'double', 'currency', 'percent', 'long']);
const LENGTHED = new Set([
  'string',
  'textarea',
  'phone',
  'url',
  'email',
  'picklist',
  'multipicklist',
  'combobox',
  'encryptedstring',
]);
const BOOL = /^(true|false|1|0|yes|no)$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:?\d{2})?)?$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Check one value against a field's describe. Returns a problem message or null.
 * @param {object} f  field describe
 * @param {string} value
 * @param {{keyPrefixes?: Record<string,string>}} [opts]  object name → 3-char Id prefix
 */
export function checkValue(f, value, { keyPrefixes = {} } = {}) {
  const v = String(value ?? '');
  if (v === '' || /^#N\/A$/i.test(v)) return null; // blanks are handled by the required check
  switch (f.type) {
    case 'boolean':
      return BOOL.test(v) ? null : `"${v}" is not true or false`;
    case 'date':
      return DATE.test(v) ? null : `"${v}" is not a date (YYYY-MM-DD)`;
    case 'datetime':
      return DATETIME.test(v) ? null : `"${v}" is not a date/time (ISO 8601)`;
    case 'email':
      if (!EMAIL.test(v)) return `"${v}" is not an email address`;
      break;
    case 'id':
      return isId(v) ? null : `"${v}" is not a Salesforce Id`;
    case 'reference': {
      if (!isId(v)) return `"${v}" is not a Salesforce Id`;
      const prefixes = (f.referenceTo || []).map(o => keyPrefixes[o]).filter(Boolean);
      if (prefixes.length && !prefixes.includes(v.slice(0, 3))) {
        return `"${v}" is not a ${(f.referenceTo || []).join(' or ')} Id`;
      }
      return null;
    }
    case 'picklist':
    case 'multipicklist': {
      if (!f.restrictedPicklist) break;
      const allowed = new Set(
        (f.picklistValues || []).filter(p => p.active !== false).map(p => p.value)
      );
      const parts = f.type === 'multipicklist' ? v.split(';') : [v];
      const bad = parts.find(p => !allowed.has(p));
      if (bad !== undefined) return `"${bad}" is not an allowed value`;
      break;
    }
    default:
      if (NUMERIC.has(f.type)) {
        if (!/^-?\d+(\.\d+)?$/.test(v.replace(/,/g, ''))) return `"${v}" is not a number`;
        if (f.type === 'int' && v.includes('.')) return `"${v}" is not a whole number`;
        return null;
      }
  }
  if (LENGTHED.has(f.type) && f.length && v.length > f.length) {
    return `${v.length} characters; the limit is ${f.length}`;
  }
  return null;
}

/**
 * Validate the rows a job would upload, without calling Salesforce.
 * @param {string[][]} output  [header, ...rows] as built for the upload
 * @param {object[]} fields  object describe fields
 * @param {{operation?: string, keyPrefixes?: Record<string,string>, maxIssues?: number}} opts
 * @returns {{issues: {row: number, field: string, message: string}[], badRows: Set<number>,
 *   checked: number, truncated: boolean}}  `row` is 0-based within the data rows
 */
export function dryRun(
  output,
  fields,
  { operation = 'insert', keyPrefixes = {}, maxIssues = 500 } = {}
) {
  const [header = [], ...rows] = output || [];
  const byName = new Map(fields.map(f => [f.name, f]));
  const issues = [];
  const badRows = new Set();
  let truncated = false;
  const required =
    operation === 'insert'
      ? header.filter(h => {
          const f = byName.get(h);
          return f && !f.nillable && !f.defaultedOnCreate && f.createable && f.type !== 'boolean';
        })
      : ['update', 'delete', 'hardDelete'].includes(operation)
        ? ['Id']
        : [];
  rows.forEach((row, r) => {
    header.forEach((h, c) => {
      const value = row[c];
      let message = null;
      if (required.includes(h) && String(value ?? '').trim() === '') message = 'is required';
      else {
        const f = byName.get(h);
        if (f) message = checkValue(f, value, { keyPrefixes });
      }
      if (message) {
        badRows.add(r);
        if (issues.length < maxIssues) issues.push({ row: r, field: h, message });
        else truncated = true;
      }
    });
  });
  return { issues, badRows, checked: rows.length, truncated };
}

/** Drop the given data rows (0-based) from [header, ...rows]. */
export function withoutRows(output, badRows) {
  if (!badRows?.size) return output;
  return [output[0], ...output.slice(1).filter((_, i) => !badRows.has(i))];
}

/** Object name → key prefix ("001"), from describeGlobal().sobjects. */
export function keyPrefixMap(sobjects) {
  const out = {};
  for (const o of sobjects || []) if (o.keyPrefix) out[o.name] = o.keyPrefix;
  return out;
}

// ---------- Lookups ----------

/**
 * Upload column for a lookup mapped by external ID: Bulk API 2.0 resolves
 * "Account.External_Id__c" to the parent record itself.
 */
export function lookupHeader(field, matchBy) {
  if (!matchBy || matchBy === 'Id') return field.name;
  if (matchBy === 'Name') return field.name; // resolved to an Id before upload
  return `${field.relationshipName}.${matchBy}`;
}

/**
 * Resolve lookup values by the target object's name field.
 * @param {string[]} values  values from the file
 * @param {{object: string, nameField?: string, query: (soql: string) => Promise<object[]>}} opts
 * @returns {Promise<{map: Map<string,string>, ambiguous: string[], missing: string[], queries: number}>}
 *   `map` is keyed by the lowercased value
 */
export async function resolveByName(values, { object, nameField = 'Name', query }) {
  const distinct = [...new Set(values.map(v => String(v ?? '').trim()).filter(Boolean))];
  const found = new Map(); // lower → Set of ids
  const batches = inBatches(distinct, 100);
  for (const group of batches) {
    const soql = `SELECT Id, ${nameField} FROM ${object} WHERE ${nameField} IN (${group.map(soqlString).join(', ')})`;
    for (const rec of await query(soql)) {
      const key = String(rec[nameField] ?? '').toLowerCase();
      if (!found.has(key)) found.set(key, new Set());
      found.get(key).add(rec.Id);
    }
  }
  const map = new Map();
  const ambiguous = [];
  const missing = [];
  for (const v of distinct) {
    const ids = found.get(v.toLowerCase());
    if (!ids) missing.push(v);
    else if (ids.size > 1) ambiguous.push(v);
    else map.set(v.toLowerCase(), [...ids][0]);
  }
  return { map, ambiguous, missing, queries: batches.length };
}

// ---------- Import templates ----------

/**
 * A reusable import: object, operation, options and mapping in one record.
 * Older saved mappings ({name, object, mapping}) are upgraded on read.
 */
export function normalizeTemplate(t) {
  if (!t || !t.name) return null;
  return {
    name: String(t.name),
    object: t.object || '',
    operation: t.operation || 'insert',
    externalIdField: t.externalIdField || '',
    mapping: t.mapping || {},
    customFields: Array.isArray(t.customFields) ? t.customFields : [],
    savedAt: t.savedAt || 0,
  };
}
