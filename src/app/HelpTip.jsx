// A small ⓘ with one plain sentence, for terms admins may not know (Tooling API, Bulk…).
// Shown on hover and on keyboard focus; the text is also the button's accessible description.
import React, { useId } from 'react';
import { Icon } from './icons.jsx';

export function HelpTip({ label, children }) {
  const id = useId();
  return (
    <button
      type="button"
      className="help-tip"
      aria-label={`About ${label}`}
      aria-describedby={id}
      onClick={e => e.preventDefault()}
    >
      <Icon name="info" size={13} />
      <span className="help-bubble" role="tooltip" id={id}>
        {children}
      </span>
    </button>
  );
}
