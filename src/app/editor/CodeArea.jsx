// Lightweight code editor: a <textarea> with two overlays behind it.
//   marks layer  - line numbers, current line, bracket pair, find matches, error marker
//   highlight    - syntax colors
// No editor framework; every edit goes through the browser's own undo stack.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  autoCloseEdit,
  backspacePairEdit,
  findAll,
  findMatchingBracket,
  indentEdit,
  lineOf,
  newlineEdit,
  toggleCommentEdit,
  COMMENT_PREFIX,
} from './editorCore.js';
import { HIGHLIGHTERS, renderMarks } from './highlight.js';
import { replaceText } from './dom.js';
import { Icon } from '../icons.jsx';

const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform || '');

/**
 * @param {object} props
 * @param {string} props.value
 * @param {(e: React.ChangeEvent<HTMLTextAreaElement>) => void} props.onChange
 * @param {'soql'|'apex'|'json'|'text'} [props.lang]
 * @param {React.RefObject<HTMLTextAreaElement>} [props.textareaRef]
 * @param {{start:number, end:number, message?:string} | null} [props.errorRange]
 * @param {React.ReactNode} [props.placeholder]
 * @param {string} [props.ariaLabel]
 * @param {string} [props.indentUnit]
 * @param {boolean} [props.lineNumbers]
 */
export function CodeArea({
  value,
  onChange,
  onKeyDown,
  onClick,
  onKeyUp,
  textareaRef,
  lang = 'soql',
  errorRange = null,
  placeholder,
  ariaLabel = 'Code editor',
  indentUnit,
  lineNumbers = true,
  className = '',
  style,
}) {
  const ownRef = useRef(null);
  const taRef = textareaRef || ownRef;
  const marksRef = useRef(null);
  const hlRef = useRef(null);
  const findInputRef = useRef(null);
  const tabEscapes = useRef(false);
  const [sel, setSel] = useState({ start: 0, end: 0, focused: false });
  const [find, setFind] = useState({ open: false, query: '', index: 0 });
  const unit = indentUnit || (lang === 'apex' ? '    ' : '  ');
  const text = value || '';

  // ---------- derived marks ----------
  const matches = useMemo(
    () => (find.open && find.query ? findAll(text, find.query) : []),
    [text, find.open, find.query]
  );
  const curMatch = matches.length ? Math.min(find.index, matches.length - 1) : -1;

  const bracket = useMemo(
    () =>
      sel.focused && sel.start === sel.end ? findMatchingBracket(text, sel.start, lang) : null,
    [text, sel.start, sel.end, sel.focused, lang]
  );

  const currentLine = sel.focused ? lineOf(text, sel.start) : -1;

  const marksHtml = useMemo(() => {
    const marks = [];
    matches.forEach(([s, e], i) =>
      marks.push({ start: s, end: e, cls: i === curMatch ? 'ce-m-find cur' : 'ce-m-find' })
    );
    if (bracket) {
      const bad = bracket.open < 0 || bracket.close < 0;
      for (const p of [bracket.open, bracket.close]) {
        if (p >= 0)
          marks.push({ start: p, end: p + 1, cls: bad ? 'ce-m-bracket bad' : 'ce-m-bracket' });
      }
    }
    if (errorRange && errorRange.end <= text.length) {
      marks.push({
        start: errorRange.start,
        end: Math.max(errorRange.end, errorRange.start + 1),
        cls: 'ce-m-error',
      });
    }
    return renderMarks(text, marks, currentLine);
  }, [text, matches, curMatch, bracket, errorRange, currentLine]);

  const hlHtml = useMemo(() => (HIGHLIGHTERS[lang] || HIGHLIGHTERS.text)(text), [text, lang]);

  // ---------- scrolling ----------
  const syncScroll = () => {
    const ta = taRef.current;
    if (!ta) return;
    for (const layer of [marksRef.current, hlRef.current]) {
      if (!layer) continue;
      layer.scrollTop = ta.scrollTop;
      layer.scrollLeft = ta.scrollLeft;
    }
  };
  // Overlays follow the textarea after every render (cheap: two property writes).
  useLayoutEffect(() => syncScroll());

  /** Scroll the textarea so the line containing `pos` is in view. */
  const revealOffset = pos => {
    const ta = taRef.current;
    const line = marksRef.current?.children[lineOf(text, pos)];
    if (!ta || !line) return;
    const top = line.offsetTop;
    if (top < ta.scrollTop + 8 || top + line.offsetHeight > ta.scrollTop + ta.clientHeight - 8) {
      ta.scrollTop = Math.max(0, top - ta.clientHeight / 3);
      syncScroll();
    }
  };

  // New error from the server: bring it into view.
  useEffect(() => {
    if (errorRange) requestAnimationFrame(() => revealOffset(errorRange.start));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [errorRange?.start, errorRange?.end, errorRange?.message]);

  useEffect(() => {
    if (curMatch >= 0) revealOffset(matches[curMatch][0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [curMatch, matches]);

  // ---------- selection tracking ----------
  const readSel = () => {
    const ta = taRef.current;
    if (!ta) return;
    const focused = document.activeElement === ta;
    setSel(prev =>
      prev.start === ta.selectionStart && prev.end === ta.selectionEnd && prev.focused === focused
        ? prev
        : { start: ta.selectionStart, end: ta.selectionEnd, focused }
    );
  };

  // ---------- editing ----------
  const apply = edit => {
    if (!edit) return false;
    const ta = taRef.current;
    if (edit.text === '' && edit.start === edit.end) {
      ta.setSelectionRange(edit.selStart, edit.selEnd);
    } else {
      replaceText(ta, edit.start, edit.end, edit.text, edit.selStart, edit.selEnd);
    }
    readSel();
    return true;
  };

  const openFind = () => {
    const ta = taRef.current;
    const selected =
      ta && ta.selectionStart !== ta.selectionEnd
        ? ta.value.slice(ta.selectionStart, ta.selectionEnd)
        : '';
    setFind(f => ({
      open: true,
      query: selected && !selected.includes('\n') ? selected : f.query,
      index: 0,
      focusTick: (f.focusTick || 0) + 1,
    }));
  };

  // Focus the find box whenever it is opened (or Cmd/Ctrl+F is pressed again).
  useEffect(() => {
    if (!find.open) return;
    findInputRef.current?.focus();
    findInputRef.current?.select();
  }, [find.open, find.focusTick]);

  const closeFind = () => {
    setFind(f => ({ ...f, open: false }));
    taRef.current?.focus();
  };

  const step = dir => {
    if (!matches.length) return;
    setFind(f => ({ ...f, index: (curMatch + dir + matches.length) % matches.length }));
  };

  const handleKeyDown = e => {
    onKeyDown?.(e);
    if (e.defaultPrevented || e.nativeEvent?.isComposing) return;
    const ta = taRef.current;
    const mod = isMac ? e.metaKey : e.ctrlKey;
    const { selectionStart: s, selectionEnd: en } = ta;

    if (mod && !e.altKey && e.key.toLowerCase() === 'f' && !e.shiftKey) {
      e.preventDefault();
      openFind();
      return;
    }
    if (mod && e.key === '/' && COMMENT_PREFIX[lang]) {
      e.preventDefault();
      apply(toggleCommentEdit(ta.value, s, en, COMMENT_PREFIX[lang]));
      return;
    }
    if (e.key === 'Escape') {
      if (find.open) {
        e.preventDefault();
        closeFind();
        return;
      }
      // Escape then Tab moves focus out of the editor (keyboard users aren't trapped).
      tabEscapes.current = true;
      return;
    }
    if (e.key === 'Tab' && !mod && !e.altKey) {
      if (tabEscapes.current) {
        tabEscapes.current = false;
        return;
      }
      e.preventDefault();
      apply(indentEdit(ta.value, s, en, e.shiftKey, unit));
      return;
    }
    tabEscapes.current = false;
    if (e.key === 'Enter' && !mod && !e.altKey && !e.shiftKey) {
      e.preventDefault();
      apply(newlineEdit(ta.value, s, en, unit));
      return;
    }
    if (e.key === 'Backspace' && !mod && !e.altKey) {
      if (apply(backspacePairEdit(ta.value, s, en))) e.preventDefault();
      return;
    }
    if (e.key.length === 1 && !mod && !e.altKey && !e.ctrlKey && !e.metaKey) {
      if (apply(autoCloseEdit(ta.value, s, en, e.key, lang))) e.preventDefault();
    }
  };

  const pad = 12;
  const gutter = lineNumbers ? Math.max(2, String(text.split('\n').length).length) * 8 + 18 : 0;
  const cssVars = { '--ce-gutter': `${gutter}px`, '--ce-pad': `${pad}px`, ...style };

  return (
    <div className={`ce ${lineNumbers ? 'ce-numbered' : ''} ${className}`} style={cssVars}>
      {lineNumbers && <div className="ce-gutter-bg" aria-hidden="true" />}
      <div
        ref={marksRef}
        className="ce-layer ce-marks"
        aria-hidden="true"
        dangerouslySetInnerHTML={{ __html: marksHtml }}
      />
      {text ? (
        <pre
          ref={hlRef}
          className="ce-layer ce-hl"
          aria-hidden="true"
          dangerouslySetInnerHTML={{ __html: hlHtml }}
        />
      ) : (
        <pre ref={hlRef} className="ce-layer ce-hl ce-placeholder" aria-hidden="true">
          {placeholder}
        </pre>
      )}
      <textarea
        ref={taRef}
        className="ce-layer ce-input"
        spellCheck="false"
        autoCapitalize="off"
        autoComplete="off"
        aria-label={ariaLabel}
        aria-multiline="true"
        value={text}
        onChange={onChange}
        onKeyDown={handleKeyDown}
        onKeyUp={e => {
          readSel();
          onKeyUp?.(e);
        }}
        onClick={e => {
          readSel();
          onClick?.(e);
        }}
        onSelect={readSel}
        onFocus={readSel}
        onBlur={() => setSel(p => ({ ...p, focused: false }))}
        onScroll={syncScroll}
      />
      {find.open && (
        <div className="ce-find" role="search">
          <input
            ref={findInputRef}
            value={find.query}
            placeholder="Find"
            aria-label="Find in editor"
            onChange={e => setFind(f => ({ ...f, query: e.target.value, index: 0 }))}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault();
                step(e.shiftKey ? -1 : 1);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                closeFind();
              }
            }}
          />
          <span className="ce-find-count" aria-live="polite">
            {find.query
              ? matches.length
                ? `${curMatch + 1}/${matches.length}`
                : 'No results'
              : ''}
          </span>
          <button
            type="button"
            className="ce-find-btn"
            aria-label="Previous match"
            onClick={() => step(-1)}
          >
            <Icon name="chevronUp" size={13} />
          </button>
          <button
            type="button"
            className="ce-find-btn"
            aria-label="Next match"
            onClick={() => step(1)}
          >
            <Icon name="chevronDown" size={13} />
          </button>
          <button type="button" className="ce-find-btn" aria-label="Close find" onClick={closeFind}>
            <Icon name="x" size={13} />
          </button>
        </div>
      )}
    </div>
  );
}
