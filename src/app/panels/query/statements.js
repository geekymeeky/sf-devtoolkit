// Which statement of the editor to run, and where a Salesforce error points in it.
import { splitStatements } from '../../../lib/soqlStatements.js';
import { blankComments, parseErrorPosition, offsetAt, wordAt } from '../../editor/editorCore.js';

/**
 * The statement to run and where it starts in the editor (for error markers).
 * A selection wins; otherwise the statement under the caret. Semicolons inside strings
 * and comments don't split statements.
 * @param {string} src  editor text
 * @param {{start: number, end: number}|null} sel  current selection (caret when equal)
 */
export function statementAt(src, sel) {
  const at = (raw, start) => {
    const lead = raw.length - raw.trimStart().length;
    return { text: raw.trim(), start: start + lead };
  };
  if (sel && sel.start !== sel.end) return at(src.slice(sel.start, sel.end), sel.start);
  const cursor = sel ? sel.start : src.length;
  const parts = splitStatements(src);
  let hit = parts.find(p => cursor >= p.start && cursor <= p.end && p.text);
  if (!hit) hit = parts.filter(p => p.end <= cursor && p.text).pop() || parts.find(p => p.text);
  return hit ? at(src.slice(hit.start, hit.end), hit.start) : { text: '', start: 0 };
}

/** Map "ERROR at Row:R:Column:C" onto the editor text. */
export function errorRangeFor(message, info) {
  const pos = parseErrorPosition(message);
  if (!pos || !info.text) return null;
  const sent = blankComments(info.text);
  const lead = sent.length - sent.trimStart().length;
  const rel = offsetAt(sent.trimStart(), pos.row, pos.column) + lead;
  const [s, e] = wordAt(info.text, rel);
  return { start: info.start + s, end: info.start + e, message };
}
