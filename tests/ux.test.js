// Persona UX (2.2): pinned shortcuts, recents, release checklist, covering tests, log
// sources and the import pre-flight counts.
import { describe, it, expect } from 'vitest';
import {
  DEFAULT_PINS,
  LEGACY_PINS,
  PRESETS,
  MAX_PINS,
  normalizePins,
  shortcutMap,
  sectionForDigit,
  togglePin,
  movePin,
} from '../src/lib/navPins.js';
import {
  rememberLastLog,
  getLastLog,
  pushRecentRecord,
  getRecentRecords,
  recentQueries,
  recentOrgs,
} from '../src/lib/recents.js';
import {
  RELEASE_STEPS,
  emptyRelease,
  loadRelease,
  saveRelease,
  setStepDone,
  nextStep,
} from '../src/lib/release.js';
import { testsByNameFor } from '../src/lib/apexTests.js';
import { analyzeLog, classOf } from '../src/lib/logAnalyzer.js';
import { NAV_IDS } from '../src/app/navItems.js';

function memoryStore() {
  const m = new Map();
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k),
  };
}

describe('navPins', () => {
  it('every preset and default pin is a real section, at most nine', () => {
    for (const pins of [DEFAULT_PINS, LEGACY_PINS, ...Object.values(PRESETS).map(p => p.pins)]) {
      expect(pins.length).toBeLessThanOrEqual(MAX_PINS);
      for (const id of pins) expect(NAV_IDS).toContain(id);
    }
  });

  it('legacy pins reproduce the old Alt map exactly', () => {
    const map = shortcutMap(LEGACY_PINS);
    expect(map).toMatchObject({
      query: '1',
      import: '2',
      saved: '3',
      rest: '4',
      logs: '5',
      metadata: '6',
      users: '7',
      orgs: '8',
      changes: '9',
      settings: '0',
    });
  });

  it('normalizes: unknown ids, duplicates and overflow are dropped; missing → defaults', () => {
    expect(normalizePins(undefined, NAV_IDS)).toEqual(DEFAULT_PINS);
    expect(normalizePins(['query', 'query', 'nope', 'logs'], NAV_IDS)).toEqual(['query', 'logs']);
    expect(normalizePins(NAV_IDS, NAV_IDS)).toHaveLength(MAX_PINS);
    expect(normalizePins([], NAV_IDS)).toEqual([]);
  });

  it('maps digits to pinned sections, 0 to settings', () => {
    const pins = ['security', 'query'];
    expect(sectionForDigit(pins, '1')).toBe('security');
    expect(sectionForDigit(pins, '2')).toBe('query');
    expect(sectionForDigit(pins, '3')).toBeNull();
    expect(sectionForDigit(pins, '0')).toBe('settings');
    expect(shortcutMap(pins)).toEqual({ security: '1', query: '2', settings: '0' });
    expect(shortcutMap(['settings'])).toEqual({ settings: '1' });
  });

  it('toggles and moves pins', () => {
    expect(togglePin(['a'], 'b')).toEqual(['a', 'b']);
    expect(togglePin(['a', 'b'], 'a')).toEqual(['b']);
    const full = Array.from({ length: MAX_PINS }, (_, i) => `s${i}`);
    expect(togglePin(full, 'extra')).toBe(full);
    expect(movePin(['a', 'b', 'c'], 'c', -1)).toEqual(['a', 'c', 'b']);
    expect(movePin(['a', 'b'], 'a', -1)).toEqual(['a', 'b']);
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

describe('release checklist', () => {
  it('tracks done steps and the next one', () => {
    let s = emptyRelease();
    expect(nextStep(s).id).toBe(RELEASE_STEPS[0].id);
    s = setStepDone(s, 'compare', true, 10);
    expect(s.done.compare).toBe(10);
    expect(nextStep(s).id).toBe('package');
    for (const step of RELEASE_STEPS) s = setStepDone(s, step.id, true);
    expect(nextStep(s)).toBeNull();
    s = setStepDone(s, 'tests', false);
    expect(nextStep(s).id).toBe('tests');
  });

  it('round-trips through storage and falls back on bad data', () => {
    const st = memoryStore();
    saveRelease({ ...emptyRelease(), sourceId: 'x', done: { compare: 1 } }, st);
    expect(loadRelease(st)).toMatchObject({ sourceId: 'x', done: { compare: 1 } });
    st.setItem('dtk_release_v1', 'garbage');
    expect(loadRelease(st).done).toEqual({});
  });

  it('every step links to a section', () => {
    for (const step of RELEASE_STEPS) expect(NAV_IDS).toContain(step.route[0]);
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
    const { forgetOrgRecents, clearLocalRecents, LOCAL_KEYS } = await import(
      '../src/lib/recents.js'
    );
    const st = memoryStore();
    pushRecentRecord('o1', { id: 'a', object: 'Account' }, st);
    pushRecentRecord('o2', { id: 'b', object: 'Account' }, st);
    forgetOrgRecents('o1', st);
    expect(getRecentRecords('o1', st)).toEqual([]);
    expect(getRecentRecords('o2', st)).toHaveLength(1);
    saveRelease(emptyRelease(), st);
    clearLocalRecents(st);
    for (const k of LOCAL_KEYS) expect(st.getItem(k)).toBeNull();
  });
});
