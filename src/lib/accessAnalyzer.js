// "Why can this user see, edit or delete this field / record?"
// Reads permission set assignments, object and field permissions, UserRecordAccess and
// sharing data, and explains the result. Everything here only reads.
import { authedFetch, dataPath, query } from './sfClient.js';

const esc = v =>
  String(v ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'");
const ids = list => list.map(id => `'${String(id).replace(/[^a-zA-Z0-9]/g, '')}'`).join(',');
const records = async (org, soql) => (await query(org, soql)).records || [];

// ---------- API ----------

export async function searchUsers(org, term) {
  const t = esc(term.trim());
  const where = t ? `WHERE Name LIKE '%${t}%' OR Username LIKE '%${t}%'` : 'WHERE IsActive = true';
  return records(
    org,
    `SELECT Id, Name, Username, IsActive, UserRoleId, UserRole.Name, Profile.Name FROM User ${where} ORDER BY Name LIMIT 20`
  );
}

export async function getAssignments(org, userId) {
  return records(
    org,
    `SELECT PermissionSetId, PermissionSet.Name, PermissionSet.Label, PermissionSet.IsOwnedByProfile, PermissionSet.Profile.Name, PermissionSet.Type, PermissionSet.PermissionsViewAllData, PermissionSet.PermissionsModifyAllData, PermissionSetGroupId, PermissionSetGroup.MasterLabel FROM PermissionSetAssignment WHERE AssigneeId = '${esc(userId)}'`
  );
}

export async function getObjectPermissions(org, psIds, object) {
  if (!psIds.length) return [];
  return records(
    org,
    `SELECT ParentId, SobjectType, PermissionsRead, PermissionsCreate, PermissionsEdit, PermissionsDelete, PermissionsViewAllRecords, PermissionsModifyAllRecords FROM ObjectPermissions WHERE ParentId IN (${ids(psIds)}) AND SobjectType = '${esc(object)}'`
  );
}

export async function getFieldPermissions(org, psIds, object, field) {
  if (!psIds.length) return [];
  return records(
    org,
    `SELECT ParentId, Field, PermissionsRead, PermissionsEdit FROM FieldPermissions WHERE ParentId IN (${ids(psIds)}) AND SobjectType = '${esc(object)}' AND Field = '${esc(`${object}.${field}`)}'`
  );
}

export async function getRecordAccess(org, userId, recordId) {
  const recs = await records(
    org,
    `SELECT RecordId, HasReadAccess, HasEditAccess, HasDeleteAccess, HasTransferAccess, HasAllAccess, MaxAccessLevel FROM UserRecordAccess WHERE UserId = '${esc(userId)}' AND RecordId = '${esc(recordId)}'`
  );
  return recs[0] || null;
}

export async function getSharingModel(org, object) {
  const recs = await records(
    org,
    `SELECT QualifiedApiName, InternalSharingModel, ExternalSharingModel FROM EntityDefinition WHERE QualifiedApiName = '${esc(object)}'`
  ).catch(() => []);
  return recs[0] || null;
}

/** Share object and its parent field for an object, or null if it has none. */
export function shareObjectFor(object) {
  if (/__c$/.test(object))
    return { name: object.replace(/__c$/, '__Share'), parentField: 'ParentId' };
  if (['Account', 'Opportunity', 'Case', 'Lead', 'Contact', 'Campaign'].includes(object))
    return { name: `${object}Share`, parentField: `${object}Id` };
  return null;
}

/** Owner, share rows (with group names), and the role chain above the owner. */
export async function getSharingDetails(org, object, recordId) {
  const out = { ownerId: null, ownerName: null, ownerRoleChain: [], shares: [], groups: {} };
  try {
    const [rec] = await records(
      org,
      `SELECT OwnerId, Owner.Name FROM ${object} WHERE Id = '${esc(recordId)}'`
    );
    out.ownerId = rec?.OwnerId || null;
    out.ownerName = rec?.Owner?.Name || null;
  } catch {
    /* objects on the detail side of a master-detail have no owner */
  }
  const share = shareObjectFor(object);
  if (share) {
    out.shares = await records(
      org,
      `SELECT FIELDS(STANDARD) FROM ${share.name} WHERE ${share.parentField} = '${esc(recordId)}' LIMIT 200`
    ).catch(() => []);
    const groupIds = [
      ...new Set(out.shares.map(s => s.UserOrGroupId).filter(id => /^00G/.test(id))),
    ];
    if (groupIds.length) {
      const groups = await records(
        org,
        `SELECT Id, Name, DeveloperName, Type, RelatedId FROM Group WHERE Id IN (${ids(groupIds)})`
      ).catch(() => []);
      for (const g of groups) out.groups[g.Id] = g;
    }
  }
  if (out.ownerId && /^005/.test(out.ownerId)) {
    const [owner] = await records(
      org,
      `SELECT UserRoleId FROM User WHERE Id = '${esc(out.ownerId)}'`
    ).catch(() => []);
    let roleId = owner?.UserRoleId;
    for (let i = 0; roleId && i < 15; i++) {
      const [role] = await records(
        org,
        `SELECT Id, Name, ParentRoleId FROM UserRole WHERE Id = '${esc(roleId)}'`
      ).catch(() => []);
      if (!role) break;
      out.ownerRoleChain.push({ id: role.Id, name: role.Name });
      roleId = role.ParentRoleId;
    }
  }
  return out;
}

/** Group memberships of a user among the given groups (direct members only). */
export async function getGroupMemberships(org, userId, groupIds) {
  if (!groupIds.length) return new Set();
  const recs = await records(
    org,
    `SELECT GroupId FROM GroupMember WHERE UserOrGroupId = '${esc(userId)}' AND GroupId IN (${ids(groupIds)})`
  ).catch(() => []);
  return new Set(recs.map(r => r.GroupId));
}

/** Field describe (to know whether a field is controlled by FLS at all). */
export async function describeField(org, object, field) {
  const d = await authedFetch(
    org,
    await dataPath(`/sobjects/${encodeURIComponent(object)}/describe`)
  );
  return d.fields?.find(f => f.name === field) || null;
}

// ---------- Pure explanation ----------

/** Display name of where a permission set comes from. */
export function sourceLabel(a) {
  const ps = a.PermissionSet || {};
  if (ps.IsOwnedByProfile) return `Profile: ${ps.Profile?.Name || ps.Label || ps.Name}`;
  if (a.PermissionSetGroupId || ps.Type === 'Group')
    return `Permission set group: ${a.PermissionSetGroup?.MasterLabel || ps.Label || ps.Name}`;
  return `Permission set: ${ps.Label || ps.Name}`;
}

const ACTIONS = [
  ['read', 'PermissionsRead'],
  ['create', 'PermissionsCreate'],
  ['edit', 'PermissionsEdit'],
  ['delete', 'PermissionsDelete'],
  ['viewAll', 'PermissionsViewAllRecords'],
  ['modifyAll', 'PermissionsModifyAllRecords'],
];

/**
 * Object access: for each action, whether it's granted and by which sources.
 * "View All Data" / "Modify All Data" grant read / everything on every object.
 */
export function explainObjectAccess(assignments, objectPerms) {
  const byPs = new Map(assignments.map(a => [a.PermissionSetId, a]));
  const out = {};
  for (const [key, field] of ACTIONS) {
    const grants = objectPerms
      .filter(p => p[field] && byPs.has(p.ParentId))
      .map(p => sourceLabel(byPs.get(p.ParentId)));
    out[key] = { granted: grants.length > 0, grants: [...new Set(grants)] };
  }
  const viewAllData = assignments
    .filter(a => a.PermissionSet?.PermissionsViewAllData)
    .map(sourceLabel);
  const modifyAllData = assignments
    .filter(a => a.PermissionSet?.PermissionsModifyAllData)
    .map(sourceLabel);
  const add = (keys, srcs, why) => {
    if (!srcs.length) return;
    for (const k of keys) {
      out[k].granted = true;
      out[k].grants = [...new Set([...out[k].grants, ...srcs.map(s => `${s} (${why})`)])];
    }
  };
  add(['read', 'viewAll'], viewAllData, 'View All Data');
  add(
    ['read', 'create', 'edit', 'delete', 'viewAll', 'modifyAll'],
    modifyAllData,
    'Modify All Data'
  );
  return out;
}

/** Field access. Fields that FLS doesn't control (permissionable: false) are always visible. */
export function explainFieldAccess(assignments, fieldPerms, fieldDescribe) {
  if (fieldDescribe && fieldDescribe.permissionable === false) {
    return {
      read: { granted: true, grants: ['Not controlled by field-level security'] },
      edit: {
        granted: !!fieldDescribe.updateable,
        grants: fieldDescribe.updateable ? ['Not controlled by field-level security'] : [],
      },
      controlled: false,
    };
  }
  const byPs = new Map(assignments.map(a => [a.PermissionSetId, a]));
  const pick = field => [
    ...new Set(
      fieldPerms
        .filter(p => p[field] && byPs.has(p.ParentId))
        .map(p => sourceLabel(byPs.get(p.ParentId)))
    ),
  ];
  const read = pick('PermissionsRead');
  const edit = pick('PermissionsEdit');
  return {
    read: { granted: read.length > 0, grants: read },
    edit: { granted: edit.length > 0, grants: edit },
    controlled: true,
  };
}

const MODEL_LABEL = {
  Private: 'Private',
  Read: 'Public Read Only',
  ReadWrite: 'Public Read/Write',
  ReadWriteTransfer: 'Public Read/Write/Transfer',
  ControlledByParent: 'Controlled by parent',
  FullAccess: 'Public Full Access',
  ReadSelect: 'Read (select)',
};

const ROW_CAUSE = {
  Owner: 'record owner',
  Manual: 'manual share',
  Rule: 'sharing rule',
  ImplicitParent: 'access to a child record (implicit)',
  ImplicitChild: 'access to the parent record (implicit)',
  Team: 'team membership',
  Territory: 'territory',
  TerritoryRule: 'territory rule',
  RelatedPortalUser: 'portal user',
};

/**
 * Reasons a user has (or lacks) access to one record.
 * @returns {{level: string, flags: object, reasons: string[], sharingModel: string|null}}
 */
export function explainRecordAccess({
  ura,
  userId,
  userRoleId,
  sharing,
  details,
  memberships = new Set(),
  objectAccess,
}) {
  const reasons = [];
  const flags = ura
    ? {
        read: !!ura.HasReadAccess,
        edit: !!ura.HasEditAccess,
        delete: !!ura.HasDeleteAccess,
        transfer: !!ura.HasTransferAccess,
        all: !!ura.HasAllAccess,
      }
    : null;
  if (objectAccess?.modifyAll?.granted)
    reasons.push(`Modify All on the object: ${objectAccess.modifyAll.grants.join('; ')}`);
  else if (objectAccess?.viewAll?.granted)
    reasons.push(`View All on the object: ${objectAccess.viewAll.grants.join('; ')}`);
  if (details?.ownerId && details.ownerId === userId) reasons.push('The user owns the record.');
  if (userRoleId && details?.ownerRoleChain?.slice(1).some(r => r.id === userRoleId)) {
    const owner = details.ownerRoleChain[0]?.name;
    reasons.push(
      `Role hierarchy: the user's role is above the owner's role${owner ? ` (${owner})` : ''}.`
    );
  }
  const model = sharing?.InternalSharingModel || null;
  if (model && model !== 'Private' && model !== 'ControlledByParent')
    reasons.push(`Org-wide default is ${MODEL_LABEL[model] || model}.`);
  if (model === 'ControlledByParent')
    reasons.push('Org-wide default: access comes from the parent record.');
  for (const s of details?.shares || []) {
    if (s.RowCause === 'Owner') continue;
    const level = Object.entries(s).find(([k]) => /AccessLevel$/.test(k))?.[1];
    const cause = ROW_CAUSE[s.RowCause] || s.RowCause;
    if (s.UserOrGroupId === userId) {
      reasons.push(`Shared with the user directly (${cause}, ${level || 'access'}).`);
    } else if (details.groups?.[s.UserOrGroupId]) {
      const g = details.groups[s.UserOrGroupId];
      const viaRole =
        ['Role', 'RoleAndSubordinates', 'RoleAndSubordinatesInternal'].includes(g.Type) &&
        g.RelatedId === userRoleId;
      if (memberships.has(g.Id) || viaRole) {
        reasons.push(
          `Shared with ${g.Type === 'Regular' ? 'public group' : g.Type.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()} "${g.Name || g.DeveloperName}" that includes the user (${cause}, ${level || 'access'}).`
        );
      }
    }
  }
  if (flags && !flags.read && !reasons.length) {
    reasons.push(
      objectAccess && !objectAccess.read?.granted
        ? 'No object read permission, so no record access is possible.'
        : 'No owner, role, sharing rule, manual share or org-wide default gives this user access.'
    );
  } else if (flags?.read && !reasons.length) {
    reasons.push(
      "Access comes from a source the API doesn't expose here (for example a role-based sharing rule through subordinate roles, a territory, or an implicit parent/child share)."
    );
  }
  return {
    level: ura?.MaxAccessLevel || (flags?.read ? 'Read' : 'None'),
    flags,
    reasons,
    sharingModel: model ? MODEL_LABEL[model] || model : null,
  };
}

/** Permission sets two users have, side by side. */
export function comparePermissionSets(assignmentsA, assignmentsB) {
  const label = a => sourceLabel(a);
  const a = new Set(assignmentsA.map(label));
  const b = new Set(assignmentsB.map(label));
  const all = [...new Set([...a, ...b])].sort((x, y) => x.localeCompare(y));
  return all.map(name => ({ name, a: a.has(name), b: b.has(name) }));
}

/** Object CRUD for two users, side by side, with differences flagged. */
export function compareObjectAccess(accessA, accessB) {
  return ACTIONS.map(([key]) => ({
    action: key,
    a: !!accessA?.[key]?.granted,
    b: !!accessB?.[key]?.granted,
    differs: !!accessA?.[key]?.granted !== !!accessB?.[key]?.granted,
  }));
}

/** Full analysis for one user (object, optional field, optional record). */
export async function analyzeAccess(org, { user, object, field, recordId }) {
  const assignments = await getAssignments(org, user.Id);
  const psIds = assignments.map(a => a.PermissionSetId);
  const [objectPerms, fieldPerms, fieldDescribe] = await Promise.all([
    getObjectPermissions(org, psIds, object),
    field ? getFieldPermissions(org, psIds, object, field) : [],
    field ? describeField(org, object, field).catch(() => null) : null,
  ]);
  const objectAccess = explainObjectAccess(assignments, objectPerms);
  const fieldAccess = field ? explainFieldAccess(assignments, fieldPerms, fieldDescribe) : null;
  let recordAccess = null;
  if (recordId) {
    const [ura, sharing, details] = await Promise.all([
      getRecordAccess(org, user.Id, recordId),
      getSharingModel(org, object),
      getSharingDetails(org, object, recordId),
    ]);
    const memberships = await getGroupMemberships(org, user.Id, Object.keys(details.groups));
    recordAccess = explainRecordAccess({
      ura,
      userId: user.Id,
      userRoleId: user.UserRoleId,
      sharing,
      details,
      memberships,
      objectAccess,
    });
  }
  return { assignments, objectAccess, fieldAccess, recordAccess };
}
