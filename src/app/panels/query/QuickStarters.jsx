// One-click starter queries for an empty editor.
import React from 'react';

const STARTERS = [
  ['Account', 'SELECT Id, Name, Type, Industry FROM Account LIMIT 20'],
  [
    'Opportunity',
    'SELECT Id, Name, StageName, Amount, CloseDate FROM Opportunity ORDER BY Amount DESC LIMIT 20',
  ],
  ['Contact', 'SELECT Id, Name, Email, Phone FROM Contact LIMIT 20'],
  ['Active Users', 'SELECT Id, Username, Email, IsActive FROM User WHERE IsActive = true'],
];

export function QuickStarters({ onPick }) {
  return (
    <div className="quick-starters">
      <span className="quick-starters-label">Quick Starters:</span>
      {STARTERS.map(([label, soql]) => (
        <button
          key={label}
          className="pill"
          style={{ cursor: 'pointer' }}
          onClick={() => onPick(soql)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
