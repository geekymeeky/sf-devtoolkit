import { describe, it, expect } from 'vitest';
import {
  scanSkippable,
  findMatchingBracket,
  autoCloseEdit,
  backspacePairEdit,
  newlineEdit,
  indentEdit,
  toggleCommentEdit,
  findAll,
  parseErrorPosition,
  offsetAt,
  wordAt,
  blankComments,
  lineOf,
} from '../src/app/editor/editorCore.js';
import { highlightSOQL, highlightApex, highlightJson, renderMarks } from '../src/app/editor/highlight.js';

const apply = (src, e) => src.slice(0, e.start) + e.text + src.slice(e.end);

describe('scanSkippable', () => {
  it('finds strings and comments', () => {
    const src = "SELECT Id -- note\nFROM A WHERE N = 'x(' /* ) */";
    const kinds = scanSkippable(src).map(([s, e, k]) => [src.slice(s, e), k]);
    expect(kinds).toEqual([
      ['-- note', 'comment'],
      ["'x('", 'string'],
      ['/* ) */', 'comment'],
    ]);
  });
  it('json has no comments', () => {
    expect(scanSkippable('{"a": "//x"}', 'json').map(r => r[2])).toEqual(['string', 'string']);
  });
});

describe('findMatchingBracket', () => {
  it('matches across nesting and ignores brackets in strings', () => {
    const src = "SELECT (SELECT Id FROM C WHERE N = ')') FROM A";
    const open = src.indexOf('(');
    expect(findMatchingBracket(src, open + 1)).toEqual({ open, close: src.lastIndexOf(')') });
    expect(findMatchingBracket(src, src.lastIndexOf(')') + 1)).toEqual({ open, close: src.lastIndexOf(')') });
  });
  it('reports an unmatched bracket', () => {
    expect(findMatchingBracket('foo(bar', 4)).toEqual({ open: 3, close: -1 });
  });
  it('returns null away from brackets', () => {
    expect(findMatchingBracket('abc', 1)).toBeNull();
  });
});

describe('auto-close', () => {
  it('pairs brackets and places the caret inside', () => {
    const e = autoCloseEdit('COUNT', 5, 5, '(');
    expect(apply('COUNT', e)).toBe('COUNT()');
    expect(e.selStart).toBe(6);
  });
  it('types over an existing closer', () => {
    const e = autoCloseEdit('COUNT()', 6, 6, ')');
    expect(e.text).toBe('');
    expect(e.selStart).toBe(7);
  });
  it('wraps a selection', () => {
    const e = autoCloseEdit('a = x', 4, 5, "'");
    expect(apply('a = x', e)).toBe("a = 'x'");
  });
  it("doesn't pair a quote after a word character", () => {
    expect(autoCloseEdit("don", 3, 3, "'")).toBeNull();
  });
  it('types over the closing quote of a string', () => {
    const src = "N = 'abc'";
    const e = autoCloseEdit(src, 8, 8, "'");
    expect(e.text).toBe('');
    expect(e.selStart).toBe(9);
  });
  it("doesn't pair inside a string", () => {
    expect(autoCloseEdit("N = 'ab", 7, 7, '(')).toBeNull();
  });
  it('backspace removes an empty pair', () => {
    const e = backspacePairEdit('f()', 2, 2);
    expect(apply('f()', e)).toBe('f');
  });
});

describe('newline and indent', () => {
  it('keeps indentation', () => {
    const src = '  WHERE A = 1';
    const e = newlineEdit(src, src.length, src.length);
    expect(e.text).toBe('\n  ');
  });
  it('opens an indented block between brackets', () => {
    const src = 'if (x) {}';
    const e = newlineEdit(src, 8, 8, '    ');
    expect(apply(src, e)).toBe('if (x) {\n    \n}');
    expect(e.selStart).toBe(13);
  });
  it('tab inserts a unit at the caret', () => {
    expect(indentEdit('ab', 1, 1, false).text).toBe('  ');
  });
  it('indents and outdents selected lines', () => {
    const src = 'a\nb\nc';
    const ind = indentEdit(src, 0, 3, false);
    expect(apply(src, ind)).toBe('  a\n  b\nc');
    const back = apply(src, ind);
    expect(apply(back, indentEdit(back, 0, back.indexOf('c'), true))).toBe('a\nb\nc');
  });
});

describe('toggle comment', () => {
  it('adds and removes -- for SOQL', () => {
    const src = 'SELECT Id\n  FROM Account';
    const on = apply(src, toggleCommentEdit(src, 0, src.length, '--'));
    expect(on).toBe('-- SELECT Id\n--   FROM Account');
    expect(apply(on, toggleCommentEdit(on, 0, on.length, '--'))).toBe(src);
  });
  it('comments at the shallowest indent', () => {
    const src = '    a();\n      b();';
    expect(apply(src, toggleCommentEdit(src, 0, src.length, '//'))).toBe('    // a();\n    //   b();');
  });
});

describe('find and errors', () => {
  it('finds all matches case-insensitively', () => {
    expect(findAll('Id, id, ID', 'id')).toEqual([
      [0, 2],
      [4, 6],
      [8, 10],
    ]);
  });
  it('parses Salesforce error positions', () => {
    expect(parseErrorPosition("ERROR at Row:2:Column:8\nNo such column 'Foo'")).toEqual({ row: 2, column: 8 });
    expect(parseErrorPosition('MALFORMED_QUERY')).toBeNull();
  });
  it('maps row/column to an offset and word', () => {
    const src = 'SELECT Id\nFROM Acount';
    const off = offsetAt(src, 2, 6);
    expect(src.slice(...wordAt(src, off))).toBe('Acount');
    expect(lineOf(src, off)).toBe(1);
  });
  it('blanks comments without shifting positions', () => {
    const src = "SELECT Id -- x\nFROM A WHERE N = '--'";
    const out = blankComments(src);
    expect(out.length).toBe(src.length);
    expect(out).toContain("'--'");
    expect(out).not.toContain('-- x');
  });
});

describe('highlighting', () => {
  it('colors SOQL keywords, strings and comments', () => {
    const html = highlightSOQL("SELECT Id FROM A WHERE N = 'from' -- c");
    expect(html).toContain('<span class="tok-kw">SELECT</span>');
    expect(html).toContain(`<span class="tok-str">'from'</span>`);
    expect(html).toContain('<span class="tok-comment">-- c</span>');
  });
  it('escapes HTML', () => {
    expect(highlightApex('a < b')).toContain('&lt;');
    expect(highlightJson('{"a": 1}')).toContain('tok-key');
  });
  it('renders marks per line with the current line flagged', () => {
    const html = renderMarks('ab\ncd', [{ start: 3, end: 4, cls: 'm' }], 1);
    expect(html).toBe('<div class="ce-line">ab</div><div class="ce-line cur"><span class="m">c</span>d</div>');
  });
  it('keeps empty lines visible', () => {
    expect(renderMarks('a\n', [])).toContain('&#8203;');
  });
});
