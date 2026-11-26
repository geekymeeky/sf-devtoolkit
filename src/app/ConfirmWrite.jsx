// src/app/ConfirmWrite.jsx
// Guard for anything that changes data in a production org: the user types the org's
// name to confirm. Sandboxes skip it (unless a caller forces it), so day-to-day work
// in dev orgs stays fast.
import React, { useEffect, useRef, useState } from 'react';
import { Icon, EnvBadge } from './icons.jsx';
import { useFocusTrap } from './Dialog.jsx';

export function needsTypedConfirm(org, always) {
  return !!org && (org.env === 'production' || always);
}

export function ConfirmWriteModal({ request, onResolve }) {
  const { org, title, summary, detail, actionLabel = 'Confirm' } = request;
  const [typed, setTyped] = useState('');
  const inputRef = useRef(null);
  const expected = (org?.label || 'production').trim();
  const isProd = org?.env === 'production';
  const matches = !isProd || typed.trim().toLowerCase() === expected.toLowerCase();

  const cardRef = useRef(null);
  useFocusTrap(cardRef, { onEscape: () => onResolve(false), initialFocus: inputRef });
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  return (
    <div
      className="modal-backdrop"
      onMouseDown={e => {
        if (e.target === e.currentTarget) onResolve(false);
      }}
    >
      <div
        ref={cardRef}
        className={`modal-card confirm-write ${isProd ? 'is-prod' : ''}`}
        aria-modal="true"
        role="alertdialog"
        aria-labelledby="confirm-write-title"
        style={{ width: 480 }}
      >
        <h2 id="confirm-write-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Icon name="shield" /> {title}
        </h2>
        <div className="confirm-write-org">
          {org && <EnvBadge env={org.env} />}
          <span>{org?.label}</span>
          <span style={{ color: 'var(--text-faint)' }}>{org?.instanceUrl}</span>
        </div>
        {summary && <p className="confirm-write-summary">{summary}</p>}
        {detail && <pre className="confirm-write-detail mono">{detail}</pre>}
        <form
          onSubmit={e => {
            e.preventDefault();
            if (matches) onResolve(true);
          }}
        >
          {isProd && (
            <label className="confirm-write-label">
              <span>
                This is a <strong>production</strong> org. Type <code>{expected}</code> to continue.
              </span>
              <input
                ref={inputRef}
                value={typed}
                onChange={e => setTyped(e.target.value)}
                autoComplete="off"
                spellCheck="false"
                aria-label={`Type ${expected} to confirm`}
              />
            </label>
          )}
          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={() => onResolve(false)}>
              Cancel
            </button>
            <button
              type="submit"
              className={`btn ${isProd ? 'btn-danger-solid' : 'btn-primary'}`}
              disabled={!matches}
              ref={isProd ? undefined : inputRef}
            >
              {actionLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
