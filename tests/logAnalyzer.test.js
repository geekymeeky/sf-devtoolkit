import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { analyzeLog, flameBars } from '../src/lib/logAnalyzer.js';

const log = readFileSync(new URL('./fixtures/sample.log', import.meta.url), 'utf8');

describe('analyzeLog', () => {
  const a = analyzeLog(log);
  it('measures duration and counts', () => {
    expect(a.durationMs).toBe(31);
    expect(a.counts).toEqual({ soql: 2, dml: 1, debug: 1, errors: 2 });
  });
  it('builds a nested timeline', () => {
    const unit = a.timeline.children[0];
    expect(unit).toMatchObject({ kind: 'unit', name: 'execute_anonymous_apex' });
    const method = unit.children[0];
    expect(method).toMatchObject({ kind: 'method', name: 'AccountService.loadAll()' });
    expect(method.children.map(c => c.kind)).toEqual(['soql', 'soql', 'dml']);
  });
  it('ranks queries and detects repeats with bind values ignored', () => {
    expect(a.soql[0]).toMatchObject({ ms: 3, rows: 7, line: '5' });
    expect(a.repeated).toEqual([
      {
        query: 'SELECT Id FROM Contact WHERE AccountId = ?',
        count: 2,
        totalMs: 5,
        rows: 10,
        lines: ['5'],
      },
    ]);
  });
  it('collects DML, multi-line debug, errors and limits', () => {
    expect(a.dml[0]).toMatchObject({ op: 'Op:Update Type:Contact Rows:10', ms: 10 });
    expect(a.debug[0].message).toBe('loaded 10 contacts\nsecond line of the debug message');
    expect(a.errors[0]).toMatchObject({ event: 'EXCEPTION_THROWN', line: '12' });
    expect(a.errors[1]).toMatchObject({ event: 'FATAL_ERROR', line: null });
    expect(a.errors[1].message).toMatch(/^System.NullPointerException/);
    expect(a.limits['Number of SOQL queries']).toEqual({ used: 2, max: 100 });
    expect(a.limits['Maximum CPU time']).toEqual({ used: 18, max: 10000 });
  });
  it('tolerates truncated logs', () => {
    const cut = log.split('\n').slice(0, 6).join('\n');
    const b = analyzeLog(cut);
    expect(b.timeline.children[0].end).toBeGreaterThan(0);
    expect(analyzeLog('').counts.soql).toBe(0);
  });
  it('produces flame bars with positions as fractions', () => {
    const bars = flameBars(a.timeline);
    expect(bars[0]).toMatchObject({ kind: 'unit', depth: 0 });
    expect(bars.every(b => b.left >= 0 && b.left + b.width <= 1.0001)).toBe(true);
  });
});
