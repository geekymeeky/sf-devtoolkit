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

/** Download a string, or an array of string/Blob parts (joined by the browser, not us). */
export function downloadBlob(content, filename, mimeType) {
  const blob = new Blob(Array.isArray(content) ? content : [content], { type: mimeType });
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

/**
 * Somewhere to write a large export piece by piece.
 * - Chrome: a file the user picks (File System Access API). Each piece goes straight to
 *   disk, so memory stays flat however large the export is.
 * - Elsewhere (or if the picker fails): pieces are kept as Blob parts and downloaded on
 *   close. The browser assembles them, so the data is never joined into one string.
 * Call it directly from a click or key handler: the picker needs a user gesture.
 * @returns {Promise<{kind: 'file'|'blob', write(chunk: string): Promise<void>|void,
 *   close(): Promise<void>, abort(): Promise<void>} | null>} null if the user cancelled.
 */
export async function openFileSink(
  filename,
  mimeType,
  { picker = globalThis.showSaveFilePicker } = {}
) {
  if (typeof picker === 'function') {
    try {
      const ext = (filename.match(/\.[a-z0-9]+$/i) || ['.txt'])[0];
      const handle = await picker({
        suggestedName: filename,
        types: [
          { description: ext.slice(1).toUpperCase(), accept: { [mimeType.split(';')[0]]: [ext] } },
        ],
      });
      const writable = await handle.createWritable();
      return {
        kind: 'file',
        write: chunk => writable.write(chunk),
        close: () => writable.close(),
        abort: () => writable.abort().catch(() => {}),
      };
    } catch (e) {
      if (e?.name === 'AbortError') return null; // the user closed the picker
      // SecurityError (no gesture) or unsupported: fall back to a download.
    }
  }
  let parts = [];
  return {
    kind: 'blob',
    write: chunk => {
      parts.push(chunk);
    },
    close: async () => {
      downloadBlob(parts, filename, mimeType);
      parts = [];
    },
    abort: async () => {
      parts = [];
    },
  };
}

// ---------- More formats (2.4) ----------

/** Column order: first-seen across all rows. */
export function columnsOf(flatRows) {
  const columns = [];
  const seen = new Set();
  for (const row of flatRows) {
    for (const k of Object.keys(row)) {
      if (!seen.has(k)) {
        seen.add(k);
        columns.push(k);
      }
    }
  }
  return columns;
}

const cellText = v => (v === null || v === undefined ? '' : String(v));

/** GitHub-flavored Markdown table. Pipes and newlines in values are escaped. */
export function toMarkdown(records) {
  const flat = flattenRecords(records);
  const cols = columnsOf(flat);
  if (!cols.length) return '';
  const esc = v => cellText(v).replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');
  const lines = [
    `| ${cols.map(esc).join(' | ')} |`,
    `| ${cols.map(() => '---').join(' | ')} |`,
    ...flat.map(r => `| ${cols.map(c => esc(r[c])).join(' | ')} |`),
  ];
  return lines.join('\n');
}

/** Tab-separated values with a header row: pastes straight into Excel or Sheets. */
export function toTsv(records) {
  const flat = flattenRecords(records);
  const cols = columnsOf(flat);
  const esc = v => cellText(v).replace(/[\t\r\n]+/g, ' ');
  return [cols.map(esc).join('\t'), ...flat.map(r => cols.map(c => esc(r[c])).join('\t'))].join(
    '\n'
  );
}

const sqlLiteral = v => {
  if (v === null || v === undefined || v === '') return 'NULL';
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  return `'${String(v).replace(/'/g, "''")}'`;
};

/** SQL INSERT statements, one per record. Dotted relationship columns become "Account_Name". */
export function toSqlInsert(records, table = 'records') {
  const flat = flattenRecords(records);
  const cols = columnsOf(flat);
  if (!cols.length) return '';
  const ident = c => `"${c.replace(/\./g, '_').replace(/"/g, '""')}"`;
  const name = ident(table);
  return flat
    .map(
      r =>
        `INSERT INTO ${name} (${cols.map(ident).join(', ')}) VALUES (${cols.map(c => sqlLiteral(r[c])).join(', ')});`
    )
    .join('\n');
}

const apexLiteral = v => {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) return String(v);
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return `Date.valueOf('${s}')`;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(s))
    return `(Datetime) JSON.deserialize('"${s.replace(/\+0000$/, 'Z')}"', Datetime.class)`;
  return `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')}'`;
};

/**
 * Apex test data: a List<SObject> of new records with the queried values. Id, system and
 * relationship fields are left out so it compiles in a test class.
 */
export function toApexTestData(records, sobject = 'SObject') {
  const SKIP =
    /^(Id|CreatedDate|CreatedById|LastModifiedDate|LastModifiedById|SystemModstamp|IsDeleted|LastViewedDate|LastReferencedDate|LastActivityDate)$/;
  const type = /^[A-Za-z][A-Za-z0-9_]*$/.test(sobject) ? sobject : 'SObject';
  const rows = records.map(r => {
    const pairs = Object.entries(r)
      .filter(
        ([k, v]) => k !== 'attributes' && !SKIP.test(k) && (v === null || typeof v !== 'object')
      )
      .map(([k, v]) => `${k} = ${apexLiteral(v)}`);
    return `  new ${type}(${pairs.join(', ')})`;
  });
  return `List<${type}> records = new List<${type}>{\n${rows.join(',\n')}\n};\ninsert records;`;
}
