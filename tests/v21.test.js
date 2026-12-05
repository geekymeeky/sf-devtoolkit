// 2.1 features: API version detection, usage meter, grid ops, environment markers,
// data loader tools, export formats, XLSX, binds, result diff, builder, query plans.
import { describe, it, expect } from 'vitest';
import { pickApiVersion, parseLimitInfo } from '../src/lib/sfClient.js';
import { sortFilterIndexes, compareCells } from '../src/lib/gridOps.js';
import {
  orgKeyFromHost,
  findOrgForHost,
  markerFor,
  prefixTitle,
  faviconSvg,
} from '../src/lib/envMarker.js';
import {
  retryRowsFromFailed,
  identityMapping,
  rollbackFields,
  rollbackQueries,
  rollbackCsv,
  checkValue,
  dryRun,
  withoutRows,
  resolveByName,
  soqlString,
  normalizeTemplate,
} from '../src/lib/importTools.js';
import { buildOutputRows } from '../src/lib/importMapping.js';
import {
  toMarkdown,
  toTsv,
  toSqlInsert,
  toApexTestData,
  openFileSink,
} from '../src/lib/exportUtils.js';
import { toXlsx, columnLetter, zipStore } from '../src/lib/xlsx.js';
import { scanBinds, bindNames, bindLiteral, applyBinds } from '../src/lib/soqlBinds.js';
import { diffResults, candidateKeys } from '../src/lib/resultDiff.js';
import { parseSoql, buildSoql, filterLiteral } from '../src/lib/soqlBuilder.js';
import { summarizePlans } from '../src/lib/queryPlan.js';
import { sortOrgs } from '../src/lib/orgSort.js';

describe('API version per org', () => {
  it('picks the newest version the org supports, capped at the configured one', () => {
    const list = [
      { version: '64.0' },
      { version: '65.0' },
      { version: '66.0' },
      { version: '67.0' },
    ];
    expect(pickApiVersion(list, 'v66.0')).toBe('v66.0');
    expect(pickApiVersion(list.slice(0, 2), 'v66.0')).toBe('v65.0');
    expect(pickApiVersion([], 'v66.0')).toBe('v66.0');
    expect(pickApiVersion(null, 'v66.0')).toBe('v66.0');
  });
  it('reads the daily usage header', () => {
    expect(parseLimitInfo('api-usage=25/15000')).toEqual({ used: 25, max: 15000 });
    expect(parseLimitInfo('per-app-api-usage=1/2, api-usage=7/100')).toEqual({ used: 7, max: 100 });
    expect(parseLimitInfo('')).toBeNull();
  });
});

describe('grid sort and filter', () => {
  const rows = [
    { Name: 'b', N: 2 },
    { Name: 'A', N: null },
    { Name: 'c10', N: 10 },
    { Name: 'c9', N: 9 },
  ];
  it('sorts numbers and text naturally, nulls last in both directions', () => {
    expect(sortFilterIndexes(rows, { sortCol: 'N', sortDir: 1 })).toEqual([0, 3, 2, 1]);
    expect(sortFilterIndexes(rows, { sortCol: 'N', sortDir: -1 })).toEqual([2, 3, 0, 1]);
    expect(sortFilterIndexes(rows, { sortCol: 'Name', sortDir: 1 })).toEqual([1, 0, 3, 2]);
    expect(compareCells(null, null)).toBe(0);
  });
  it('filters on any scalar cell, case-insensitively', () => {
    expect(sortFilterIndexes(rows, { filter: 'C' })).toEqual([2, 3]);
    expect(sortFilterIndexes(rows, { filter: '  ' })).toEqual([0, 1, 2, 3]);
  });
});

describe('environment markers', () => {
  it('maps every host of an org to its My Domain', () => {
    expect(orgKeyFromHost('acme.my.salesforce.com')).toBe('acme');
    expect(orgKeyFromHost('acme.lightning.force.com')).toBe('acme');
    expect(orgKeyFromHost('acme--uat.sandbox.lightning.force.com')).toBe('acme--uat');
    expect(orgKeyFromHost('acme--uat--c.sandbox.vf.force.com')).toBe('acme--uat');
    expect(orgKeyFromHost('acme.my.salesforce-setup.com')).toBe('acme');
    expect(orgKeyFromHost('login.salesforce.com')).toBeNull();
    expect(orgKeyFromHost('example.com')).toBeNull();
  });
  it('finds the saved org and picks label and color', () => {
    const orgs = {
      p: { id: 'p', env: 'production', instanceUrl: 'https://acme.my.salesforce.com' },
      u: {
        id: 'u',
        env: 'sandbox',
        instanceUrl: 'https://acme--uat.sandbox.my.salesforce.com',
        marker: true,
      },
      s: { id: 's', env: 'sandbox', instanceUrl: 'https://acme--dev.sandbox.my.salesforce.com' },
    };
    expect(findOrgForHost(orgs, 'acme.lightning.force.com').id).toBe('p');
    expect(markerFor(orgs.p)).toEqual({ prefix: 'PROD', color: '#c23934' });
    expect(markerFor(orgs.u).prefix).toBe('UAT');
    expect(markerFor(orgs.s)).toBeNull(); // sandboxes only when asked
    expect(markerFor({ ...orgs.p, marker: false })).toBeNull();
    expect(markerFor({ ...orgs.s, color: '#123456', markerLabel: 'qa' })).toEqual({
      prefix: 'qa',
      color: '#123456',
    });
  });
  it('prefixes titles once and draws a favicon', () => {
    expect(prefixTitle('Accounts | Salesforce', 'PROD')).toBe('[PROD] Accounts | Salesforce');
    expect(prefixTitle('[PROD] Accounts', 'PROD')).toBe('[PROD] Accounts');
    expect(prefixTitle('[PROD] Accounts', '')).toBe('Accounts');
    expect(faviconSvg({ prefix: 'PROD', color: '#c23934' })).toContain('>PR<');
  });
});

describe('data loader tools', () => {
  const fields = [
    { name: 'Id', type: 'id', updateable: false, createable: false, nillable: false },
    {
      name: 'Name',
      type: 'string',
      length: 5,
      createable: true,
      updateable: true,
      nillable: false,
    },
    { name: 'Amount', type: 'currency', createable: true, updateable: true, nillable: true },
    {
      name: 'Active',
      type: 'boolean',
      createable: true,
      updateable: true,
      nillable: false,
      defaultedOnCreate: true,
    },
    { name: 'Close', type: 'date', createable: true, updateable: true, nillable: true },
    {
      name: 'Tier',
      type: 'picklist',
      restrictedPicklist: true,
      picklistValues: [{ value: 'Gold' }, { value: 'Silver' }],
      createable: true,
      updateable: true,
      nillable: true,
    },
    {
      name: 'AccountId',
      type: 'reference',
      referenceTo: ['Account'],
      relationshipName: 'Account',
      createable: true,
      updateable: true,
      nillable: true,
    },
    {
      name: 'CreatedDate',
      type: 'datetime',
      createable: false,
      updateable: false,
      nillable: false,
    },
  ];

  it('turns failed results back into rows', () => {
    const csv =
      '"sf__Id","sf__Error",Name,Amount\n"","REQUIRED_FIELD_MISSING",Acme,10\n"","BAD",B,\n';
    const r = retryRowsFromFailed(csv);
    expect(r.headers).toEqual(['Name', 'Amount']);
    expect(r.rows).toEqual([
      ['Acme', '10'],
      ['B', ''],
    ]);
    expect(r.errors).toEqual(['REQUIRED_FIELD_MISSING', 'BAD']);
    expect(identityMapping(['name', 'Account.Ext__c'], fields)).toEqual({
      Name: { type: 'column', value: 'name' },
      'Account.Ext__c': { type: 'column', value: 'Account.Ext__c' },
    });
  });

  it('plans a rollback snapshot', () => {
    expect(rollbackFields(fields, ['Id', 'Name', 'CreatedDate'], 'update')).toEqual(['Name']);
    expect(rollbackFields(fields, ['Id'], 'delete')).toEqual([
      'Name',
      'Amount',
      'Active',
      'Close',
      'Tier',
      'AccountId',
    ]);
    const ids = Array.from({ length: 450 }, (_, i) => `001${String(i).padStart(12, '0')}`);
    const qs = rollbackQueries('Account', ['Name'], [...ids, 'bad'], 200);
    expect(qs).toHaveLength(3);
    expect(qs[0]).toMatch(/^SELECT Id, Name FROM Account WHERE Id IN \('001000000000000', /);
    expect(rollbackCsv([{ Id: '1', Name: 'a,b', Amount: null }], ['Name', 'Amount'])).toBe(
      'Id,Name,Amount\r\n1,"a,b",'
    );
  });

  it('checks values against the describe', () => {
    const f = n => fields.find(x => x.name === n);
    expect(checkValue(f('Amount'), '12.5')).toBeNull();
    expect(checkValue(f('Amount'), 'abc')).toMatch(/not a number/);
    expect(checkValue(f('Active'), 'maybe')).toMatch(/true or false/);
    expect(checkValue(f('Close'), '2026-13')).toMatch(/date/);
    expect(checkValue(f('Tier'), 'Bronze')).toMatch(/allowed/);
    expect(checkValue(f('Name'), 'toolong')).toMatch(/limit is 5/);
    expect(
      checkValue(f('AccountId'), '003000000000001', { keyPrefixes: { Account: '001' } })
    ).toMatch(/not a Account Id/);
    expect(
      checkValue(f('AccountId'), '001000000000001', { keyPrefixes: { Account: '001' } })
    ).toBeNull();
  });

  it('dry-runs rows and drops the bad ones', () => {
    const out = [
      ['Name', 'Amount'],
      ['ok', '1'],
      ['', 'x'],
      ['fine', ''],
    ];
    const r = dryRun(out, fields, { operation: 'insert' });
    expect([...r.badRows]).toEqual([1]);
    expect(r.issues.map(i => i.message)).toEqual(['is required', '"x" is not a number']);
    expect(withoutRows(out, r.badRows)).toEqual([out[0], out[1], out[3]]);
    expect(dryRun([['Name'], ['a']], fields, { operation: 'update' }).badRows.size).toBe(0);
  });

  it('resolves lookups by name and reports ambiguous and missing names', async () => {
    const queries = [];
    const res = await resolveByName(['Acme', 'acme', 'Globex', "O'Neil", ''], {
      object: 'Account',
      query: async soql => {
        queries.push(soql);
        return [
          { Id: '001A', Name: 'Acme' },
          { Id: '001B', Name: 'Globex' },
          { Id: '001C', Name: 'Globex' },
        ];
      },
    });
    expect(queries[0]).toContain("'O\\'Neil'");
    expect(res.map.get('acme')).toBe('001A');
    expect(res.ambiguous).toEqual(['Globex']);
    expect(res.missing).toEqual(["O'Neil"]);
    expect(soqlString("a'b\\")).toBe("'a\\'b\\\\'");
  });

  it('builds lookup columns by external ID and by name', () => {
    const out = buildOutputRows({
      mapping: {
        Name: { type: 'column', value: 'n' },
        AccountId: { type: 'lookup', value: 'acct', matchBy: 'Ext__c' },
      },
      rows: [['x', 'E1']],
      headers: ['n', 'acct'],
      fields,
    });
    expect(out).toEqual([
      ['Name', 'Account.Ext__c'],
      ['x', 'E1'],
    ]);
    const byName = buildOutputRows({
      mapping: { AccountId: { type: 'lookup', value: 'acct', matchBy: 'Name' } },
      rows: [['Acme'], ['Nope']],
      headers: ['acct'],
      fields,
      lookupMaps: { AccountId: new Map([['acme', '001A']]) },
    });
    expect(byName).toEqual([['AccountId'], ['001A'], ['']]);
  });

  it('upgrades old saved mappings to templates', () => {
    expect(
      normalizeTemplate({ name: 'a', object: 'Account', mapping: { Name: {} } })
    ).toMatchObject({
      name: 'a',
      operation: 'insert',
      customFields: [],
    });
    expect(normalizeTemplate({})).toBeNull();
  });
});

describe('export formats', () => {
  const records = [
    { attributes: {}, Id: '001', Name: 'A|B', Amount: 5, Account: { Name: "O'Neil" } },
    { attributes: {}, Id: '002', Name: 'line\nbreak', Amount: null, Account: { Name: null } },
  ];
  it('writes Markdown, TSV and SQL', () => {
    expect(toMarkdown(records).split('\n')).toEqual([
      '| Id | Name | Amount | Account.Name |',
      '| --- | --- | --- | --- |',
      "| 001 | A\\|B | 5 | O'Neil |",
      '| 002 | line<br>break |  |  |',
    ]);
    expect(toTsv(records).split('\n')[2]).toBe('002\tline break\t\t');
    expect(toSqlInsert(records, 'Account').split('\n')[0]).toBe(
      `INSERT INTO "Account" ("Id", "Name", "Amount", "Account_Name") VALUES ('001', 'A|B', 5, 'O''Neil');`
    );
  });
  it('writes Apex test data without Ids or relationships', () => {
    const apex = toApexTestData(
      [{ attributes: {}, Id: '1', Name: "It's", Close__c: '2026-01-02', Owner: { Name: 'x' } }],
      'Account'
    );
    expect(apex).toContain("new Account(Name = 'It\\'s', Close__c = Date.valueOf('2026-01-02'))");
    expect(apex).not.toContain('Id =');
  });
  it('falls back to a download when there is no file picker', async () => {
    const sink = await openFileSink('x.csv', 'text/csv', { picker: undefined });
    expect(sink.kind).toBe('blob');
    const cancelled = await openFileSink('x.csv', 'text/csv', {
      picker: async () => {
        throw new DOMException('no', 'AbortError');
      },
    });
    expect(cancelled).toBeNull();
    const written = [];
    const file = await openFileSink('x.csv', 'text/csv', {
      picker: async () => ({
        createWritable: async () => ({
          write: async c => written.push(c),
          close: async () => written.push('<closed>'),
          abort: async () => {},
        }),
      }),
    });
    await file.write('a');
    await file.close();
    expect(file.kind).toBe('file');
    expect(written).toEqual(['a', '<closed>']);
  });
});

describe('XLSX', () => {
  /** Read a stored (uncompressed) zip: name → text. */
  const unzip = bytes => {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const out = {};
    let p = 0;
    const dec = new TextDecoder();
    while (dv.getUint32(p, true) === 0x04034b50) {
      const size = dv.getUint32(p + 18, true);
      const nameLen = dv.getUint16(p + 26, true);
      const name = dec.decode(bytes.slice(p + 30, p + 30 + nameLen));
      out[name] = dec.decode(bytes.slice(p + 30 + nameLen, p + 30 + nameLen + size));
      p += 30 + nameLen + size;
    }
    return out;
  };
  it('names columns like Excel', () => {
    expect([0, 25, 26, 701, 702].map(columnLetter)).toEqual(['A', 'Z', 'AA', 'ZZ', 'AAA']);
  });
  it('writes a workbook with typed cells and escaped text', () => {
    const bytes = toXlsx([
      { attributes: {}, Name: 'A & <B>', Amount: 12.5, Active: true, Empty: null },
    ]);
    const files = unzip(bytes);
    expect(Object.keys(files)).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/workbook.xml',
      'xl/_rels/workbook.xml.rels',
      'xl/styles.xml',
      'xl/worksheets/sheet1.xml',
    ]);
    const sheet = files['xl/worksheets/sheet1.xml'];
    expect(sheet).toContain(
      '<c r="A2" t="inlineStr"><is><t xml:space="preserve">A &amp; &lt;B&gt;</t></is></c>'
    );
    expect(sheet).toContain('<c r="B2"><v>12.5</v></c>');
    expect(sheet).toContain('<c r="C2" t="b"><v>1</v></c>');
    expect(sheet).not.toContain('D2');
    // End-of-central-directory record is present and counts every file.
    const dv = new DataView(bytes.buffer);
    expect(dv.getUint32(bytes.length - 22, true)).toBe(0x06054b50);
    expect(dv.getUint16(bytes.length - 12, true)).toBe(6);
  });
  it('stores CRCs that match the data', () => {
    const z = zipStore([{ name: 'a.txt', data: new TextEncoder().encode('hello') }]);
    expect(new DataView(z.buffer).getUint32(14, true)).toBe(0x3610a686); // crc32("hello")
  });
});

describe('bind variables', () => {
  const q =
    "SELECT Id FROM Account WHERE Id = :accId AND CreatedDate = LAST_N_DAYS:30 AND Name != ':notBind' AND Type IN :types -- :comment";
  it('finds binds outside strings, comments and date literals', () => {
    expect(bindNames(q)).toEqual(['accId', 'types']);
    expect(scanBinds(q).find(b => b.name === 'types').inList).toBe(true);
    expect(bindNames('SELECT Id FROM Event WHERE StartDateTime > 2026-01-01T10:30:00Z')).toEqual(
      []
    );
  });
  it('quotes values by type and builds IN lists', () => {
    expect(bindLiteral('Acme')).toBe("'Acme'");
    expect(bindLiteral("O'Neil")).toBe("'O\\'Neil'");
    expect(bindLiteral('42')).toBe('42');
    expect(bindLiteral('007')).toBe("'007'");
    expect(bindLiteral('2026-01-02')).toBe('2026-01-02');
    expect(bindLiteral('LAST_N_DAYS:7')).toBe('LAST_N_DAYS:7');
    expect(bindLiteral('a, b', { inList: true })).toBe("('a', 'b')");
  });
  it('substitutes every bind or reports what is missing', () => {
    expect(applyBinds(q, { accId: '001' }).missing).toEqual(['types']);
    const { soql } = applyBinds(q, { accId: '001', types: 'Customer,Partner' });
    expect(soql).toContain("Id = '001'");
    expect(soql).toContain("Type IN ('Customer', 'Partner')");
    expect(soql).toContain("':notBind'");
  });
});

describe('result diff', () => {
  const before = [
    { Id: '1', Name: 'A', Amount: 1 },
    { Id: '2', Name: 'B', Amount: 2 },
    { Id: '3', Name: 'C', Amount: 3 },
  ];
  const after = [
    { Id: '1', Name: 'A', Amount: 1 },
    { Id: '2', Name: 'B2', Amount: 2 },
    { Id: '4', Name: 'D', Amount: 4 },
  ];
  it('finds added, removed and changed rows by key', () => {
    const d = diffResults(before, after);
    expect(d.added.map(r => r.Id)).toEqual(['4']);
    expect(d.removed.map(r => r.Id)).toEqual(['3']);
    expect(d.changed).toEqual([
      { key: '2', cells: [{ column: 'Name', before: 'B', after: 'B2' }] },
    ]);
    expect(d.unchanged).toBe(1);
  });
  it('matches by another column across orgs', () => {
    const d = diffResults(before, [{ Id: 'x', Name: 'A', Amount: 9 }], {
      key: 'Name',
      ignore: ['Id'],
    });
    expect(d.changed[0].cells).toEqual([{ column: 'Amount', before: 1, after: 9 }]);
    expect(candidateKeys(before, after)).toEqual(['Id', 'Name', 'Amount']);
  });
});

describe('query builder', () => {
  it('round-trips simple queries', () => {
    const text =
      "SELECT Id, Name, Account.Name\nFROM Contact\nWHERE Email != null\n  AND Name LIKE 'A%'\n  AND AccountId IN ('001', '002')\nORDER BY Name DESC, CreatedDate\nLIMIT 50";
    const { model } = parseSoql(text);
    expect(model).toEqual({
      object: 'Contact',
      fields: ['Id', 'Name', 'Account.Name'],
      where: [
        { field: 'Email', op: '!=', value: 'null' },
        { field: 'Name', op: 'LIKE', value: "'A%'" },
        { field: 'AccountId', op: 'IN', value: "('001', '002')" },
      ],
      orderBy: [
        { field: 'Name', dir: 'DESC' },
        { field: 'CreatedDate', dir: 'ASC' },
      ],
      limit: 50,
    });
    expect(buildSoql(model)).toBe(text);
    expect(buildSoql(parseSoql(buildSoql(model)).model)).toBe(text);
  });
  it('keeps keywords inside strings and says why it cannot show a query', () => {
    expect(
      parseSoql("SELECT Id FROM Account WHERE Name = 'Smith AND Sons FROM x'").model.where
    ).toEqual([{ field: 'Name', op: '=', value: "'Smith AND Sons FROM x'" }]);
    expect(parseSoql('SELECT Id FROM Account WHERE A = 1 OR B = 2').reason).toBe('OR');
    expect(parseSoql('SELECT COUNT() FROM Account').reason).toMatch(/functions/);
    expect(parseSoql('SELECT Id, (SELECT Id FROM Contacts) FROM Account').reason).toMatch(
      /subqueries/
    );
    expect(parseSoql('SELECT Name FROM Account GROUP BY Name').reason).toBe('GROUP BY');
  });
  it('quotes filter values by field type', () => {
    expect(filterLiteral('Acme', { type: 'string' })).toBe("'Acme'");
    expect(filterLiteral('5', { type: 'currency' })).toBe('5');
    expect(filterLiteral('TODAY', { type: 'date' })).toBe('TODAY');
    expect(filterLiteral("'kept'", { type: 'string' })).toBe("'kept'");
  });
});

describe('query plans', () => {
  it('ranks plans by cost and explains the chosen one', () => {
    const { rows, advice } = summarizePlans([
      {
        leadingOperationType: 'TableScan',
        relativeCost: 2.1,
        cardinality: 9000,
        sobjectCardinality: 10000,
      },
      {
        leadingOperationType: 'Index',
        relativeCost: 0.2,
        cardinality: 10,
        sobjectCardinality: 10000,
        fields: ['Name'],
      },
    ]);
    expect(rows.map(r => [r.rank, r.operation, r.chosen])).toEqual([
      [1, 'Index', true],
      [2, 'TableScan', false],
    ]);
    expect(advice[0]).toMatch(/index on Name/);
    expect(advice[1]).toMatch(/about 10 of 10,000 rows \(0.1%\)/);
    expect(
      summarizePlans([{ leadingOperationType: 'TableScan', relativeCost: 3 }]).advice[0]
    ).toMatch(/scan/);
  });
});

describe('org ordering', () => {
  it('puts favorites first, then most recently used', () => {
    const list = [
      { label: 'b', lastUsedAt: 1 },
      { label: 'a', lastUsedAt: 5 },
      { label: 'z', favorite: true },
    ];
    expect(sortOrgs(list).map(o => o.label)).toEqual(['z', 'a', 'b']);
    expect(sortOrgs(list, 'name').map(o => o.label)).toEqual(['z', 'a', 'b']);
  });
});
