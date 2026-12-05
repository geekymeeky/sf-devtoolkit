// Values for :bind variables in the current statement. Remembered per tab.
import React from 'react';

export function BindBar({ names, values, onChange }) {
  if (!names.length) return null;
  return (
    <div className="bind-bar" role="group" aria-label="Bind variables">
      <span
        className="bind-bar-label"
        title="Numbers, dates and date literals are sent as-is; other values are quoted. For IN :list, separate values with commas."
      >
        Binds
      </span>
      {names.map(n => (
        <label key={n} className="bind-field">
          <span className="mono">:{n}</span>
          <input
            type="text"
            value={values[n] ?? ''}
            placeholder="value"
            aria-label={`Value for :${n}`}
            data-bind={n}
            onChange={e => onChange({ ...values, [n]: e.target.value })}
          />
        </label>
      ))}
    </div>
  );
}
