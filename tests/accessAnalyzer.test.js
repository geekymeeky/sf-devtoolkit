import { describe, it, expect } from 'vitest';
import {
  sourceLabel,
  explainObjectAccess,
  explainFieldAccess,
  explainRecordAccess,
  comparePermissionSets,
  compareObjectAccess,
  shareObjectFor,
} from '../src/lib/accessAnalyzer.js';

const profile = { PermissionSetId: 'p1', PermissionSet: { IsOwnedByProfile: true, Profile: { Name: 'Std' }, Label: 'X' } };
const permset = { PermissionSetId: 'p2', PermissionSet: { Label: 'Ops' } };
const group = { PermissionSetId: 'p3', PermissionSetGroupId: 'g1', PermissionSetGroup: { MasterLabel: 'Sales Bundle' }, PermissionSet: { Type: 'Group' } };
const admin = { PermissionSetId: 'p4', PermissionSet: { Label: 'Admin Extra', PermissionsModifyAllData: true } };

describe('sources and object access', () => {
  it('labels profiles, permission sets and groups', () => {
    expect([profile, permset, group].map(sourceLabel)).toEqual([
      'Profile: Std',
      'Permission set: Ops',
      'Permission set group: Sales Bundle',
    ]);
  });
  it('combines grants from several sources and ignores unassigned ones', () => {
    const r = explainObjectAccess([profile, permset], [
      { ParentId: 'p1', PermissionsRead: true },
      { ParentId: 'p2', PermissionsRead: true, PermissionsEdit: true },
      { ParentId: 'zz', PermissionsDelete: true },
    ]);
    expect(r.read.grants).toEqual(['Profile: Std', 'Permission set: Ops']);
    expect(r.edit).toEqual({ granted: true, grants: ['Permission set: Ops'] });
    expect(r.delete.granted).toBe(false);
  });
  it('Modify All Data grants everything', () => {
    const r = explainObjectAccess([admin], []);
    expect(Object.values(r).every(x => x.granted)).toBe(true);
    expect(r.delete.grants[0]).toContain('Modify All Data');
  });
});

describe('field access', () => {
  it('uses field permissions', () => {
    const r = explainFieldAccess([profile], [{ ParentId: 'p1', PermissionsRead: true, PermissionsEdit: false }], { permissionable: true });
    expect(r.read.granted).toBe(true);
    expect(r.edit.granted).toBe(false);
  });
  it('fields outside FLS are always readable', () => {
    const r = explainFieldAccess([], [], { permissionable: false, updateable: true });
    expect(r).toMatchObject({ controlled: false, read: { granted: true }, edit: { granted: true } });
  });
});

describe('record access', () => {
  const base = { userId: 'u1', userRoleId: 'r-boss', sharing: { InternalSharingModel: 'Private' } };
  it('explains ownership', () => {
    const r = explainRecordAccess({ ...base, ura: { HasReadAccess: true, HasEditAccess: true, MaxAccessLevel: 'All' }, details: { ownerId: 'u1', shares: [] } });
    expect(r.reasons).toContain('The user owns the record.');
    expect(r.level).toBe('All');
  });
  it('explains role hierarchy above the owner', () => {
    const r = explainRecordAccess({
      ...base,
      ura: { HasReadAccess: true },
      details: { ownerId: 'u2', ownerRoleChain: [{ id: 'r-rep', name: 'Rep' }, { id: 'r-boss', name: 'Boss' }], shares: [] },
    });
    expect(r.reasons[0]).toMatch(/role is above the owner's role \(Rep\)/);
  });
  it('explains direct and group shares, skipping groups the user is not in', () => {
    const r = explainRecordAccess({
      ...base,
      ura: { HasReadAccess: true },
      details: {
        shares: [
          { UserOrGroupId: 'u1', RowCause: 'Manual', AccessLevel: 'Edit' },
          { UserOrGroupId: 'g-in', RowCause: 'Rule', AccessLevel: 'Read' },
          { UserOrGroupId: 'g-out', RowCause: 'Rule', AccessLevel: 'Read' },
        ],
        groups: { 'g-in': { Id: 'g-in', Name: 'West', Type: 'Regular' }, 'g-out': { Id: 'g-out', Name: 'East', Type: 'Regular' } },
      },
      memberships: new Set(['g-in']),
    });
    expect(r.reasons).toEqual([
      'Shared with the user directly (manual share, Edit).',
      'Shared with public group "West" that includes the user (sharing rule, Read).',
    ]);
  });
  it('says why there is no access', () => {
    const r = explainRecordAccess({ ...base, ura: { HasReadAccess: false }, details: { shares: [] }, objectAccess: { read: { granted: false } } });
    expect(r.reasons[0]).toMatch(/No object read permission/);
    expect(r.sharingModel).toBe('Private');
  });
  it('reports public org-wide defaults', () => {
    const r = explainRecordAccess({ ...base, sharing: { InternalSharingModel: 'Read' }, ura: { HasReadAccess: true }, details: {} });
    expect(r.reasons).toContain('Org-wide default is Public Read Only.');
  });
});

describe('comparisons and share objects', () => {
  it('compares permission sets and CRUD', () => {
    expect(comparePermissionSets([profile, permset], [profile])).toEqual([
      { name: 'Permission set: Ops', a: true, b: false },
      { name: 'Profile: Std', a: true, b: true },
    ]);
    const diff = compareObjectAccess({ read: { granted: true } }, { read: { granted: false } });
    expect(diff[0]).toEqual({ action: 'read', a: true, b: false, differs: true });
  });
  it('knows share objects', () => {
    expect(shareObjectFor('Invoice__c')).toEqual({ name: 'Invoice__Share', parentField: 'ParentId' });
    expect(shareObjectFor('Account')).toEqual({ name: 'AccountShare', parentField: 'AccountId' });
    expect(shareObjectFor('Task')).toBeNull();
  });
});
