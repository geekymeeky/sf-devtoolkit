// Empty panels teach: what this is for, one example, one primary action.
import React from 'react';
import { Icon } from './icons.jsx';

/**
 * @param {{icon?: string, title: string, children?: React.ReactNode, example?: string,
 *   action?: {label: string, onClick: () => void, disabled?: boolean},
 *   secondary?: {label: string, onClick: () => void}}} props
 */
export function EmptyState({ icon = 'info', title, children, example, action, secondary }) {
  return (
    <div className="empty-state-x" data-empty-state>
      <span className="es-icon">
        <Icon name={icon} size={22} />
      </span>
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {example && <code className="es-example">{example}</code>}
      {(action || secondary) && (
        <div className="es-actions">
          {action && (
            <button
              className="btn btn-primary btn-sm"
              onClick={action.onClick}
              disabled={action.disabled}
            >
              {action.label}
            </button>
          )}
          {secondary && (
            <button className="btn btn-ghost btn-sm" onClick={secondary.onClick}>
              {secondary.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
