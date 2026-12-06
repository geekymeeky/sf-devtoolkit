// SOQL editor: the shared lightweight CodeArea in SOQL mode.
import React from 'react';
import { CodeArea } from '../../editor/CodeArea.jsx';

export { getCaretCoords } from '../../editor/dom.js';
export { highlightSOQL } from '../../editor/highlight.js';

const PLACEHOLDER = 'Type a SOQL query, or pick an example below';

export function CustomSoqlEditor({
  value,
  onChange,
  onKeyDown,
  onClick,
  onKeyUp,
  textareaRef,
  errorRange,
}) {
  return (
    <CodeArea
      lang="soql"
      className="ce-soql"
      ariaLabel="SOQL editor"
      value={value}
      onChange={onChange}
      onKeyDown={onKeyDown}
      onClick={onClick}
      onKeyUp={onKeyUp}
      textareaRef={textareaRef}
      errorRange={errorRange}
      placeholder={PLACEHOLDER}
    />
  );
}
