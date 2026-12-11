// "⋯" on an org card: the less frequent and destructive actions, away from Query and
// Launch. Remove still asks first.
import React, { useEffect, useRef, useState } from 'react';
import { Icon } from '../icons.jsx';

export function OrgCardMenu({ org, onIncognito, onEdit, onRemove }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = e => !ref.current?.contains(e.target) && setOpen(false);
    const esc = e => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  return (
    <div className="org-more" ref={ref}>
      <button
        className="btn btn-sm btn-ghost"
        aria-label={`More actions for ${org.label}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(o => !o)}
      >
        <Icon name="more" size={14} />
      </button>
      {open && (
        <div className="dropdown-menu" role="menu">
          {onIncognito && (
            <button
              className="dropdown-item"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onIncognito();
              }}
            >
              <Icon name="eyeOff" size={13} /> Launch in incognito
            </button>
          )}
          <button
            className="dropdown-item"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onEdit();
            }}
          >
            <Icon name="settings" size={13} /> Edit…
          </button>
          <div className="dropdown-divider" />
          <button
            className="dropdown-item"
            role="menuitem"
            style={{ color: 'var(--danger)' }}
            onClick={() => {
              setOpen(false);
              onRemove();
            }}
          >
            <Icon name="trash" size={13} /> Remove…
          </button>
        </div>
      )}
    </div>
  );
}
