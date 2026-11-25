// src/lib/exportUtils.js
// Builds files entirely in-memory and triggers a download via a Blob URL.
// No chrome.downloads permission needed, no data ever transits anywhere.

function flattenRecord(record, prefix = '', preserveSubqueries = false) {
  const out = {};
  for (const [key, value] of Object.entries(record)) {
    if (key === 'attributes') continue;
    const path = prefix ? `${prefix}.${key}` : key;
    if (
      preserveSubqueries &&
      value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      value.records &&
      Array.isArray(value.records)
    ) {
      out[path] = value;
    } else if (value && typeof value === 'object' && !Array.isArray(value)) {
      Object.assign(out, flattenRecord(value, path, preserveSubqueries));
    } else if (Array.isArray(value)) {
      out[path] = JSON.stringify(value);
    } else {
      out[path] = value;
    }
  }
  return out;
}

export function flattenRecords(records, preserveSubqueries = false) {
  return records.map(r => flattenRecord(r, '', preserveSubqueries));
}

function csvEscape(val) {
  if (val === null || val === undefined) return '';
  const s = String(val);
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function toCsv(records) {
  const flat = flattenRecords(records);
  const columns = [];
  const seen = new Set();
  for (const row of flat) {
    for (const k of Object.keys(row)) {
      if (!seen.has(k)) {
        seen.add(k);
        columns.push(k);
      }
    }
  }
  const lines = [columns.map(csvEscape).join(',')];
  for (const row of flat) {
    lines.push(columns.map(c => csvEscape(row[c])).join(','));
  }
  return lines.join('\r\n');
}

export function toJson(records) {
  return JSON.stringify(records, null, 2);
}

export function downloadBlob(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function downloadCsv(records, filenameBase) {
  downloadBlob(toCsv(records), `${filenameBase}.csv`, 'text/csv;charset=utf-8');
}

export function downloadJson(records, filenameBase) {
  downloadBlob(toJson(records), `${filenameBase}.json`, 'application/json;charset=utf-8');
}
