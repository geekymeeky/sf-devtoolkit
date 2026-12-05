// Top-bar org switcher: grouped, favorites first, then most recently used.
import React from 'react';
import { Icon, EnvBadge } from './icons.jsx';
import { sortOrgs } from '../lib/orgSort.js';

/** Orgs by group name, each group sorted; "Ungrouped" last. */
export function groupOrgs(orgs) {
  const groups = {};
  for (const org of Object.values(orgs || {})) {
    const g = org.group || 'Ungrouped';
    (groups[g] ||= []).push(org);
  }
  for (const g of Object.keys(groups)) groups[g] = sortOrgs(groups[g]);
  const sortedGroups = Object.keys(groups).sort((a, b) => {
    if (a === 'Ungrouped') return 1;
    if (b === 'Ungrouped') return -1;
    return a.localeCompare(b);
  });
  return { groups, sortedGroups };
}

export function OrgSwitcher({ orgs, activeOrg, activeOrgId, open, setOpen, onSelect, onManage }) {
  const ids = Object.keys(orgs || {});
  const { groups, sortedGroups } = groupOrgs(orgs);
  return (
    <div className="org-switcher" id="orgSwitcher">
      <button
        className="org-switcher-btn"
        onClick={() => setOpen(prev => !prev)}
        title={activeOrg ? `${activeOrg.username || ''} · ${activeOrg.instanceUrl || ''}` : ''}
      >
        {activeOrg && <EnvBadge env={activeOrg.env} compact />}
        {activeOrg?.readOnly && (
          <span className="readonly-badge" title="Changes to data are blocked">
            <Icon name="lock" size={10} /> Read-only
          </span>
        )}
        <span className="org-switcher-label">
          {activeOrg ? activeOrg.label : ids.length ? 'Select an org' : 'No org connected'}
        </span>
        <Icon name="chevronDown" size={14} />
      </button>

      {open && (
        <div className="org-switcher-menu" role="menu">
          {ids.length === 0 ? (
            <div className="org-row" style={{ color: 'var(--text-dim)' }}>
              No orgs yet.
            </div>
          ) : (
            sortedGroups.map(g => (
              <React.Fragment key={g}>
                {(g !== 'Ungrouped' || sortedGroups.length > 1) && (
                  <div className="command-palette-group">{g}</div>
                )}
                {groups[g].map(org => (
                  <button
                    key={org.id}
                    role="menuitem"
                    className={`org-row ${org.id === activeOrgId ? 'active' : ''}`}
                    onClick={() => onSelect(org.id)}
                  >
                    <EnvBadge env={org.env} compact />
                    <span
                      style={{
                        flex: 1,
                        minWidth: 0,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      <div style={{ fontWeight: 500 }}>{org.label}</div>
                      <div style={{ fontSize: '11px', color: 'var(--text-faint)' }}>
                        {org.username || org.instanceUrl}
                      </div>
                    </span>
                    {org.id === activeOrgId && <Icon name="check" size={14} />}
                  </button>
                ))}
              </React.Fragment>
            ))
          )}
          <hr />
          <button className="org-row" onClick={onManage}>
            <Icon name="plus" size={14} /> Add or manage orgs
          </button>
        </div>
      )}
    </div>
  );
}
