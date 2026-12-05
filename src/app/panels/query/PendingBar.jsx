// Unsaved grid edits: count, review, commit and discard.
import React from 'react';

export function PendingBar({ count, running, cmdKey, onInspect, onCommit, onDiscard }) {
  if (!count) return null;
  return (
    <div className="pending-bar">
      <span className="pending-bar-count">Pending Edits: {count}</span>
      <button className="btn btn-ghost btn-sm pending-bar-inspect" onClick={onInspect}>
        Inspect Diff
      </button>
      <button
        className="btn btn-primary btn-sm pending-bar-commit"
        disabled={running}
        onClick={onCommit}
      >
        {running ? (
          'Saving...'
        ) : (
          <>
            Commit Changes <span className="pending-bar-kbd">({cmdKey}+S)</span>
          </>
        )}
      </button>
      <button className="btn btn-ghost btn-sm" disabled={running} onClick={onDiscard}>
        Discard
      </button>
    </div>
  );
}
