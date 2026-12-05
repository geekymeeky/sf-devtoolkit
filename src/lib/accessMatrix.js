// @ts-check
// User × permission access matrix: which active users hold which system permissions, and
// through which profile or permission set. Exported as CSV or XLSX.

/** System permissions worth auditing (PermissionSet field names without the prefix). */
export const MATRIX_PERMISSIONS = [
  'ModifyAllData',
  'ViewAllData',
  'ManageUsers',
  'AuthorApex',
  'CustomizeApplication',
  'ViewSetup',
  'ApiEnabled',
  'ManageProfilesPermissionsets',
  'AssignPermissionSets',
  'ManageSharing',
  'ExportReport',
  'ManageDataIntegrations',
  'ViewAllUsers',
  'ResetPasswords',
  'ManageInternalUsers',
  'BulkApiHardDelete',
  'ModifyMetadata',
  'ViewEncryptedData',
];

/** SOQL for every assignment of an active user, with the permission flags. */
export function matrixSoql(perms = MATRIX_PERMISSIONS) {
  const flags = perms.map(p => `PermissionSet.Permissions${p}`).join(', ');
  return `SELECT AssigneeId, Assignee.Name, Assignee.Username, Assignee.Profile.Name, PermissionSet.Name, PermissionSet.Label, PermissionSet.IsOwnedByProfile, ${flags} FROM PermissionSetAssignment WHERE Assignee.IsActive = true`;
}

/** The permission named in a "No such column 'PermissionsX'" error, if it's one of ours. */
export function missingPermission(message, perms = MATRIX_PERMISSIONS) {
  const m = /No such column '(?:PermissionSet\.)?Permissions(\w+)'/i.exec(String(message || ''));
  return m && perms.includes(m[1]) ? m[1] : null;
}

/**
 * @param {object[]} assignments  PermissionSetAssignment records from matrixSoql
 * @returns {{users: {id, name, username, profile, permissionSets: string[], perms: Record<string, string[]>}[], perms: string[]}}
 *   `perms[p]` lists where the user gets p from ("Profile: X" or the permission set label)
 */
export function buildAccessMatrix(assignments, perms = MATRIX_PERMISSIONS) {
  const users = new Map();
  for (const a of assignments || []) {
    const id = a.AssigneeId;
    if (!users.has(id)) {
      users.set(id, {
        id,
        name: a.Assignee?.Name || '',
        username: a.Assignee?.Username || '',
        profile: a.Assignee?.Profile?.Name || '',
        permissionSets: [],
        perms: {},
      });
    }
    const u = users.get(id);
    const ps = a.PermissionSet || {};
    const source = ps.IsOwnedByProfile
      ? `Profile: ${u.profile || ps.Label || ps.Name}`
      : ps.Label || ps.Name;
    if (!ps.IsOwnedByProfile) u.permissionSets.push(ps.Label || ps.Name);
    for (const p of perms) {
      if (ps[`Permissions${p}`]) (u.perms[p] ||= []).push(source);
    }
  }
  return {
    users: [...users.values()].sort((a, b) => a.name.localeCompare(b.name)),
    perms,
  };
}

/** Flat rows for export: one per user, a column per permission ("" or the sources). */
export function matrixRows(matrix, { withSources = true } = {}) {
  return matrix.users.map(u => {
    const row = {
      Name: u.name,
      Username: u.username,
      Profile: u.profile,
      'Permission sets': u.permissionSets.sort().join('; '),
    };
    for (const p of matrix.perms) {
      const src = u.perms[p];
      row[p] = src ? (withSources ? src.join('; ') : 'Yes') : '';
    }
    return row;
  });
}

/** How many users hold each permission, for the on-screen summary. */
export function permissionCounts(matrix) {
  return matrix.perms
    .map(p => ({ perm: p, users: matrix.users.filter(u => u.perms[p]).length }))
    .sort((a, b) => b.users - a.users);
}
