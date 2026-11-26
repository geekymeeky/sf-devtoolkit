import { describe, it, expect } from 'vitest';
import {
  diffSObjectFields,
  diffPermissions,
  diffComponents,
  filterDiffResults,
  addDeltaToManifest,
  toggleManifestMember,
  toggleManifestAll,
  manifestSize,
} from '../src/lib/metadataDiff.js';

describe('diffSObjectFields', () => {
  it('classifies fields by presence, type and length', () => {
    const a = { fields: [{ name: 'Name', type: 'string', length: 80 }, { name: 'A__c', type: 'double' }, { name: 'Same', type: 'id' }] };
    const b = { fields: [{ name: 'Name', type: 'string', length: 255 }, { name: 'B__c', type: 'string', length: 10 }, { name: 'Same', type: 'id' }] };
    const byName = Object.fromEntries(diffSObjectFields(a, b).map(r => [r.name, r]));
    expect(byName.A__c).toMatchObject({ status: 'MISSING_IN_TARGET', sourceVal: 'double', targetVal: 'Not Present' });
    expect(byName.B__c).toMatchObject({ status: 'MISSING_IN_SOURCE', targetVal: 'string(10)' });
    expect(byName.Name).toMatchObject({ status: 'MODIFIED', sourceVal: 'string(80)', targetVal: 'string(255)' });
    expect(byName.Same).toMatchObject({ status: 'IDENTICAL', sourceVal: 'id' });
  });
  it('handles a missing describe on one side', () => {
    expect(diffSObjectFields(null, { fields: [{ name: 'X', type: 'id' }] })[0].status).toBe('MISSING_IN_SOURCE');
  });
});

describe('diffPermissions', () => {
  it('compares permission sets, object permissions and FLS', () => {
    const rows = diffPermissions({
      permA: [{ Name: 'Sales', Label: 'Sales' }],
      permB: [],
      objPermA: [{ Parent: { Name: 'Sales' }, SobjectType: 'Account', PermissionsRead: true }],
      objPermB: [{ Parent: { Name: 'Sales' }, SobjectType: 'Account', PermissionsRead: true, PermissionsEdit: true }],
      fieldPermA: [{ Parent: { Name: 'Sales' }, Field: 'Account.Name', PermissionsRead: true }],
      fieldPermB: [{ Parent: { Name: 'Sales' }, Field: 'Account.Name', PermissionsRead: true }],
    });
    expect(rows.map(r => [r.name, r.status])).toEqual([
      ['PermSet: Sales', 'MISSING_IN_TARGET'],
      ['ObjPerm: Sales:Account', 'MODIFIED'],
      ['FLS: Sales:Account.Name', 'IDENTICAL'],
    ]);
    expect(rows[1].targetVal).toBe('Read:Y, Create:N, Edit:Y, Del:N');
  });
});

describe('components, filters and the delta manifest', () => {
  const rows = diffComponents([{ name: 'A' }, { name: 'B' }], [{ name: 'B' }, { name: 'C' }], 'ApexClass');
  it('compares by name only', () => {
    expect(rows.map(r => r.status)).toEqual(['MISSING_IN_TARGET', 'IDENTICAL', 'MISSING_IN_SOURCE']);
  });
  it('filters', () => {
    expect(filterDiffResults(rows, 'diffs_only')).toHaveLength(2);
    expect(filterDiffResults(rows, 'missing_target').map(r => r.name)).toEqual(['A']);
    expect(filterDiffResults(rows, 'all')).toHaveLength(3);
    expect(filterDiffResults(null, 'all')).toEqual([]);
  });
  it('adds missing components to a copy of the manifest', () => {
    const before = new Map([['ApexClass', new Set(['Z'])]]);
    const { manifest, added } = addDeltaToManifest(before, rows, 'component', { metadataType: 'ApexClass' });
    expect(added).toBe(1);
    expect([...manifest.get('ApexClass')]).toEqual(['Z', 'A']);
    expect([...before.get('ApexClass')]).toEqual(['Z']);
    const fields = addDeltaToManifest(new Map(), [{ name: 'X__c', status: 'MODIFIED' }], 'sobject', { sobject: 'Account' });
    expect([...fields.manifest.get('CustomField')]).toEqual(['Account.X__c']);
  });
});

describe('manifest toggles', () => {
  it('toggles members and drops empty types', () => {
    let m = toggleManifestMember(new Map(), 'ApexClass', 'A', ['A', 'B']);
    expect(manifestSize(m)).toBe(1);
    m = toggleManifestMember(m, 'ApexClass', 'A', ['A', 'B']);
    expect(m.has('ApexClass')).toBe(false);
  });
  it('expands a wildcard when one member is unchecked', () => {
    const m = toggleManifestMember(new Map([['ApexClass', new Set(['*'])]]), 'ApexClass', 'A', ['A', 'B', 'C']);
    expect([...m.get('ApexClass')]).toEqual(['B', 'C']);
  });
  it('select all uses a wildcard unless filtered', () => {
    expect([...toggleManifestAll(new Map(), 'T', ['A'], { filtered: false }).get('T')]).toEqual(['*']);
    expect([...toggleManifestAll(new Map(), 'T', ['A', 'B'], { filtered: true }).get('T')]).toEqual(['A', 'B']);
    const all = new Map([['T', new Set(['A', 'B'])]]);
    expect(toggleManifestAll(all, 'T', ['A', 'B'], { filtered: true }).has('T')).toBe(false);
  });
});
