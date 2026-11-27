import { describe, it, expect } from 'vitest';
import {
  parseImportText,
  sortFieldsRequiredFirst,
  autoMapFields,
  evaluateMapping,
  validateMapping,
  buildOutputRows,
  chunkRowsBySize,
  mappingUsesColumn,
  completeVariable,
} from '../src/lib/importMapping.js';

const fields = [
  { name: 'Id', label: 'Account ID', createable: false, nillable: false },
  { name: 'Name', label: 'Account Name', createable: true, nillable: false },
  { name: 'Industry', label: 'Industry', createable: true, nillable: true },
  { name: 'OwnerId', label: 'Owner ID', createable: true, nillable: false, defaultedOnCreate: true },
  { name: 'Tier__c', label: 'Customer Tier', createable: true, nillable: true },
];

describe('parseImportText', () => {
  it('parses CSV and JSON', () => {
    expect(parseImportText('a,b\n1,2', false)).toEqual({ headers: ['a', 'b'], rows: [['1', '2']] });
    expect(parseImportText('[{"a":1,"b":null}]', true)).toEqual({ headers: ['a', 'b'], rows: [[1, '']] });
  });
  it('rejects empty input', () => {
    expect(() => parseImportText('a,b', false)).toThrow(/at least one row/);
    expect(() => parseImportText('[]', true)).toThrow(/non-empty array/);
  });
});

describe('auto-mapping', () => {
  it('sorts required fields first', () => {
    expect(sortFieldsRequiredFirst(fields)[0].name).toBe('Name');
  });
  it('matches API names, labels and names without __c', () => {
    const map = autoMapFields(fields, ['account name', 'INDUSTRY', 'tier', 'Id'], 'insert');
    expect(map).toEqual({
      Name: { type: 'column', value: 'account name' },
      Industry: { type: 'column', value: 'INDUSTRY' },
      Tier__c: { type: 'column', value: 'tier' },
    });
  });
  it('maps only Id for deletes and allows Id for updates', () => {
    expect(Object.keys(autoMapFields(fields, ['Id', 'Name'], 'delete'))).toEqual(['Id']);
    expect(Object.keys(autoMapFields(fields, ['Id', 'Name'], 'update'))).toEqual(['Id', 'Name']);
  });
});

describe('evaluating mappings', () => {
  const ctx = {
    headers: ['first', 'last'],
    customFields: [{ name: 'Full', formula: '${first} ${last}' }],
  };
  const row = ['Ada', 'Lovelace'];
  it('handles columns, constants, formulas and custom fields', () => {
    expect(evaluateMapping({ type: 'column', value: 'last' }, row, ctx)).toBe('Lovelace');
    expect(evaluateMapping({ type: 'constant', value: 5 }, row, ctx)).toBe('5');
    expect(evaluateMapping({ type: 'column', value: 'Full' }, row, ctx)).toBe('Ada Lovelace');
    expect(evaluateMapping({ type: 'formula', value: '= UPPER(${first})' }, row, ctx)).toBe('ADA');
    expect(evaluateMapping(null, row, ctx)).toBe('');
  });
  it('builds output rows in mapping order', () => {
    const out = buildOutputRows({
      mapping: { LastName: { type: 'column', value: 'last' }, Skip: { type: 'column', value: '' } },
      rows: [row],
      ...ctx,
    });
    expect(out).toEqual([['LastName'], ['Lovelace']]);
  });
});

describe('validation and chunking', () => {
  it('reports the first problem', () => {
    expect(validateMapping({ mapping: {}, operation: 'insert', fields })).toMatch(/at least one/);
    expect(
      validateMapping({ mapping: { Name: { type: 'column', value: 'x' } }, operation: 'update', fields })
    ).toMatch(/'Id'/);
    expect(
      validateMapping({ mapping: { Industry: { type: 'column', value: 'x' } }, operation: 'insert', fields })
    ).toBe('Missing required fields: Account Name');
    expect(validateMapping({ mapping: { Name: { type: 'column', value: 'x' } }, operation: 'insert', fields })).toBeNull();
  });
  it('splits rows by CSV size', () => {
    const rows = Array.from({ length: 10 }, (_, i) => ['x'.repeat(10) + i]);
    const chunks = chunkRowsBySize(['Name'], rows, 60);
    expect(chunks.flat()).toHaveLength(10);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunkRowsBySize(['Name'], rows)).toHaveLength(1);
  });
  it('detects column use and completes ${variables}', () => {
    expect(mappingUsesColumn({ type: 'formula', value: '${a} & ${b}' }, 'b')).toBe(true);
    expect(mappingUsesColumn({ type: 'column', value: 'a' }, 'b')).toBe(false);
    expect(completeVariable('X ${fi rest', 6, 'first')).toBe('X ${first} rest');
  });
});
