import { describe, it, expect } from 'vitest';
import { relationshipsOf, buildSchemaGraph, layoutSchema, usageFields, countQuery } from '../src/lib/schemaGraph.js';

const D = {
  Account: {
    fields: [{ name: 'OwnerId', type: 'reference', referenceTo: ['User'] }, { name: 'ParentId', type: 'reference', referenceTo: ['Account'] }],
    childRelationships: [
      { childSObject: 'Contact', field: 'AccountId', relationshipName: 'Contacts' },
      { childSObject: 'Invoice__c', field: 'Account__c', relationshipName: 'Invoices__r', cascadeDelete: true },
      { childSObject: 'AccountHistory', field: 'AccountId', relationshipName: 'Histories' },
      { childSObject: 'Task', field: 'WhatId', relationshipName: null },
    ],
  },
  Contact: {
    fields: [{ name: 'AccountId', type: 'reference', referenceTo: ['Account'] }, { name: 'Region__c', type: 'reference', referenceTo: ['Region__c'] }],
    childRelationships: [],
  },
  Invoice__c: { fields: [{ name: 'Account__c', type: 'reference', referenceTo: ['Account'], cascadeDelete: true }], childRelationships: [] },
  Region__c: { fields: [], childRelationships: [] },
};
const describe$ = async n => D[n] || null;

describe('relationshipsOf', () => {
  it('skips system lookups and noisy children', () => {
    const r = relationshipsOf(D.Account);
    expect(r.outgoing).toEqual([{ target: 'Account', field: 'ParentId', kind: 'lookup' }]);
    expect(r.incoming.map(i => [i.source, i.kind])).toEqual([
      ['Contact', 'lookup'],
      ['Invoice__c', 'master-detail'],
    ]);
    expect(relationshipsOf(D.Account, { hideSystem: false }).outgoing).toHaveLength(2);
  });
});

describe('buildSchemaGraph', () => {
  it('walks one hop with children to the left', async () => {
    const g = await buildSchemaGraph('Account', describe$, { hops: 1 });
    const layers = Object.fromEntries(g.nodes.map(n => [n.id, n.layer]));
    expect(layers).toEqual({ Account: 0, Contact: -1, Invoice__c: -1 });
    expect(g.edges.find(e => e.from === 'Invoice__c').kind).toBe('master-detail');
    expect(g.edges.find(e => e.from === 'Account' && e.to === 'Account')).toBeUndefined();
  });
  it('adds a second hop and merges duplicate edges', async () => {
    const g = await buildSchemaGraph('Account', describe$, { hops: 2 });
    expect(g.nodes.find(n => n.id === 'Region__c').layer).toBe(0);
    const contactEdges = g.edges.filter(e => e.from === 'Contact' && e.to === 'Account');
    expect(contactEdges).toHaveLength(1);
    expect(contactEdges[0].fields).toEqual(['AccountId']);
  });
  it('respects the node cap and known-object filter', async () => {
    expect((await buildSchemaGraph('Account', describe$, { maxNodes: 2 })).nodes).toHaveLength(2);
    const g = await buildSchemaGraph('Account', describe$, { known: new Set(['Account', 'Contact']) });
    expect(g.nodes.map(n => n.id).sort()).toEqual(['Account', 'Contact']);
  });
});

describe('layoutSchema', () => {
  it('places columns by layer and draws edges between node sides', async () => {
    const l = layoutSchema(await buildSchemaGraph('Account', describe$, { hops: 1 }));
    const x = Object.fromEntries(l.nodes.map(n => [n.id, n.x]));
    expect(x.Contact).toBeLessThan(x.Account);
    expect(l.edges.every(e => e.path.startsWith('M'))).toBe(true);
    expect(l.width).toBeGreaterThan(0);
  });
});

describe('field usage', () => {
  it('only counts filterable, non-boolean fields', () => {
    const fields = usageFields({
      fields: [
        { name: 'Id', type: 'id' },
        { name: 'Name', type: 'string' },
        { name: 'IsDeleted', type: 'boolean' },
        { name: 'Notes', type: 'textarea', filterable: false },
        { name: 'Total', type: 'currency', calculated: true },
      ],
    });
    expect(fields.map(f => f.name)).toEqual(['Name']);
    expect(countQuery('Account', 'Name')).toBe('SELECT COUNT() FROM Account WHERE Name != null');
    expect(countQuery('Account')).toBe('SELECT COUNT() FROM Account');
  });
});
