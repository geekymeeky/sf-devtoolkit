// SOQL editor: the shared lightweight CodeArea in SOQL mode.
import React from 'react';
import { CodeArea } from '../../editor/CodeArea.jsx';

export { getCaretCoords } from '../../editor/dom.js';
export { highlightSOQL } from '../../editor/highlight.js';

const PLACEHOLDER = (
  <>
    Type your SOQL query here...
    {'\n\n'}
    <span style={{ fontSize: '11.5px', fontStyle: 'italic' }}>
      e.g. SELECT Id, Name FROM Account ORDER BY CreatedDate DESC LIMIT 50
    </span>
  </>
);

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
