// @ts-check
// Field-creator wizard: validate a new custom field and build the Tooling API
// `CustomField` record for it. Creating goes through authedFetch (read-only guard, audit).

export const FIELD_TYPES = [
  { type: 'Text', label: 'Text', length: true },
  { type: 'TextArea', label: 'Text area' },
  { type: 'LongTextArea', label: 'Long text area', length: true, lines: true },
  { type: 'Number', label: 'Number', precision: true },
  { type: 'Currency', label: 'Currency', precision: true },
  { type: 'Percent', label: 'Percent', precision: true },
  { type: 'Checkbox', label: 'Checkbox' },
  { type: 'Date', label: 'Date' },
  { type: 'DateTime', label: 'Date/time' },
  { type: 'Email', label: 'Email' },
  { type: 'Phone', label: 'Phone' },
  { type: 'Url', label: 'URL' },
  { type: 'Picklist', label: 'Picklist', values: true },
  { type: 'MultiselectPicklist', label: 'Multi-select picklist', values: true },
  { type: 'Lookup', label: 'Lookup', reference: true },
];

/** "Customer Tier" → "Customer_Tier". */
export function apiNameFromLabel(label) {
  return String(label || '')
    .normalize('NFKD')
    .replace(/[^\w\s]/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^(\d)/, 'X$1')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
}

/**
 * Validate the form. Returns a list of problems (empty when it can be created).
 * @param {object} f  {object, label, name, type, length, precision, scale, values, referenceTo, relationshipName}
 * @param {string[]} existing  existing field API names on the object
 */
export function validateField(f, existing = []) {
  const errs = [];
  const def = FIELD_TYPES.find(t => t.type === f.type);
  if (!f.object) errs.push('Pick an object.');
  if (!f.label?.trim()) errs.push('Enter a label.');
  if (!def) errs.push('Pick a field type.');
  if (!/^[A-Za-z][A-Za-z0-9]*(_[A-Za-z0-9]+)*$/.test(f.name || ''))
    errs.push(
      'The API name must start with a letter and use letters, digits and single underscores.'
    );
  if ((f.name || '').length > 40) errs.push('The API name can be at most 40 characters.');
  const full = `${f.name}__c`.toLowerCase();
  if (existing.some(n => n.toLowerCase() === full)) errs.push(`${f.name}__c already exists.`);
  if (def?.length) {
    const max = f.type === 'Text' ? 255 : 131072;
    const n = Number(f.length);
    if (!Number.isInteger(n) || n < 1 || n > max) errs.push(`Length must be 1 to ${max}.`);
  }
  if (def?.precision) {
    const p = Number(f.precision);
    const s = Number(f.scale);
    if (!Number.isInteger(p) || p < 1 || p > 18) errs.push('Total digits must be 1 to 18.');
    if (!Number.isInteger(s) || s < 0 || s > p)
      errs.push('Decimal places must be 0 to the total digits.');
  }
  if (def?.values) {
    const vals = splitValues(f.values);
    if (!vals.length) errs.push('Enter at least one picklist value.');
    if (new Set(vals.map(v => v.toLowerCase())).size !== vals.length)
      errs.push('Picklist values must be unique.');
  }
  if (def?.reference) {
    if (!f.referenceTo) errs.push('Pick the object to look up.');
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(f.relationshipName || ''))
      errs.push('Enter a relationship name.');
  }
  return errs;
}

export const splitValues = text =>
  String(text || '')
    .split(/\r?\n/)
    .map(s => s.trim())
    .filter(Boolean);

/** Tooling API body for POST /tooling/sobjects/CustomField. */
export function customFieldBody(f) {
  const meta = { label: f.label.trim(), type: f.type, description: f.description || undefined };
  if (f.helpText) meta.inlineHelpText = f.helpText;
  switch (f.type) {
    case 'Text':
      meta.length = Number(f.length);
      break;
    case 'LongTextArea':
      meta.length = Number(f.length);
      meta.visibleLines = Number(f.lines) || 5;
      break;
    case 'Number':
    case 'Currency':
    case 'Percent':
      meta.precision = Number(f.precision);
      meta.scale = Number(f.scale);
      break;
    case 'Checkbox':
      meta.defaultValue = f.defaultChecked ? 'true' : 'false';
      break;
    case 'Picklist':
    case 'MultiselectPicklist':
      meta.valueSet = {
        restricted: true,
        valueSetDefinition: {
          sorted: false,
          value: splitValues(f.values).map(v => ({ fullName: v, label: v, default: false })),
        },
      };
      if (f.type === 'MultiselectPicklist') meta.visibleLines = 4;
      break;
    case 'Lookup':
      meta.referenceTo = f.referenceTo;
      meta.relationshipName = f.relationshipName;
      meta.relationshipLabel = f.relationshipLabel || f.label.trim();
      meta.deleteConstraint = 'SetNull';
      break;
    default:
  }
  if (f.required && !['Checkbox', 'LongTextArea', 'TextArea'].includes(f.type)) {
    meta.required = true;
    // A required lookup can't be cleared when the parent is deleted.
    if (f.type === 'Lookup') meta.deleteConstraint = 'Restrict';
  }
  if (f.unique && ['Text', 'Number', 'Email'].includes(f.type)) meta.unique = true;
  if (f.externalId && ['Text', 'Number', 'Email'].includes(f.type)) meta.externalId = true;
  return { FullName: `${f.object}.${f.name}__c`, Metadata: JSON.parse(JSON.stringify(meta)) };
}

/** Field permissions to grant read (and edit) on the new field for chosen permission sets. */
export function fieldPermissionRecords(fullName, permissionSetIds, { edit = true } = {}) {
  const [object] = fullName.split('.');
  return permissionSetIds.map(id => ({
    attributes: { type: 'FieldPermissions' },
    ParentId: id,
    SobjectType: object,
    Field: fullName,
    PermissionsRead: true,
    PermissionsEdit: edit,
  }));
}
