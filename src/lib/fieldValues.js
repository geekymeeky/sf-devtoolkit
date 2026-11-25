// src/lib/fieldValues.js
// Converts values typed into the results grid into what the REST API expects for each
// field type, and decides which columns can be edited at all.

export class FieldValueError extends Error {}

const pad = n => String(n).padStart(2, '0');

/** Can this describe field be written via PATCH on the root object? */
export function isEditableField(field) {
  return !!field && field.updateable === true && !field.calculated && !field.autoNumber;
}

/**
 * @param {object} field  describe field ({ type, name, label, nillable, ... })
 * @param {any} raw       value from an input (string, boolean, etc.)
 * @returns {any}         JSON value to send (null clears the field)
 */
export function coerceFieldValue(field, raw) {
  const type = field?.type || 'string';
  const label = field?.label || field?.name || 'Field';
  if (raw === null || raw === undefined || (typeof raw === 'string' && raw.trim() === '')) {
    if (type === 'boolean') return false;
    return null;
  }
  const s = typeof raw === 'string' ? raw.trim() : raw;
  switch (type) {
    case 'boolean':
      if (typeof s === 'boolean') return s;
      if (/^(true|1|yes)$/i.test(s)) return true;
      if (/^(false|0|no)$/i.test(s)) return false;
      throw new FieldValueError(`${label} must be true or false`);
    case 'int': {
      const n = Number(s);
      if (!Number.isInteger(n)) throw new FieldValueError(`${label} must be a whole number`);
      return n;
    }
    case 'double':
    case 'currency':
    case 'percent': {
      const n = Number(String(s).replace(/,/g, ''));
      if (!Number.isFinite(n)) throw new FieldValueError(`${label} must be a number`);
      return n;
    }
    case 'date': {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new FieldValueError(`${label} must be YYYY-MM-DD`);
      return s;
    }
    case 'datetime': {
      // <input type="datetime-local"> gives local "YYYY-MM-DDTHH:mm"; send UTC ISO.
      const d = new Date(s);
      if (isNaN(d)) throw new FieldValueError(`${label} must be a date and time`);
      return d.toISOString();
    }
    case 'time': {
      const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(s);
      if (!m) throw new FieldValueError(`${label} must be HH:mm`);
      return `${pad(m[1])}:${m[2]}:${m[3] || '00'}.000Z`;
    }
    default:
      return String(s);
  }
}

/** Value as shown in an <input> for editing. */
export function toInputValue(field, v) {
  if (v === null || v === undefined) return '';
  if (field?.type === 'datetime') {
    const d = new Date(String(v).replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
    if (isNaN(d)) return '';
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  return String(v);
}
