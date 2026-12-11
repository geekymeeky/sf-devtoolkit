// One-click starter queries for an empty editor: one list, the same for everyone.
import React from 'react';

export const STARTERS = [
  ['Account', 'SELECT Id, Name, Type, Industry FROM Account LIMIT 20'],
  ['Contact', 'SELECT Id, Name, Email, Phone FROM Contact LIMIT 20'],
  [
    'Opportunity',
    'SELECT Id, Name, StageName, Amount, CloseDate FROM Opportunity ORDER BY Amount DESC LIMIT 20',
  ],
  [
    'Active Users',
    'SELECT Id, Username, Email, Profile.Name, LastLoginDate FROM User WHERE IsActive = true LIMIT 50',
  ],
  [
    'Failed async jobs',
    "SELECT Id, ApexClass.Name, JobType, Status, ExtendedStatus, CreatedDate FROM AsyncApexJob WHERE Status = 'Failed' ORDER BY CreatedDate DESC LIMIT 20",
  ],
  [
    'Permission set assignments',
    'SELECT Assignee.Name, PermissionSet.Label, PermissionSetGroup.MasterLabel FROM PermissionSetAssignment WHERE PermissionSet.IsOwnedByProfile = false ORDER BY Assignee.Name LIMIT 50',
  ],
];

export function QuickStarters({ onPick }) {
  return (
    <div className="quick-starters">
      <span className="quick-starters-label">Try</span>
      {STARTERS.map(([label, soql]) => (
        <button
          key={label}
          className="pill"
          style={{ cursor: 'pointer' }}
          onClick={() => onPick(soql)}
          title={soql}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
