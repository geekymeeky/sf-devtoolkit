import { describe, it, expect } from 'vitest';
import { isTestClassBody, summarizeRun, coverageRow, resultsToMarkdown, failedTests } from '../src/lib/apexTests.js';

describe('apex tests helpers', () => {
  it('detects test classes, ignoring comments', () => {
    expect(isTestClassBody('@isTest private class T {}')).toBe(true);
    expect(isTestClassBody('public class T { static testMethod void x() {} }')).toBe(true);
    expect(isTestClassBody('public class S { // @isTest\n /* @isTest */ }')).toBe(false);
  });

  const queue = [
    { ApexClassId: 'c1', ApexClass: { Name: 'A' }, Status: 'Completed' },
    { ApexClassId: 'c2', ApexClass: { Name: 'B' }, Status: 'Processing' },
  ];
  const results = [
    { Id: 'r1', ApexClassId: 'c1', ApexClass: { Name: 'A' }, MethodName: 'm1', Outcome: 'Pass', RunTime: 5 },
    { Id: 'r2', ApexClassId: 'c1', ApexClass: { Name: 'A' }, MethodName: 'm2', Outcome: 'Fail', Message: 'a | b\nc', RunTime: 9 },
    { Id: 'r3', ApexClassId: 'c2', ApexClass: { Name: 'B' }, MethodName: 'm3', Outcome: 'CompileFail' },
  ];

  it('summarizes progress and outcomes', () => {
    const s = summarizeRun(queue, results);
    expect(s).toMatchObject({ done: false, classesTotal: 2, classesDone: 1, passed: 1, failed: 2, skipped: 0 });
    expect(summarizeRun([{ ...queue[0] }], []).done).toBe(true);
    expect(summarizeRun([], []).done).toBe(false);
  });

  it('groups failures for a re-run', () => {
    expect(failedTests(summarizeRun(queue, results))).toEqual([
      { classId: 'c1', methods: ['m2'] },
      { classId: 'c2', methods: ['m3'] },
    ]);
  });

  it('formats Markdown with escaped pipes and newlines', () => {
    const md = resultsToMarkdown(summarizeRun(queue, results), { orgLabel: 'Dev' });
    expect(md).toContain('**Apex tests · Dev:** 1 passed, 2 failed');
    expect(md).toContain('| A | m2 | Fail | 9 | a \\| b c |');
  });

  it('computes coverage percentages', () => {
    expect(coverageRow({ ApexClassOrTriggerId: 'x', ApexClassOrTrigger: { Name: 'X' }, NumLinesCovered: 3, NumLinesUncovered: 1 })).toMatchObject({ name: 'X', percent: 75 });
    expect(coverageRow({ ApexClassOrTriggerId: 'y', NumLinesCovered: 0, NumLinesUncovered: 0 }).percent).toBeNull();
  });
});
