// One-click starter queries for an empty editor, chosen by work style (Settings → Sidebar
// and shortcuts) when one is set.
import React, { useEffect, useState } from 'react';
import * as storage from '../../../lib/storage.js';
import { PRESETS } from '../../../lib/navPins.js';

const COMMON = [
  ['Account', 'SELECT Id, Name, Type, Industry FROM Account LIMIT 20'],
  [
    'Opportunity',
    'SELECT Id, Name, StageName, Amount, CloseDate FROM Opportunity ORDER BY Amount DESC LIMIT 20',
  ],
  ['Contact', 'SELECT Id, Name, Email, Phone FROM Contact LIMIT 20'],
  ['Active Users', 'SELECT Id, Username, Email, IsActive FROM User WHERE IsActive = true'],
];

export const STARTERS = {
  default: COMMON,
  developer: [
    [
      'Failed async jobs',
      "SELECT Id, ApexClass.Name, JobType, Status, ExtendedStatus, CreatedDate FROM AsyncApexJob WHERE Status = 'Failed' ORDER BY CreatedDate DESC LIMIT 20",
    ],
    [
      'Scheduled jobs',
      'SELECT Id, CronJobDetail.Name, State, NextFireTime, PreviousFireTime FROM CronTrigger ORDER BY NextFireTime LIMIT 20',
    ],
    COMMON[0],
    COMMON[3],
  ],
  admin: [
    [
      'Users by profile',
      'SELECT Id, Name, Username, Profile.Name, LastLoginDate FROM User WHERE IsActive = true ORDER BY Profile.Name LIMIT 50',
    ],
    [
      'Permission set assignments',
      'SELECT Assignee.Name, PermissionSet.Label, PermissionSetGroup.MasterLabel FROM PermissionSetAssignment WHERE PermissionSet.IsOwnedByProfile = false ORDER BY Assignee.Name LIMIT 50',
    ],
    [
      'Recently changed accounts',
      'SELECT Id, Name, LastModifiedBy.Name, LastModifiedDate FROM Account ORDER BY LastModifiedDate DESC LIMIT 20',
    ],
    COMMON[1],
  ],
};

export function QuickStarters({ onPick }) {
  const [persona, setPersona] = useState('default');
  useEffect(() => {
    storage.getSettings().then(s => {
      const key = PRESETS[s.persona]?.starters;
      setPersona(STARTERS[key] ? key : 'default');
    });
  }, []);
  return (
    <div className="quick-starters">
      <span className="quick-starters-label">Quick Starters:</span>
      {STARTERS[persona].map(([label, soql]) => (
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
