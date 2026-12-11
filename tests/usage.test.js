import { describe, it, expect, beforeEach } from 'vitest';
import {
  addUse,
  usageSummary,
  USAGE_IDS,
  USAGE_KEY,
  countUse,
  getUsage,
  clearUsage,
} from '../src/lib/usage.js';
import { ROUTE_IDS } from '../src/app/navItems.js';

describe('local usage summary', () => {
  it('counts only ids on the allowlist', () => {
    let s = null;
    s = addUse(s, 'section:query');
    s = addUse(s, 'section:query');
    s = addUse(s, 'palette:recent-query');
    s = addUse(s, 'palette:Switch to Acme Production');
    s = addUse(s, 'SELECT Id FROM Account');
    s = addUse(s, 'page:0015g00000AbCdE');
    expect(s.counts).toEqual({ 'section:query': 2, 'palette:recent-query': 1 });
    expect(s.since).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('every section is countable', () => {
    for (const id of ROUTE_IDS) expect(USAGE_IDS.has(`section:${id}`)).toBe(true);
  });

  it('the summary never shows anything outside the allowlist, even from tampered storage', () => {
    const text = usageSummary(
      {
        since: '2026-12-11',
        counts: {
          'section:query': 5,
          'page:search': 2,
          'palette:Switch to Acme Production': 9,
          'dev@acme.com': 3,
          'section:logs': 'lots',
        },
      },
      '2.3.0'
    );
    expect(text).toContain('SF DevToolkit 2.3.0 usage summary');
    expect(text).toContain('since 2026-12-11');
    expect(text).toMatch(/Sections opened\n {2}query +5/);
    expect(text).toMatch(/On Salesforce pages\n {2}search +2/);
    expect(text).not.toMatch(/Acme|acme|lots|logs/);
  });

  it('says so when nothing is counted', () => {
    expect(usageSummary(null, '2.3.0')).toContain('Nothing counted yet.');
  });

  describe('storage', () => {
    let store;
    beforeEach(() => {
      store = {};
      globalThis.chrome = {
        storage: {
          local: {
            get: (keys, cb) =>
              cb(Object.fromEntries(keys.filter(k => k in store).map(k => [k, store[k]]))),
            set: (obj, cb) => {
              Object.assign(store, JSON.parse(JSON.stringify(obj)));
              cb?.();
            },
            remove: (keys, cb) => {
              for (const k of keys) delete store[k];
              cb?.();
            },
          },
        },
      };
    });

    it('counts concurrent uses without losing any, and clears', async () => {
      await Promise.all([countUse('section:logs'), countUse('section:logs'), countUse('nope')]);
      expect(store[USAGE_KEY].counts).toEqual({ 'section:logs': 2 });
      expect((await getUsage()).counts['section:logs']).toBe(2);
      await clearUsage();
      expect(await getUsage()).toBeNull();
    });
  });
});
