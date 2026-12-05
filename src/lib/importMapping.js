// Bulk import logic with no UI: parsing input, auto-mapping columns to fields,
// evaluating mappings and formulas per row, validation, and splitting large uploads.
import { evaluateFormula as evalFormula } from './formula.js';
import { parseCSV, generateCSV } from './csvParser.js';

/** Parse pasted or uploaded text into [headers, ...rows]. JSON must be an array of objects. */
export function parseImportText(text, isJson) {
  let parsed;
  if (isJson) {
    const jsonArr = JSON.parse(text);
    if (!Array.isArray(jsonArr) || jsonArr.length === 0)
      throw new Error('JSON must be a non-empty array of objects');
    const headers = Object.keys(jsonArr[0]);
    parsed = [headers];
    for (const item of jsonArr) parsed.push(headers.map(h => item[h] ?? ''));
  } else {
    parsed = parseCSV(text);
  }
  if (!parsed || parsed.length < 2)
    throw new Error('Data must contain headers and at least one row.');
  return { headers: parsed[0], rows: parsed.slice(1) };
}

/** A field that must have a value on insert. */
export const isRequiredField = f => !f.nillable && !f.defaultedOnCreate && f.createable;

/** Required fields first, then by label. Returns a new array. */
export function sortFieldsRequiredFirst(fields) {
  return [...fields].sort((a, b) => {
    const aReq = isRequiredField(a);
    const bReq = isRequiredField(b);
    if (aReq && !bReq) return -1;
    if (!aReq && bReq) return 1;
    return a.label.localeCompare(b.label);
  });
}

/** Fields that can be mapped for this operation. */
export function isMappableField(f, operation) {
  if (['delete', 'hardDelete'].includes(operation)) return f.name === 'Id';
  return f.createable || (operation === 'update' && f.name === 'Id');
}

const normalize = s =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/**
 * Initial mapping: a column maps to a field when its normalized name equals the
 * field's API name, its label, or the API name without the "__c" suffix.
 * @returns {Record<string, {type:'column', value:string}>}
 */
export function autoMapFields(fields, headers, operation) {
  const map = {};
  for (const f of fields) {
    if (!isMappableField(f, operation)) continue;
    const normField = normalize(f.name);
    const normLabel = normalize(f.label);
    const match = headers.find(h => {
      const normH = normalize(h);
      return normH === normField || normH === normLabel || normH === normField.replace(/c$/, '');
    });
    if (match) map[f.name] = { type: 'column', value: match };
  }
  return map;
}

/**
 * Evaluate a formula against one row. Column names resolve to the row's values; custom
 * source fields can reference other custom fields (depth-limited to avoid cycles).
 */
export function evaluateRowFormula(formula, row, { headers, customFields = [] }, depth = 0) {
  return evalFormula(formula, name => {
    const idx = headers.indexOf(name);
    if (idx >= 0) return row[idx] ?? '';
    const custom = depth < 5 && customFields.find(c => c.name === name);
    if (custom)
      return evaluateRowFormula(custom.formula, row, { headers, customFields }, depth + 1);
    return undefined;
  });
}

/** The value one mapping produces for one row. */
export function evaluateMapping(config, row, ctx) {
  if (!config || !config.value) return '';
  if (config.type === 'column') {
    const idx = ctx.headers.indexOf(config.value);
    if (idx >= 0) return row[idx] || '';
    const custom = (ctx.customFields || []).find(c => c.name === config.value);
    if (custom) return evaluateRowFormula(custom.formula, row, ctx);
    return '';
  }
  if (config.type === 'lookup') {
    // The source column's value; buildOutputRows turns names into Ids when needed.
    return evaluateMapping({ type: 'column', value: config.value }, row, ctx);
  }
  if (config.type === 'constant') return String(config.value);
  if (config.type === 'formula') return evaluateRowFormula(config.value, row, ctx);
  return '';
}

/** Fields with a mapping value, in mapping order. */
export const mappedFields = mapping => Object.keys(mapping).filter(k => mapping[k]?.value);

/** First problem with this mapping, or null. */
export function validateMapping({ mapping, operation, fields }) {
  const active = mappedFields(mapping);
  if (active.length === 0) return 'Please map at least one field.';
  if (['update', 'delete', 'hardDelete'].includes(operation) && !active.includes('Id')) {
    return `${operation} operation requires the 'Id' field to be mapped.`;
  }
  if (operation === 'insert') {
    const missing = fields
      .filter(f => isRequiredField(f) && !active.includes(f.name))
      .map(f => f.label);
    if (missing.length) return `Missing required fields: ${missing.join(', ')}`;
  }
  return null;
}

/**
 * [header, ...rows] for the Bulk API upload.
 * Lookups (`{type: 'lookup', value: column, matchBy}`) need `fields` (the describe):
 * matched by external ID they become a relationship column ("Account.Ext_Id__c");
 * matched by name they're translated with `lookupMaps[field]` (lowercased name → Id),
 * and a name that didn't resolve uploads as blank.
 */
export function buildOutputRows({
  mapping,
  rows,
  headers,
  customFields,
  fields = [],
  lookupMaps = {},
}) {
  const active = mappedFields(mapping);
  const ctx = { headers, customFields };
  const byName = new Map(fields.map(f => [f.name, f]));
  const header = active.map(name => {
    const cfg = mapping[name];
    const f = byName.get(name);
    if (
      cfg?.type === 'lookup' &&
      f?.relationshipName &&
      cfg.matchBy &&
      !['Id', 'Name'].includes(cfg.matchBy)
    ) {
      return `${f.relationshipName}.${cfg.matchBy}`;
    }
    return name;
  });
  const out = rows.map(row =>
    active.map(name => {
      const cfg = mapping[name];
      const v = evaluateMapping(cfg, row, ctx);
      if (cfg?.type === 'lookup' && cfg.matchBy === 'Name') {
        return lookupMaps[name]?.get(String(v).trim().toLowerCase()) || '';
      }
      return v;
    })
  );
  return [header, ...out];
}

/**
 * Bulk API 2.0 accepts one upload of up to ~150 MB per job. Split rows into chunks whose
 * CSV (with the header) stays under `maxBytes`.
 */
export function chunkRowsBySize(header, rows, maxBytes = 90 * 1024 * 1024) {
  const enc = new TextEncoder();
  const headerBytes = enc.encode(generateCSV([header])).length + 2;
  const chunks = [];
  let current = [];
  let size = headerBytes;
  for (const row of rows) {
    const bytes = enc.encode(generateCSV([row])).length + 2;
    if (current.length && size + bytes > maxBytes) {
      chunks.push(current);
      current = [];
      size = headerBytes;
    }
    current.push(row);
    size += bytes;
  }
  if (current.length) chunks.push(current);
  return chunks;
}

/** True if this mapping reads the given column (directly or inside a formula). */
export function mappingUsesColumn(config, header) {
  if (!config) return false;
  return (
    (config.type === 'column' && config.value === header) ||
    (config.type === 'formula' && !!config.value?.includes(`\${${header}}`))
  );
}

/** Replace a trailing "${partial" before the cursor with "${column}". */
export function completeVariable(value, cursor, column) {
  const val = value || '';
  const before = val.substring(0, cursor).replace(/\$\{([^}]*)$/, `\${${column}}`);
  return before + val.substring(cursor);
}
