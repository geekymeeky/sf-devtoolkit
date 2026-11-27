// DOM helpers for the textarea editor: caret coordinates and undoable edits.

const MIRROR_PROPS = [
  'boxSizing',
  'width',
  'height',
  'overflowX',
  'overflowY',
  'borderTopWidth',
  'borderRightWidth',
  'borderBottomWidth',
  'borderLeftWidth',
  'borderStyle',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'fontStyle',
  'fontVariant',
  'fontWeight',
  'fontSize',
  'lineHeight',
  'fontFamily',
  'textAlign',
  'textTransform',
  'textIndent',
  'letterSpacing',
  'wordSpacing',
  'tabSize',
  'whiteSpace',
  'wordWrap',
  'scrollbarGutter',
];

/** Pixel position of a character offset inside a textarea, relative to its box. */
export function getCaretCoords(textarea, position) {
  const div = document.createElement('div');
  const computed = getComputedStyle(textarea);
  MIRROR_PROPS.forEach(p => (div.style[p] = computed[p]));
  div.style.position = 'absolute';
  div.style.visibility = 'hidden';
  div.style.whiteSpace = 'pre-wrap';
  div.style.wordWrap = 'break-word';
  div.style.left = '-9999px';
  div.style.top = '0';
  document.body.appendChild(div);
  div.textContent = textarea.value.substring(0, position);
  const span = document.createElement('span');
  span.textContent = textarea.value.substring(position) || '.';
  div.appendChild(span);
  const coords = {
    top: span.offsetTop - textarea.scrollTop,
    left: span.offsetLeft - textarea.scrollLeft,
  };
  document.body.removeChild(div);
  return coords;
}

/**
 * Replace textarea.value[start, end) with `text` so the browser's undo stack keeps
 * it (Cmd/Ctrl+Z works after Format, autocomplete and auto-close). Falls back to
 * setting the value and firing an input event where execCommand isn't available.
 */
export function replaceText(textarea, start, end, text, selStart, selEnd) {
  if (!textarea) return;
  textarea.focus();
  textarea.setSelectionRange(start, end);
  let ok = false;
  try {
    ok =
      typeof document.execCommand === 'function' &&
      (text
        ? document.execCommand('insertText', false, text)
        : start === end || document.execCommand('delete'));
  } catch {
    ok = false;
  }
  if (!ok) {
    const value = textarea.value.slice(0, start) + text + textarea.value.slice(end);
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(textarea), 'value')?.set;
    if (setter) setter.call(textarea, value);
    else textarea.value = value;
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
  }
  const s = selStart ?? start + text.length;
  textarea.setSelectionRange(s, selEnd ?? s);
}

/** Replace the whole value (e.g. Format), keeping undo. */
export function replaceAll(textarea, text) {
  if (!textarea || textarea.value === text) return;
  const caret = Math.min(textarea.selectionStart, text.length);
  replaceText(textarea, 0, textarea.value.length, text, caret, caret);
}
