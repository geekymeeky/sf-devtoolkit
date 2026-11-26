// Pure text helpers behind the lightweight code editor (no DOM, unit-tested).
// The editor itself stays a <textarea> with highlighted overlays; these functions
// decide what text to insert and where to put the caret.

const OPENERS = { '(': ')', '[': ']', '{': '}' };
const CLOSERS = { ')': '(', ']': '[', '}': '{' };
const QUOTES = new Set(["'", '"']);

/**
 * Byte ranges of string literals and comments, which bracket matching and
 * auto-closing should ignore. Handles '…' and "…" with backslash escapes,
 * `-- …` and `// …` line comments (per `lang`), and block comments.
 * @returns {Array<[number, number, 'string'|'comment']>}
 */
export function scanSkippable(src, lang = 'soql') {
  const out = [];
  const n = src.length;
  let i = 0;
  while (i < n) {
    const c = src[i];
    if (QUOTES.has(c)) {
      const s = i++;
      while (i < n && src[i] !== c && src[i] !== '\n') i += src[i] === '\\' ? 2 : 1;
      i = Math.min(n, i + 1);
      out.push([s, i, 'string']);
    } else if (
      (c === '-' && src[i + 1] === '-' && lang === 'soql') ||
      (c === '/' && src[i + 1] === '/' && lang !== 'json')
    ) {
      const s = i;
      while (i < n && src[i] !== '\n') i++;
      out.push([s, i, 'comment']);
    } else if (c === '/' && src[i + 1] === '*' && lang !== 'json') {
      const s = i;
      const end = src.indexOf('*/', i + 2);
      i = end === -1 ? n : end + 2;
      out.push([s, i, 'comment']);
    } else {
      i++;
    }
  }
  return out;
}

function inRanges(ranges, pos) {
  for (const [s, e] of ranges) {
    if (pos >= s && pos < e) return true;
    if (s > pos) break;
  }
  return false;
}

/** True if a caret at `pos` sits inside a string or comment (not just before one). */
function caretInside(ranges, src, pos) {
  return ranges.some(([s, e, kind]) => {
    if (pos <= s) return false;
    if (pos < e) return true;
    // At the end of an unterminated string or a line comment running to the end.
    if (pos === e && e === src.length) {
      return kind === 'comment'
        ? !src.slice(s, e).startsWith('/*')
        : e - s < 2 || src[e - 1] !== src[s];
    }
    return false;
  });
}

/**
 * The bracket next to the caret and its partner, or null.
 * Looks at the character before the caret first, then the one after.
 * @returns {{open: number, close: number} | {open: number, close: -1} | null}
 */
export function findMatchingBracket(src, caret, lang = 'soql') {
  const skip = scanSkippable(src, lang);
  for (const pos of [caret - 1, caret]) {
    const ch = src[pos];
    if (pos < 0 || !ch || inRanges(skip, pos)) continue;
    if (OPENERS[ch]) {
      const close = scan(src, pos, 1, ch, OPENERS[ch], skip);
      return { open: pos, close };
    }
    if (CLOSERS[ch]) {
      const open = scan(src, pos, -1, ch, CLOSERS[ch], skip);
      return { open, close: pos };
    }
  }
  return null;
}

function scan(src, from, dir, self, partner, skip) {
  let depth = 0;
  for (let i = from; i >= 0 && i < src.length; i += dir) {
    if (inRanges(skip, i)) continue;
    if (src[i] === self) depth++;
    else if (src[i] === partner && --depth === 0) return i;
  }
  return -1;
}

/** 0-based line index of a character offset. */
export function lineOf(src, pos) {
  let n = 0;
  for (let i = 0; i < pos && i < src.length; i++) if (src[i] === '\n') n++;
  return n;
}

/** Offsets of the start of the line containing `pos` and its end (before "\n"). */
export function lineBounds(src, pos) {
  const start = src.lastIndexOf('\n', pos - 1) + 1;
  let end = src.indexOf('\n', pos);
  if (end === -1) end = src.length;
  return { start, end };
}

/**
 * An edit: replace src[start, end) with `text`, then select [selStart, selEnd).
 * @typedef {{start:number, end:number, text:string, selStart:number, selEnd:number}} Edit
 */

/**
 * What typing `key` should do given the current selection, or null to let the
 * browser handle it. Wraps selections in pairs, auto-closes brackets and quotes,
 * and types "over" a closer that is already there.
 * @returns {Edit | null}
 */
export function autoCloseEdit(src, selStart, selEnd, key, lang = 'soql') {
  const isOpener = !!OPENERS[key];
  const isQuote = QUOTES.has(key) && !(lang === 'apex' && key === '"');
  const isCloser = !!CLOSERS[key];
  if (!isOpener && !isQuote && !isCloser) return null;
  const skip = scanSkippable(src, lang);

  if (selStart !== selEnd && (isOpener || isQuote)) {
    const close = isOpener ? OPENERS[key] : key;
    const inner = src.slice(selStart, selEnd);
    return {
      start: selStart,
      end: selEnd,
      text: key + inner + close,
      selStart: selStart + 1,
      selEnd: selEnd + 1,
    };
  }
  if (selStart !== selEnd) return null;

  const next = src[selStart];
  const prev = src[selStart - 1];

  // Type over an auto-inserted closer.
  if ((isCloser || isQuote) && next === key) {
    // A quote is typed over only when it closes the string the caret is in.
    const closesString =
      isQuote && skip.some(([s, e, k]) => k === 'string' && s < selStart && e === selStart + 1);
    if ((isCloser && !inRanges(skip, selStart)) || closesString) {
      return {
        start: selStart,
        end: selStart,
        text: '',
        selStart: selStart + 1,
        selEnd: selStart + 1,
      };
    }
  }
  if (isCloser) return null;

  // Inside a string or comment, type normally.
  if (caretInside(skip, src, selStart)) return null;
  // Don't pair a quote right after a word character (apostrophes, escapes).
  if (isQuote && prev && /[\w\\]/.test(prev)) return null;
  // Only pair when the next character is whitespace, a closer, or end of text.
  if (next && !/[\s)\]},;]/.test(next)) return null;

  const close = isOpener ? OPENERS[key] : key;
  return {
    start: selStart,
    end: selStart,
    text: key + close,
    selStart: selStart + 1,
    selEnd: selStart + 1,
  };
}

/** Backspace between an empty pair deletes both halves. */
export function backspacePairEdit(src, selStart, selEnd) {
  if (selStart !== selEnd || selStart === 0) return null;
  const prev = src[selStart - 1];
  const next = src[selStart];
  const pair = OPENERS[prev] || (QUOTES.has(prev) ? prev : null);
  if (pair && next === pair) {
    return {
      start: selStart - 1,
      end: selStart + 1,
      text: '',
      selStart: selStart - 1,
      selEnd: selStart - 1,
    };
  }
  return null;
}

/**
 * Enter: keep the current line's indentation; inside an empty bracket pair,
 * open an indented line and put the closer on its own line.
 * @returns {Edit}
 */
export function newlineEdit(src, selStart, selEnd, unit = '  ') {
  const { start } = lineBounds(src, selStart);
  const indent = /^[ \t]*/.exec(src.slice(start, selStart))[0];
  const prev = src[selStart - 1];
  const next = src[selEnd];
  if (OPENERS[prev]) {
    const inner = '\n' + indent + unit;
    if (next === OPENERS[prev]) {
      const text = inner + '\n' + indent;
      return {
        start: selStart,
        end: selEnd,
        text,
        selStart: selStart + inner.length,
        selEnd: selStart + inner.length,
      };
    }
    return {
      start: selStart,
      end: selEnd,
      text: inner,
      selStart: selStart + inner.length,
      selEnd: selStart + inner.length,
    };
  }
  const text = '\n' + indent;
  return {
    start: selStart,
    end: selEnd,
    text,
    selStart: selStart + text.length,
    selEnd: selStart + text.length,
  };
}

/**
 * Tab / Shift+Tab. With a caret and no Shift, inserts one indent unit. With a
 * multi-line selection (or Shift), indents or outdents every touched line.
 * @returns {Edit}
 */
export function indentEdit(src, selStart, selEnd, outdent, unit = '  ') {
  const multi = src.slice(selStart, selEnd).includes('\n');
  if (!outdent && !multi) {
    return {
      start: selStart,
      end: selEnd,
      text: unit,
      selStart: selStart + unit.length,
      selEnd: selStart + unit.length,
    };
  }
  const blockStart = lineBounds(src, selStart).start;
  // A selection ending at the very start of a line doesn't include that line.
  const effEnd = selEnd > selStart && src[selEnd - 1] === '\n' ? selEnd - 1 : selEnd;
  const blockEnd = lineBounds(src, effEnd).end;
  const lines = src.slice(blockStart, blockEnd).split('\n');
  let firstDelta = 0;
  let total = 0;
  const out = lines.map((line, i) => {
    let next;
    if (outdent) {
      const m = line.startsWith(unit) ? unit.length : /^[ \t]*/.exec(line)[0].length;
      const remove = Math.min(m, unit.length);
      next = line.slice(remove);
      if (i === 0) firstDelta = -remove;
      total -= remove;
    } else {
      next = line.length ? unit + line : line;
      const add = line.length ? unit.length : 0;
      if (i === 0) firstDelta = add;
      total += add;
    }
    return next;
  });
  const text = out.join('\n');
  return {
    start: blockStart,
    end: blockEnd,
    text,
    selStart: Math.max(blockStart, selStart + firstDelta),
    selEnd: Math.max(blockStart, selEnd + total),
  };
}

/**
 * Toggle a line-comment prefix on every line the selection touches. If every
 * non-blank line is already commented, strips the prefix; otherwise adds it at
 * the shallowest indentation.
 * @returns {Edit}
 */
export function toggleCommentEdit(src, selStart, selEnd, prefix = '//') {
  const blockStart = lineBounds(src, selStart).start;
  const effEnd = selEnd > selStart && src[selEnd - 1] === '\n' ? selEnd - 1 : selEnd;
  const blockEnd = lineBounds(src, effEnd).end;
  const lines = src.slice(blockStart, blockEnd).split('\n');
  const nonBlank = lines.filter(l => l.trim());
  const allCommented = nonBlank.length > 0 && nonBlank.every(l => l.trimStart().startsWith(prefix));
  const minIndent = Math.min(
    ...nonBlank.map(l => /^[ \t]*/.exec(l)[0].length),
    nonBlank.length ? Infinity : 0
  );
  let firstDelta = 0;
  let total = 0;
  const out = lines.map((line, i) => {
    if (!line.trim()) return line;
    let next;
    let delta;
    if (allCommented) {
      const at = line.indexOf(prefix);
      const len = prefix.length + (line[at + prefix.length] === ' ' ? 1 : 0);
      next = line.slice(0, at) + line.slice(at + len);
      delta = -len;
    } else {
      next = line.slice(0, minIndent) + prefix + ' ' + line.slice(minIndent);
      delta = prefix.length + 1;
    }
    if (i === 0) firstDelta = delta;
    total += delta;
    return next;
  });
  return {
    start: blockStart,
    end: blockEnd,
    text: out.join('\n'),
    selStart: Math.max(blockStart, selStart + firstDelta),
    selEnd: Math.max(blockStart, selEnd + total),
  };
}

/** Every case-insensitive occurrence of `query`, as [start, end) pairs (max 1000). */
export function findAll(src, query, { caseSensitive = false } = {}) {
  if (!query) return [];
  const hay = caseSensitive ? src : src.toLowerCase();
  const needle = caseSensitive ? query : query.toLowerCase();
  const out = [];
  let i = hay.indexOf(needle);
  while (i !== -1 && out.length < 1000) {
    out.push([i, i + needle.length]);
    i = hay.indexOf(needle, i + needle.length);
  }
  return out;
}

/**
 * Salesforce reports SOQL errors as "ERROR at Row:2:Column:15". Returns the
 * 1-based row and column, or null.
 */
export function parseErrorPosition(message) {
  const m = /ERROR at Row:\s*(\d+)\s*:\s*Column:\s*(\d+)/i.exec(String(message || ''));
  return m ? { row: Number(m[1]), column: Number(m[2]) } : null;
}

/** Character offset for a 1-based row/column inside `src`, clamped to the text. */
export function offsetAt(src, row, column) {
  let line = 1;
  let i = 0;
  while (line < row && i < src.length) {
    if (src[i] === '\n') line++;
    i++;
  }
  const { end } = lineBounds(src, i);
  return Math.min(i + Math.max(0, column - 1), end);
}

/** [start, end) of the word (identifier-ish token) at `pos`, at least 1 character. */
export function wordAt(src, pos) {
  let s = pos;
  let e = pos;
  while (s > 0 && /[\w.]/.test(src[s - 1])) s--;
  while (e < src.length && /[\w.]/.test(src[e])) e++;
  if (e === s) e = Math.min(src.length, s + 1);
  return [s, e];
}

/**
 * Replace comments with spaces (keeping newlines) so the text can be sent to
 * Salesforce, which doesn't accept comments, without shifting error positions.
 */
export function blankComments(src, lang = 'soql') {
  let out = '';
  let last = 0;
  for (const [s, e, kind] of scanSkippable(src, lang)) {
    if (kind !== 'comment') continue;
    out += src.slice(last, s) + src.slice(s, e).replace(/[^\n]/g, ' ');
    last = e;
  }
  return out + src.slice(last);
}

export const COMMENT_PREFIX = { soql: '--', apex: '//', json: null, text: null };
