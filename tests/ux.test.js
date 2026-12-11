// UX: the fixed sidebar and its shortcuts, recents, covering tests, log sources and the
// import pre-flight counts.
import { describe, it, expect } from 'vitest';
import {
  NAV_ITEMS,
  NAV_IDS,
  ROUTE_IDS,
  paletteDestinations,
  resolveRoute,
  routeForDigit,
  routeTitle,
  sectionOf,
  shortcutMap,
} from '../src/app/navItems.js';
import {
  rememberLastLog,
  getLastLog,
  pushRecentRecord,
  getRecentRecords,
  recentQueries,
  recentOrgs,
} from '../src/lib/recents.js';
import { testsByNameFor } from '../src/lib/apexTests.js';
import { analyzeLog, classOf } from '../src/lib/logAnalyzer.js';

function memoryStore() {
  const m = new Map();
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k),
  };
}

describe('sidebar', () => {
  it('has nine sections, so every one has an Alt key', () => {
    expect(NAV_IDS).toEqual([
      'query',
      'import',
      'logs',
      'tests',
      'code',
      'metadata',
      'rest',
      'security',
      'orgs',
    ]);
    expect(shortcutMap()).toEqual({
      query: '1',
      import: '2',
      logs: '3',
      tests: '4',
      code: '5',
      metadata: '6',
      rest: '7',
      security: '8',
      orgs: '9',
      settings: '0',
    });
    expect(routeForDigit('4')).toBe('tests');
    expect(routeForDigit('0')).toBe('settings');
    expect(routeForDigit('x')).toBeNull();
  });

  it('keeps every old route, inside the section that now shows it', () => {
    for (const id of [
      'saved',
      'schema',
      'flows',
      'users',
      'limits',
      'events',
      'changes',
      'settings',
    ])
      expect(ROUTE_IDS).toContain(id);
    expect(sectionOf('saved').id).toBe('query');
    expect(sectionOf('schema').id).toBe('metadata');
    expect(sectionOf('flows').id).toBe('metadata');
    expect(sectionOf('users').id).toBe('security');
    expect(sectionOf('limits').id).toBe('orgs');
    expect(sectionOf('events')).toBeNull();
    expect(routeTitle('users')).toBe('Access');
    expect(routeTitle('changes')).toBe('Change log');
    expect(resolveRoute('access')).toBe('security');
  });

  it('⌘K reaches every route, and old names still find them', () => {
    const dest = paletteDestinations();
    for (const id of ROUTE_IDS) expect(dest.map(d => d.id)).toContain(id);
    const find = word =>
      dest.find(d => `${d.label} ${d.keywords || ''}`.toLowerCase().includes(word))?.id;
    expect(find('schema')).toBe('schema');
    expect(find('saved')).toBe('saved');
    expect(find('users')).toBe('users');
    expect(find('limits')).toBe('limits');
    expect(find('security')).toBe('security');
    // Views and rare routes are found by typing; the opening list stays short.
    const visible = dest.filter(d => !d.searchOnly).map(d => d.id);
    expect(visible).toEqual([...NAV_IDS, 'changes', 'settings']);
    expect(NAV_ITEMS.every(n => !n.views || n.views[0].id === n.id)).toBe(true);
  });
});

describe('recents', () => {
  it('remembers the last log per org', () => {
    const st = memoryStore();
    rememberLastLog('o1', { id: '07L1', label: 'API' }, st);
    expect(getLastLog('o1', st)).toMatchObject({ id: '07L1', label: 'API' });
    expect(getLastLog('o2', st)).toBeNull();
  });

  it('keeps recent records newest first, deduped, capped at eight', () => {
    const st = memoryStore();
    for (let i = 0; i < 10; i++) pushRecentRecord('o1', { id: `id${i}`, object: 'Account' }, st);
    pushRecentRecord('o1', { id: 'id3', object: 'Account' }, st);
    const recs = getRecentRecords('o1', st);
    expect(recs).toHaveLength(8);
    expect(recs[0].id).toBe('id3');
    expect(recs.filter(r => r.id === 'id3')).toHaveLength(1);
  });

  it('survives a broken store', () => {
    const st = memoryStore();
    st.setItem('dtk_recents_v1', '{nope');
    expect(getRecentRecords('o1', st)).toEqual([]);
  });

  it('lists distinct successful queries for one org, newest first', () => {
    const h = [
      { orgId: 'o1', soql: 'SELECT Id FROM A', ranAt: 1 },
      { orgId: 'o1', soql: 'SELECT  Id\nFROM A', ranAt: 3 },
      { orgId: 'o2', soql: 'SELECT Id FROM B', ranAt: 4 },
      { orgId: 'o1', soql: 'SELECT Id FROM C', ranAt: 2, success: false },
      { orgId: 'o1', soql: 'SELECT Id FROM D', ranAt: 5 },
    ];
    expect(recentQueries(h, 'o1').map(x => x.soql)).toEqual([
      'SELECT Id FROM D',
      'SELECT  Id\nFROM A',
    ]);
  });

  it('orders other orgs by last use', () => {
    const orgs = {
      a: { id: 'a', label: 'A', lastUsedAt: 1 },
      b: { id: 'b', label: 'B', lastUsedAt: 5 },
      c: { id: 'c', label: 'C' },
      d: { id: 'd', label: 'D', lastUsedAt: 9 },
    };
    expect(recentOrgs(orgs, 'd').map(o => o.id)).toEqual(['b', 'a', 'c']);
  });
});

describe('tests that cover a class', () => {
  const classes = [
    { id: '1', name: 'AccountServiceTest' },
    { id: '2', name: 'Test_AccountService' },
    { id: '3', name: 'AccountService_Tests' },
    { id: '4', name: 'AccountServiceHelperTest' },
    { id: '5', name: 'OtherTest' },
  ];
  it('matches the usual naming conventions only', () => {
    expect(testsByNameFor('AccountService', classes).map(c => c.id)).toEqual(['1', '2', '3']);
    expect(testsByNameFor('accountservice', classes)).toHaveLength(3);
    expect(testsByNameFor('', classes)).toEqual([]);
  });
});

describe('log sources', () => {
  it('finds the class or trigger from a timeline label', () => {
    expect(classOf('AccountService.loadAll()')).toBe('AccountService');
    expect(classOf('ns.Svc.run(Id)')).toBe('Svc');
    expect(classOf('AccountTrigger on Account trigger event BeforeInsert')).toBe('AccountTrigger');
    expect(classOf('System.debug(ANY)')).toBeNull();
    expect(classOf('execute_anonymous_apex')).toBeNull();
  });

  it('attaches the enclosing class to queries and errors', () => {
    const log = [
      '12:00:00.000 (1000000)|CODE_UNIT_STARTED|[EXTERNAL]|execute_anonymous_apex',
      '12:00:00.001 (2000000)|METHOD_ENTRY|[3]|01p000000000001|AccountService.loadAll()',
      '12:00:00.002 (3000000)|SOQL_EXECUTE_BEGIN|[12]|Aggregations:0|SELECT Id FROM Account',
      '12:00:00.003 (4000000)|SOQL_EXECUTE_END|[12]|Rows:3',
      '12:00:00.004 (5000000)|EXCEPTION_THROWN|[14]|System.NullPointerException',
      '12:00:00.005 (6000000)|METHOD_EXIT|[3]|AccountService.loadAll()',
      '12:00:00.006 (7000000)|CODE_UNIT_FINISHED|execute_anonymous_apex',
    ].join('\n');
    const a = analyzeLog(log);
    expect(a.soql[0]).toMatchObject({ source: 'AccountService', line: '12' });
    expect(a.errors[0]).toMatchObject({ source: 'AccountService', line: '14' });
  });
});

describe('recents cleanup', () => {
  it('forgets one org and clears everything on wipe', async () => {
    const { forgetOrgRecents, clearLocalRecents, LOCAL_KEYS } =
      await import('../src/lib/recents.js');
    const st = memoryStore();
    pushRecentRecord('o1', { id: 'a', object: 'Account' }, st);
    pushRecentRecord('o2', { id: 'b', object: 'Account' }, st);
    forgetOrgRecents('o1', st);
    expect(getRecentRecords('o1', st)).toEqual([]);
    expect(getRecentRecords('o2', st)).toHaveLength(1);
    st.setItem('dtk_release_v1', '{}');
    clearLocalRecents(st);
    for (const k of LOCAL_KEYS) expect(st.getItem(k)).toBeNull();
  });
});
