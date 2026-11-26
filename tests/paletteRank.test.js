import { describe, it, expect } from 'vitest';
import { scoreText, rankItems, parseScope } from '../src/lib/paletteRank.js';
import { SETUP_PAGES } from '../src/lib/setupPages.js';

describe('scoreText', () => {
  it('orders exact > prefix > word start > initials > substring > subsequence', () => {
    const s = t => scoreText(t, 'perm');
    expect(scoreText('perm', 'perm')).toBe(100);
    expect(s('Permission Sets')).toBeGreaterThan(s('Custom Permissions'));
    expect(s('Custom Permissions')).toBeGreaterThan(s('superman'));
    expect(scoreText('Permission Set Groups', 'psg')).toBe(55);
    expect(scoreText('superman', 'perm')).toBeGreaterThan(0);
    expect(scoreText('Users', 'xyz')).toBe(0);
  });
  it('splits camelCase API names into words', () => {
    expect(scoreText('AccountService', 'serv')).toBe(60);
  });
});

describe('rankItems', () => {
  const items = [
    { kind: 'setup', label: 'Sharing Settings', keywords: 'owd' },
    { kind: 'object', label: 'Account', name: 'Account', sub: 'Records' },
    { kind: 'field', label: 'Account Name', name: 'Name' },
    { kind: 'recent', label: 'Acme Corp', sub: 'Recent Account' },
  ];
  it('requires every word to match and uses keywords', () => {
    expect(rankItems(items, 'owd').map(i => i.label)).toEqual(['Sharing Settings']);
    expect(rankItems(items, 'account name').map(i => i.label)).toEqual(['Account Name']);
  });
  it('shows recents first with no query', () => {
    expect(rankItems(items, '')[0].label).toBe('Acme Corp');
  });
  it('limits results', () => {
    expect(rankItems(SETUP_PAGES, 's', 5)).toHaveLength(5);
  });
});

describe('scopes and Setup pages', () => {
  it('parses scope prefixes', () => {
    expect(parseScope('f: tier')).toEqual({ scope: 'field', query: 'tier' });
    expect(parseScope('A:acc')).toEqual({ scope: 'apex', query: 'acc' });
    expect(parseScope('flows')).toEqual({ scope: null, query: 'flows' });
  });
  it('has well-formed, unique Setup paths', () => {
    expect(SETUP_PAGES.length).toBeGreaterThan(100);
    expect(new Set(SETUP_PAGES.map(p => p.label)).size).toBe(SETUP_PAGES.length);
    for (const p of SETUP_PAGES) expect(p.path).toMatch(/^\/lightning\/setup\/[A-Za-z0-9]+\/home$/);
  });
});
