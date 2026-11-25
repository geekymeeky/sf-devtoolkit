// src/lib/soqlStatements.js
// Splits editor text into statements on ";" while ignoring semicolons inside string
// literals ('…' with \' escapes) and comments (-- and /* */).

/** @returns {{text: string, start: number, end: number}[]} */
export function splitStatements(src) {
  const out = [];
  let start = 0;
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === "'" || c === '"') {
      i++;
      while (i < n && src[i] !== c) i += src[i] === '\\' ? 2 : 1;
      i++;
    } else if (c === '-' && src[i + 1] === '-') {
      while (i < n && src[i] !== '\n') i++;
    } else if (c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end === -1 ? n : end + 2;
    } else if (c === ';') {
      out.push({ text: src.slice(start, i), start, end: i });
      start = ++i;
    } else {
      i++;
    }
  }
  out.push({ text: src.slice(start), start, end: n });
  return out.map(s => ({ ...s, text: s.text.trim() }));
}

/** The statement the cursor is in (or the nearest non-empty one before it). */
export function statementAt(src, cursor) {
  const parts = splitStatements(src);
  const hit = parts.find(p => cursor >= p.start && cursor <= p.end);
  if (hit && hit.text) return hit.text;
  const before = parts.filter(p => p.end <= cursor && p.text);
  return (before[before.length - 1] || parts.find(p => p.text) || { text: '' }).text;
}
