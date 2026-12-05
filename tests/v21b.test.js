// 2.1 features, part two: settings backup, code search index, limits.
import { describe, it, expect } from 'vitest';
import {
  collectBackup,
  encryptBackup,
  readBackup,
  planRestore,
  summarizeBackup,
} from '../src/lib/backup.js';
import {
  refreshIndex,
  searchCode,
  incrementalSoql,
  idsSoql,
  CODE_SOURCES,
} from '../src/lib/codeIndex.js';
import {
  summarizeLimits,
  limitLevel,
  pushSample,
  series,
  sparkPath,
  expiringCertificates,
} from '../src/lib/limits.js';

const LOCAL = {
  settings: { theme: 'light' },
  orgs: { o1: { id: 'o1', label: 'Prod', accessToken: 'SECRET' } },
  savedQueries: { q1: { id: 'q1', soql: 'SELECT Id FROM Account' } },
  importTemplates: [{ name: 'T1', object: 'Account' }],
  tokenVault: { v: 2, iv: 'x', ciphertext: 'y' },
  vaultMeta: { enabled: true, salt: 's' },
  restDraft_o1: {
    path: '/x',
    headers: [
      { key: 'Authorization', value: 'Bearer abc' },
      { key: 'Accept', value: 'json' },
    ],
  },
  restHistory: [
    {
      path: '/y',
      headers: [
        { key: 'Cookie', value: 'sid=1' },
        { key: 'X-Api-Key', value: 'k' },
      ],
    },
  ],
  biometricCred: { id: 'z' },
};

describe('backup', () => {
  it('collects data without secrets', () => {
    const b = collectBackup({ local: LOCAL, history: [{ id: 'h1' }], now: 0 });
    expect(b.format).toBe('sf-devtoolkit-backup');
    expect(b.data.orgs.o1.accessToken).toBeUndefined();
    expect(b.data.orgs.o1.label).toBe('Prod');
    expect(b.data.tokenVault).toBeUndefined();
    expect(b.data.biometricCred).toBeUndefined();
    expect(b.data.restDraft_o1.headers).toEqual([{ key: 'Accept', value: 'json' }]);
    expect(b.data.restHistory[0].headers).toEqual([]);
    expect(JSON.stringify(b)).not.toMatch(/Bearer abc|sid=1/);
    expect(b.data.history).toHaveLength(1);
  });

  it('includes the encrypted vault only when asked and the vault is on', () => {
    expect(collectBackup({ local: LOCAL, includeVault: true }).data.tokenVault).toBeDefined();
    const off = { ...LOCAL, vaultMeta: { enabled: false } };
    expect(collectBackup({ local: off, includeVault: true }).data.tokenVault).toBeUndefined();
  });

  it('round-trips through encryption and rejects a wrong passphrase', async () => {
    const plain = collectBackup({ local: LOCAL });
    const enc = await encryptBackup(plain, 'correct horse');
    expect(enc.data).toBeUndefined();
    const text = JSON.stringify(enc);
    await expect(readBackup(text)).rejects.toMatchObject({ code: 'NEEDS_PASSPHRASE' });
    await expect(readBackup(text, 'nope')).rejects.toMatchObject({ code: 'BAD_PASSPHRASE' });
    const back = await readBackup(text, 'correct horse');
    expect(back.data.savedQueries).toEqual(LOCAL.savedQueries);
  }, 30000);

  it('rejects foreign or newer files', async () => {
    await expect(readBackup('{}')).rejects.toThrow(/isn't a DevToolkit backup/);
    await expect(readBackup('nope')).rejects.toThrow(/not JSON/);
    await expect(
      readBackup(JSON.stringify({ format: 'sf-devtoolkit-backup', version: 99 }))
    ).rejects.toThrow(/newer/);
  });

  it('merges on restore and never replaces an existing vault', () => {
    const b = collectBackup({ local: LOCAL, includeVault: true });
    const current = {
      orgs: { o2: { id: 'o2' } },
      importTemplates: [{ name: 'T1', object: 'Old' }, { name: 'T2' }],
      tokenVault: { o2: { accessToken: 'a' } },
    };
    const plan = planRestore(current, b);
    expect(Object.keys(plan.set.orgs).sort()).toEqual(['o1', 'o2']);
    expect(plan.set.importTemplates.find(t => t.name === 'T1').object).toBe('Account');
    expect(plan.set.importTemplates).toHaveLength(2);
    expect(plan.set.tokenVault).toBeUndefined();
    expect(plan.skippedVault).toBe(true);
    const fresh = planRestore({}, b);
    expect(fresh.set.tokenVault).toEqual(LOCAL.tokenVault);
    expect(summarizeBackup(b)).toMatchObject({
      orgs: 1,
      savedQueries: 1,
      importTemplates: 1,
      vault: true,
    });
  });
});

describe('code index', () => {
  const classes = [
    {
      Id: 'c1',
      Name: 'AccountService',
      Body: 'public class AccountService {\n  void run() { insert acc; }\n}',
      LastModifiedDate: '2026-01-01T00:00:00.000+0000',
    },
    {
      Id: 'c2',
      Name: 'Util',
      Body: 'public class Util {\n  // insert nothing\n}',
      LastModifiedDate: '2026-01-01T00:00:00.000+0000',
    },
  ];
  const src = [CODE_SOURCES[0]];

  it('builds incrementally and drops deleted files', async () => {
    const seen = [];
    const first = await refreshIndex(null, {
      sources: src,
      now: new Date('2026-02-01T00:00:00Z'),
      query: async soql => (seen.push(soql), classes),
    });
    expect(first.items.map(i => i.path)).toEqual([
      'classes/AccountService.cls',
      'classes/Util.cls',
    ]);
    expect(first.indexedAt).toBe('2026-02-01T00:00:00Z');
    const second = await refreshIndex(first, {
      sources: src,
      query: async soql => {
        seen.push(soql);
        return /^SELECT Id FROM/.test(soql) ? [{ Id: 'c1' }] : [];
      },
    });
    expect(seen[1]).toContain('LastModifiedDate > 2026-02-01T00:00:00Z AND');
    expect(second.items.map(i => i.id)).toEqual(['c1']);
  });

  it('records errors per source instead of failing', async () => {
    const r = await refreshIndex(null, {
      sources: src,
      query: async () => {
        throw new Error('boom');
      },
    });
    expect(r.errors).toEqual([{ type: 'ApexClass', message: 'boom' }]);
  });

  it('rewrites queries', () => {
    expect(incrementalSoql('SELECT Id FROM X', 'T')).toBe(
      'SELECT Id FROM X WHERE LastModifiedDate > T'
    );
    expect(idsSoql('SELECT Id, Body FROM ApexClass WHERE A = 1')).toBe(
      'SELECT Id FROM ApexClass WHERE A = 1'
    );
  });

  it('searches with plain text, whole word, regex and type filters', async () => {
    const { items } = await refreshIndex(null, { sources: src, query: async () => classes });
    const plain = searchCode(items, 'INSERT');
    expect(plain.files).toBe(2);
    expect(plain.results[0].matches[0]).toMatchObject({ line: 2 });
    expect(searchCode(items, 'INSERT', { caseSensitive: true }).files).toBe(0);
    expect(searchCode(items, 'Account', { wholeWord: true }).files).toBe(0);
    expect(searchCode(items, 'insert\\s+acc', { regex: true }).files).toBe(1);
    expect(searchCode(items, '(', { regex: true }).error).toMatch(/Invalid pattern/);
    expect(searchCode(items, 'insert', { types: ['ApexTrigger'] }).files).toBe(0);
    const r = searchCode(items, 'class').results[0].matches[0].ranges[0];
    expect(r).toEqual([7, 12]);
  });
});

describe('limits', () => {
  const L = {
    DailyApiRequests: { Max: 1000, Remaining: 100 },
    DataStorageMB: { Max: 200, Remaining: 150 },
    Nothing: { Max: 0, Remaining: 0 },
  };
  it('sorts by usage and labels known limits', () => {
    const rows = summarizeLimits(L);
    expect(rows.map(r => r.name)).toEqual(['DailyApiRequests', 'DataStorageMB']);
    expect(rows[0]).toMatchObject({ used: 900, pct: 90, label: 'API requests (24 h)' });
    expect(limitLevel(90)).toBe('danger');
    expect(limitLevel(80)).toBe('warn');
    expect(limitLevel(10)).toBe('ok');
  });
  it('keeps a capped trend', () => {
    let s = [];
    for (let i = 0; i < 5; i++)
      s = pushSample(s, L, { now: i * 1000, max: 3, track: ['DailyApiRequests'] });
    expect(s).toHaveLength(3);
    expect(s[0].v).toEqual({ DailyApiRequests: 900 });
    const pts = series(s, 'DailyApiRequests');
    expect(sparkPath(pts, 100, 10, 1000)).toBe('M0.0,1.0 L50.0,1.0 L100.0,1.0');
    expect(sparkPath(pts.slice(0, 1))).toBe('');
  });
  it('finds certificates that expire soon', () => {
    const now = Date.parse('2026-01-01T00:00:00Z');
    const certs = [
      { DeveloperName: 'a', ExpirationDate: '2026-01-11T00:00:00Z' },
      { DeveloperName: 'b', ExpirationDate: '2027-01-01T00:00:00Z' },
      { DeveloperName: 'c', ExpirationDate: '2025-12-01T00:00:00Z' },
    ];
    expect(expiringCertificates(certs, { now }).map(c => [c.DeveloperName, c.daysLeft])).toEqual([
      ['c', -31],
      ['a', 10],
    ]);
  });
});

import { scanFlow, looksLikeRecordId } from '../src/lib/flowScan.js';
import {
  apiNameFromLabel,
  validateField,
  customFieldBody,
  fieldPermissionRecords,
} from '../src/lib/fieldCreator.js';
import {
  buildAccessMatrix,
  matrixRows,
  matrixSoql,
  missingPermission,
  permissionCounts,
} from '../src/lib/accessMatrix.js';
import { buildApexReviewRequest, parseReview } from '../src/lib/ai.js';
import { parseConnectResponse } from '../src/lib/cometd.js';

describe('flow scanner', () => {
  const meta = {
    start: { connector: { targetReference: 'Loop1' } },
    loops: [
      {
        name: 'Loop1',
        nextValueConnector: { targetReference: 'Get_Contact' },
        noMoreValuesConnector: { targetReference: 'Done' },
      },
    ],
    recordLookups: [{ name: 'Get_Contact', connector: { targetReference: 'Upd' } }],
    recordUpdates: [
      {
        name: 'Upd',
        connector: { targetReference: 'Loop1' },
        faultConnector: { targetReference: 'Err' },
      },
      { name: 'Done', filters: [{ value: { stringValue: '0015g00000AbCdEAAV' } }] },
    ],
    screens: [{ name: 'Err' }, { name: 'Orphan' }],
  };
  it('flags loops, fault paths, hard-coded Ids and orphans', () => {
    const f = scanFlow(meta);
    const rules = f.map(x => `${x.rule}:${x.element}`);
    expect(rules).toContain('query-in-loop:Get_Contact');
    expect(rules).toContain('dml-in-loop:Upd');
    expect(rules).not.toContain('dml-in-loop:Done');
    expect(rules).toContain('missing-fault-path:Done');
    expect(rules).not.toContain('missing-fault-path:Upd');
    expect(rules).toContain('hard-coded-id:Done');
    expect(rules).toContain('unreachable:Orphan');
    expect(f[0].severity).toBe('high');
  });
  it('recognises record Ids but not ordinary words', () => {
    expect(looksLikeRecordId('0015g00000AbCdE')).toBe(true);
    expect(looksLikeRecordId('AccountNameField')).toBe(false);
    expect(looksLikeRecordId('123456789012345')).toBe(false);
  });
});

describe('field creator', () => {
  it('derives API names', () => {
    expect(apiNameFromLabel('Customer Tier (Gold)')).toBe('Customer_Tier_Gold');
    expect(apiNameFromLabel('2nd Owner')).toBe('X2nd_Owner');
  });
  it('validates', () => {
    const base = { object: 'Account', label: 'Tier', name: 'Tier', type: 'Text', length: 80 };
    expect(validateField(base)).toEqual([]);
    expect(validateField({ ...base, name: 'bad__name' }).length).toBe(1);
    expect(validateField(base, ['Tier__c'])[0]).toMatch(/already exists/);
    expect(validateField({ ...base, length: 300 })[0]).toMatch(/Length/);
    expect(validateField({ ...base, type: 'Picklist', values: 'A\na' })[0]).toMatch(/unique/);
    expect(validateField({ ...base, type: 'Lookup' })).toHaveLength(2);
  });
  it('builds the Tooling body', () => {
    const b = customFieldBody({
      object: 'Account',
      label: 'Tier',
      name: 'Tier',
      type: 'Picklist',
      values: 'Gold\nSilver',
      required: true,
    });
    expect(b.FullName).toBe('Account.Tier__c');
    expect(b.Metadata.valueSet.valueSetDefinition.value.map(v => v.fullName)).toEqual([
      'Gold',
      'Silver',
    ]);
    expect(b.Metadata.required).toBe(true);
    const l = customFieldBody({
      object: 'Case',
      label: 'Asset',
      name: 'Asset2',
      type: 'Lookup',
      referenceTo: 'Asset',
      relationshipName: 'Assets2',
      required: true,
    });
    expect(l.Metadata.deleteConstraint).toBe('Restrict');
    expect(fieldPermissionRecords('Case.Asset2__c', ['0PS1'])[0]).toMatchObject({
      SobjectType: 'Case',
      PermissionsRead: true,
    });
  });
});

describe('access matrix', () => {
  const rows = [
    {
      AssigneeId: 'u1',
      Assignee: { Name: 'Bo', Username: 'bo@x', Profile: { Name: 'Admin' } },
      PermissionSet: {
        Name: 'X00',
        IsOwnedByProfile: true,
        PermissionsModifyAllData: true,
        PermissionsApiEnabled: true,
      },
    },
    {
      AssigneeId: 'u1',
      Assignee: { Name: 'Bo', Username: 'bo@x', Profile: { Name: 'Admin' } },
      PermissionSet: { Label: 'Api', IsOwnedByProfile: false, PermissionsApiEnabled: true },
    },
    {
      AssigneeId: 'u2',
      Assignee: { Name: 'Al', Username: 'al@x', Profile: { Name: 'Std' } },
      PermissionSet: { Name: 'X01', IsOwnedByProfile: true },
    },
  ];
  it('builds and flattens', () => {
    const m = buildAccessMatrix(rows, ['ModifyAllData', 'ApiEnabled']);
    expect(m.users.map(u => u.name)).toEqual(['Al', 'Bo']);
    const flat = matrixRows(m);
    expect(flat[1]).toMatchObject({
      ModifyAllData: 'Profile: Admin',
      ApiEnabled: 'Profile: Admin; Api',
      'Permission sets': 'Api',
    });
    expect(flat[0].ApiEnabled).toBe('');
    expect(permissionCounts(m)[0]).toEqual({ perm: 'ModifyAllData', users: 1 });
    expect(matrixSoql(['ViewSetup'])).toContain(
      'PermissionSet.PermissionsViewSetup FROM PermissionSetAssignment'
    );
    expect(missingPermission("No such column 'PermissionsModifyMetadata' on entity")).toBe(
      'ModifyMetadata'
    );
    expect(missingPermission("No such column 'Foo' on entity")).toBeNull();
  });
});

describe('AI review and PushTopic payloads', () => {
  it('redacts the source and parses findings', () => {
    const r = buildApexReviewRequest({ name: 'A', body: "String s = 'secret';" });
    expect(r.messages[0].content).not.toContain('secret');
    const parsed = parseReview(
      '```json\n{"summary":"ok","findings":[{"line":3,"severity":"low","rule":"r","message":"m"},{"line":1,"severity":"high","rule":"h","message":"m"}]}\n```'
    );
    expect(parsed.findings.map(f => f.severity)).toEqual(['high', 'low']);
    expect(parseReview('not json')).toBeNull();
  });
  it('maps PushTopic messages to the record', () => {
    const { events } = parseConnectResponse([
      {
        channel: '/topic/Acc',
        data: { event: { type: 'updated', replayId: 5 }, sobject: { Id: '001', Name: 'A' } },
      },
    ]);
    expect(events[0]).toMatchObject({
      replayId: 5,
      payload: { _event: 'updated', Id: '001', Name: 'A' },
    });
  });
});
