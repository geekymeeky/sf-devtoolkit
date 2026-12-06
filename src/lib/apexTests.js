// Apex test runner: find test classes and suites, run them asynchronously, follow the
// queue, and read results and code coverage (Tooling API).
//
// Running tests doesn't change org data (Salesforce rolls back test transactions), so
// these calls are allowed on read-only orgs. They still go through authedFetch.
import { authedFetch, dataPath } from './sfClient.js';

const tooling = async (org, sub, opts = {}) =>
  authedFetch(org, await dataPath(`/tooling${sub}`), { mutating: false, ...opts });
const tq = async (org, soql) => {
  let page = await tooling(org, `/query?q=${encodeURIComponent(soql)}`);
  let records = page.records || [];
  while (page.nextRecordsUrl) {
    page = await authedFetch(org, page.nextRecordsUrl);
    records = records.concat(page.records || []);
  }
  return records;
};
const idList = ids => ids.map(id => `'${String(id).replace(/[^a-zA-Z0-9]/g, '')}'`).join(',');

/** True if an Apex class body declares tests (@isTest or legacy testMethod). */
export function isTestClassBody(body) {
  const code = String(body || '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
  return /@isTest\b/i.test(code) || /\btestMethod\b/i.test(code);
}

/** Unmanaged test classes in the org, sorted by name. */
export async function listTestClasses(org) {
  const recs = await tq(
    org,
    'SELECT Id, Name, NamespacePrefix, Body FROM ApexClass WHERE NamespacePrefix = null ORDER BY Name'
  );
  return recs.filter(r => isTestClassBody(r.Body)).map(r => ({ id: r.Id, name: r.Name }));
}

/** Test suites with their member class ids. */
export async function listTestSuites(org) {
  const suites = await tq(
    org,
    'SELECT Id, TestSuiteName FROM ApexTestSuite ORDER BY TestSuiteName'
  );
  if (!suites.length) return [];
  const members = await tq(
    org,
    `SELECT ApexTestSuiteId, ApexClassId FROM TestSuiteMembership WHERE ApexTestSuiteId IN (${idList(suites.map(s => s.Id))})`
  );
  return suites.map(s => ({
    id: s.Id,
    name: s.TestSuiteName,
    classIds: members.filter(m => m.ApexTestSuiteId === s.Id).map(m => m.ApexClassId),
  }));
}

/**
 * Queue a run. Pass class ids, suite ids, or specific methods ({classId, methods}).
 * @returns {Promise<string>} the AsyncApexJob id
 */
export async function runTests(org, { classIds = [], suiteIds = [], tests = null }) {
  const body = tests
    ? { tests: tests.map(t => ({ classId: t.classId, testMethods: t.methods })) }
    : {
        ...(classIds.length ? { classids: classIds.join(',') } : {}),
        ...(suiteIds.length ? { suiteids: suiteIds.join(',') } : {}),
      };
  const res = await tooling(org, '/runTestsAsynchronous', { method: 'POST', body });
  return typeof res === 'string' ? res : res?.id || res;
}

/** Queue items (one per class) and finished method results for a run. */
export async function getRunStatus(org, jobId) {
  const safe = idList([jobId]);
  const [queue, results] = await Promise.all([
    tq(
      org,
      `SELECT Id, ApexClassId, ApexClass.Name, Status, ExtendedStatus FROM ApexTestQueueItem WHERE ParentJobId = ${safe}`
    ),
    tq(
      org,
      `SELECT Id, ApexClassId, ApexClass.Name, MethodName, Outcome, Message, StackTrace, RunTime FROM ApexTestResult WHERE AsyncApexJobId = ${safe} ORDER BY ApexClass.Name, MethodName`
    ),
  ]);
  return summarizeRun(queue, results);
}

const DONE = new Set(['Completed', 'Failed', 'Aborted']);

/** Pure: roll queue items and results up into progress and counts. */
export function summarizeRun(queue, results) {
  const outcomes = results.map(r => ({
    id: r.Id,
    classId: r.ApexClassId,
    className: r.ApexClass?.Name || '',
    method: r.MethodName,
    outcome: r.Outcome,
    message: r.Message || '',
    stackTrace: r.StackTrace || '',
    runTime: r.RunTime ?? null,
  }));
  const count = o => outcomes.filter(r => r.outcome === o).length;
  return {
    done: queue.length > 0 && queue.every(q => DONE.has(q.Status)),
    classesTotal: queue.length,
    classesDone: queue.filter(q => DONE.has(q.Status)).length,
    queue: queue.map(q => ({
      classId: q.ApexClassId,
      className: q.ApexClass?.Name || '',
      status: q.Status,
      detail: q.ExtendedStatus || '',
    })),
    results: outcomes,
    passed: count('Pass'),
    failed: count('Fail') + count('CompileFail'),
    skipped: count('Skip'),
  };
}

/** Abort a queued run. */
export async function abortRun(org, queueItemIds) {
  for (const id of queueItemIds) {
    await tooling(org, `/sobjects/ApexTestQueueItem/${id}`, {
      method: 'PATCH',
      body: { Status: 'Aborted' },
    }).catch(() => {});
  }
}

/** Org-wide coverage per class/trigger. */
export async function getCoverage(org, ids = null) {
  const where = ids?.length ? ` WHERE ApexClassOrTriggerId IN (${idList(ids)})` : '';
  const recs = await tq(
    org,
    `SELECT ApexClassOrTriggerId, ApexClassOrTrigger.Name, NumLinesCovered, NumLinesUncovered, Coverage FROM ApexCodeCoverageAggregate${where}`
  );
  return recs.map(coverageRow).sort((a, b) => a.name.localeCompare(b.name));
}

/** Pure: one coverage record with a percentage. */
export function coverageRow(r) {
  const covered = r.NumLinesCovered || 0;
  const uncovered = r.NumLinesUncovered || 0;
  const total = covered + uncovered;
  return {
    id: r.ApexClassOrTriggerId,
    name: r.ApexClassOrTrigger?.Name || r.ApexClassOrTriggerId,
    covered,
    uncovered,
    percent: total ? Math.round((covered / total) * 100) : null,
    coveredLines: r.Coverage?.coveredLines || [],
    uncoveredLines: r.Coverage?.uncoveredLines || [],
  };
}

/** Source of a class or trigger, for the coverage view. */
export async function getSource(org, id) {
  const sobject = String(id).startsWith('01q') ? 'ApexTrigger' : 'ApexClass';
  const recs = await tq(org, `SELECT Id, Name, Body FROM ${sobject} WHERE Id = ${idList([id])}`);
  return recs[0]?.Body || '';
}

/** Pure: results as a Markdown table for pasting into a PR or ticket. */
export function resultsToMarkdown(summary, { orgLabel = '' } = {}) {
  const lines = [
    `**Apex tests${orgLabel ? ` · ${orgLabel}` : ''}:** ${summary.passed} passed, ${summary.failed} failed${summary.skipped ? `, ${summary.skipped} skipped` : ''}`,
    '',
    '| Class | Method | Outcome | Time (ms) | Message |',
    '|---|---|---|---:|---|',
  ];
  const esc = s =>
    String(s ?? '')
      .replace(/\|/g, '\\|')
      .replace(/\s*\n\s*/g, ' ');
  for (const r of summary.results) {
    lines.push(
      `| ${esc(r.className)} | ${esc(r.method)} | ${r.outcome} | ${r.runTime ?? ''} | ${esc(r.message)} |`
    );
  }
  return lines.join('\n');
}

/** Pure: the failed methods grouped by class, ready for runTests({ tests }). */
export function failedTests(summary) {
  const byClass = new Map();
  for (const r of summary.results) {
    if (r.outcome !== 'Fail' && r.outcome !== 'CompileFail') continue;
    if (!byClass.has(r.classId)) byClass.set(r.classId, []);
    byClass.get(r.classId).push(r.method);
  }
  return [...byClass].map(([classId, methods]) => ({ classId, methods }));
}

/**
 * Test classes whose names follow the usual conventions for `className`:
 * FooTest, Foo_Test, FooTests, Foo_Tests, TestFoo, Test_Foo (case-insensitive).
 * @param {string} className
 * @param {{id: string, name: string}[]} testClasses
 */
export function testsByNameFor(className, testClasses) {
  const base = String(className || '').toLowerCase();
  if (!base) return [];
  const names = new Set(
    ['test', '_test', 'tests', '_tests'].map(s => base + s).concat(['test' + base, 'test_' + base])
  );
  return testClasses.filter(c => names.has(c.name.toLowerCase()));
}

/**
 * Test classes that cover `className`: from the last coverage data (ApexCodeCoverage)
 * plus the naming conventions. Each result says why it was picked.
 * @returns {Promise<{id: string, name: string, why: string}[]>}
 */
export async function findCoveringTests(org, className, testClasses) {
  const safe = String(className).replace(/[^A-Za-z0-9_]/g, '');
  let covered = [];
  try {
    const recs = await tq(
      org,
      `SELECT ApexTestClass.Name FROM ApexCodeCoverage WHERE ApexClassOrTrigger.Name = '${safe}'`
    );
    covered = [...new Set(recs.map(r => r.ApexTestClass?.Name).filter(Boolean))];
  } catch {
    /* no coverage data yet: fall back to names */
  }
  const out = new Map();
  for (const c of testClasses) {
    if (covered.includes(c.name)) out.set(c.id, { ...c, why: 'coverage' });
  }
  for (const c of testsByNameFor(safe, testClasses)) {
    if (!out.has(c.id)) out.set(c.id, { ...c, why: 'name' });
  }
  return [...out.values()];
}
