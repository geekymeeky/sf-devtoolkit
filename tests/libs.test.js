import { describe, it, expect } from 'vitest';
import { parseCSV, generateCSV } from '../src/lib/csvParser.js';
import { flattenRecords, toCsv } from '../src/lib/exportUtils.js';
import { evaluateFormula, evaluateExpression } from '../src/lib/formula.js';
import { splitStatements, statementAt } from '../src/lib/soqlStatements.js';
import { coerceFieldValue, isEditableField, toInputValue } from '../src/lib/fieldValues.js';
import * as ac from '../src/lib/soqlAutocomplete.js';

describe('csvParser', () => {
  it('handles quotes, embedded commas, newlines and CRLF', () => {
    const text = 'a,b,c\r\n"x, y","he said ""hi""","line1\nline2"\r\n1,,3\r\n';
    expect(parseCSV(text)).toEqual([
      ['a', 'b', 'c'],
      ['x, y', 'he said "hi"', 'line1\nline2'],
      ['1', '', '3'],
    ]);
  });
  it('round-trips through generateCSV', () => {
    const rows = [
      ['Id', 'Note'],
      ['1', 'a,"b"\nc'],
    ];
    expect(parseCSV(generateCSV(rows))).toEqual(rows);
  });
});

describe('exportUtils', () => {
  const records = [
    {
      attributes: { type: 'Account' },
      Id: '1',
      Owner: { attributes: {}, Name: 'Ada' },
      Tags: ['x'],
    },
    { attributes: { type: 'Account' }, Id: '2', Owner: null, Extra: 'q"' },
  ];
  it('flattens relationships and drops attributes', () => {
    expect(flattenRecords(records)[0]).toEqual({ Id: '1', 'Owner.Name': 'Ada', Tags: '["x"]' });
  });
  it('builds CSV with a union of columns and escaping', () => {
    const csv = toCsv(records).split('\r\n');
    expect(csv[0]).toBe('Id,Owner.Name,Tags,Owner,Extra');
    expect(csv[2]).toBe('2,,,,"q"""');
  });
});

describe('formula', () => {
  const row = { Price: '10', Qty: '150', Name: "O'Brien", Code: '3-4', Empty: '' };
  const get = k => row[k];
  it('does arithmetic with precedence and parentheses', () => {
    expect(evaluateFormula('= ${Price} * 2.5 + 1', get)).toBe(26);
    expect(evaluateFormula('= (${Price} + 2) * 2', get)).toBe(24);
    expect(evaluateFormula('= -${Price} % 3', get)).toBe(-1);
  });
  it('handles ternaries, comparisons and logic', () => {
    expect(evaluateFormula("= ${Qty} > 100 ? 'High' : 'Low'", get)).toBe('High');
    expect(evaluateFormula("= ${Qty} > 100 && ${Price} < 5 ? 'A' : 'B'", get)).toBe('B');
    expect(evaluateFormula('= ${Price} == 10', get)).toBe('true');
  });
  it('treats variable values as data, never as syntax', () => {
    expect(evaluateFormula("= ${Name} + '-' + ${Code}", get)).toBe("O'Brien-3-4");
    expect(evaluateFormula("= 'a-b' + 'c?d'", get)).toBe('a-bc?d');
  });
  it('supports functions', () => {
    expect(evaluateFormula('= UPPER(LEFT(${Name}, 3))', get)).toBe("O'B");
    expect(evaluateFormula("= BLANKVALUE(${Empty}, 'n/a')", get)).toBe('n/a');
    expect(evaluateFormula('= ROUND(10 / 3, 2)', get)).toBe(3.33);
  });
  it('interpolates templates without evaluating', () => {
    expect(evaluateFormula('Hi ${Name} (${Missing})', get)).toBe("Hi O'Brien (${Missing})");
  });
  it('reports errors instead of throwing', () => {
    expect(evaluateFormula('= ${Price} / 0', get)).toMatch(/^#ERROR: Division by zero/);
    expect(evaluateFormula('= ${Nope} + 1', get)).toMatch(/Unknown column/);
    expect(evaluateFormula('= 1 +', get)).toMatch(/^#ERROR/);
    expect(() => evaluateExpression('FOO(1)')).toThrow(/Unknown function/);
  });
});

describe('soqlStatements', () => {
  const src = "SELECT Id FROM Account WHERE Name = 'a;b';\nSELECT Id FROM Contact -- x;y\n;";
  it('ignores semicolons inside strings and comments', () => {
    expect(splitStatements(src).map(s => s.text)).toEqual([
      "SELECT Id FROM Account WHERE Name = 'a;b'",
      'SELECT Id FROM Contact -- x;y',
      '',
    ]);
  });
  it('finds the statement under the cursor', () => {
    expect(statementAt(src, 5)).toMatch(/Account/);
    expect(statementAt(src, src.indexOf('Contact'))).toMatch(/Contact/);
    expect(statementAt(src, src.length)).toMatch(/Contact/);
  });
});

describe('fieldValues', () => {
  it('coerces by field type', () => {
    expect(coerceFieldValue({ type: 'boolean' }, 'TRUE')).toBe(true);
    expect(coerceFieldValue({ type: 'int' }, '42')).toBe(42);
    expect(coerceFieldValue({ type: 'currency' }, '1,250.50')).toBe(1250.5);
    expect(coerceFieldValue({ type: 'date' }, '2026-11-25')).toBe('2026-11-25');
    expect(coerceFieldValue({ type: 'string' }, '')).toBeNull();
    expect(coerceFieldValue({ type: 'boolean' }, '')).toBe(false);
    expect(coerceFieldValue({ type: 'datetime' }, '2026-11-25T10:30')).toBe(
      new Date('2026-11-25T10:30').toISOString()
    );
  });
  it('rejects invalid values with readable errors', () => {
    expect(() => coerceFieldValue({ type: 'int', label: 'Employees' }, '4.5')).toThrow(/Employees/);
    expect(() => coerceFieldValue({ type: 'double' }, 'abc')).toThrow();
    expect(() => coerceFieldValue({ type: 'date' }, '25/11/2026')).toThrow(/YYYY-MM-DD/);
  });
  it('knows which fields are editable', () => {
    expect(isEditableField({ updateable: true })).toBe(true);
    expect(isEditableField({ updateable: true, calculated: true })).toBe(false);
    expect(isEditableField({ updateable: false })).toBe(false);
  });
  it('formats datetimes for datetime-local inputs', () => {
    const local = toInputValue({ type: 'datetime' }, '2026-11-25T10:30:00.000+0000');
    expect(new Date(local).toISOString()).toBe('2026-11-25T10:30:00.000Z');
  });
});

describe('soqlAutocomplete', () => {
  const describes = {
    Account: {
      name: 'Account',
      fields: [
        { name: 'Name', type: 'string' },
        { name: 'OwnerId', type: 'reference', relationshipName: 'Owner', referenceTo: ['User'] },
      ],
    },
    User: { name: 'User', fields: [{ name: 'Email', type: 'email' }] },
  };
  const lookup = n => describes[n] || null;
  it('detects context', () => {
    expect(ac.detectContext('SELECT Id FROM ')).toBe('object');
    expect(ac.detectContext('SELECT Na')).toBe('field');
    expect(ac.detectContext('SELECT Id FROM Account WHERE ')).toBe('field');
    expect(ac.detectContext("SELECT Id FROM Account WHERE Name = 'FROM ")).toBe('field');
  });
  it('resolves the object and alias', () => {
    expect(ac.resolveCurrentObjectAndAlias('SELECT a.Id FROM Account a WHERE')).toEqual({
      name: 'Account',
      alias: 'a',
    });
    expect(ac.resolveCurrentObject('SELECT Id, (SELECT Id FROM Contacts) FROM Account')).toBe(
      'Account'
    );
  });
  it('suggests related fields across a relationship hop', () => {
    const text = 'SELECT Owner. FROM Account';
    const res = ac.getSuggestions(text, 'SELECT Owner.'.length, lookup);
    expect(res.items.map(i => i.label)).toContain('Email');
  });
});

describe('metadataApi', () => {
  it('builds an escaped, sorted package.xml with the given version', async () => {
    const { buildPackageXml } = await import('../src/lib/metadataApi.js');
    const xml = buildPackageXml(
      new Map([
        ['CustomObject', new Set(['*'])],
        ['ApexClass', new Set(['Zeta', 'Alpha', 'A&B'])],
        ['Empty', new Set()],
      ]),
      'v64.0'
    );
    expect(xml).toContain('<members>A&amp;B</members>');
    expect(xml.indexOf('ApexClass')).toBeLessThan(xml.indexOf('CustomObject'));
    expect(xml.indexOf('Alpha')).toBeLessThan(xml.indexOf('Zeta'));
    expect(xml).not.toContain('Empty');
    expect(xml).toContain('<version>64.0</version>');
  });
});
