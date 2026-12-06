// Apex test runner: pick classes or suites, run asynchronously, watch results arrive,
// re-run failures, and inspect code coverage line by line.
import React, { useEffect, useMemo, useRef, useState, Suspense, lazy } from 'react';
import { useApp } from '../AppContext.jsx';
import { Icon } from '../icons.jsx';
import * as tests from '../../lib/apexTests.js';
import { highlightApex } from '../editor/highlight.js';
import { useAiEnabled } from '../ai/aiSettings.js';
import { EmptyState } from '../EmptyState.jsx';

const ApexTestAiDialog = lazy(() =>
  import('../ai/aiFeatures.jsx').then(m => ({ default: m.ApexTestAiDialog }))
);

const POLL_MS = 2500;

function CoverageSource({ source, coveredLines, uncoveredLines }) {
  const covered = new Set(coveredLines);
  const uncovered = new Set(uncoveredLines);
  // Highlight the whole file once (strings and comments can span lines), then split.
  const html = useMemo(() => highlightApex(source).split('\n'), [source]);
  return (
    <div className="cov-source mono" role="table" aria-label="Source with coverage">
      {html.map((line, i) => {
        const n = i + 1;
        const cls = uncovered.has(n) ? 'miss' : covered.has(n) ? 'hit' : '';
        return (
          <div key={n} className={`cov-line ${cls}`} role="row">
            <span className="cov-n" role="cell">
              {n}
            </span>
            <span
              className="cov-code"
              role="cell"
              dangerouslySetInnerHTML={{ __html: line || ' ' }}
            />
          </div>
        );
      })}
    </div>
  );
}

export function TestsPanel({ param }) {
  const { getActiveOrg, toast, navigate } = useApp();
  const [org, setOrg] = useState(null);
  const [classes, setClasses] = useState([]);
  const [suites, setSuites] = useState([]);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState(new Set());
  const [run, setRun] = useState(null); // { jobId, summary, startedAt }
  const [view, setView] = useState('results'); // results | coverage
  const [coverage, setCoverage] = useState(null);
  const [coverageFilter, setCoverageFilter] = useState('');
  const [source, setSource] = useState(null); // { row, body }
  const [expanded, setExpanded] = useState(null);
  const pollRef = useRef(null);
  const aiEnabled = useAiEnabled();
  const [aiOpen, setAiOpen] = useState(false);
  // #/tests/covers:<Class> from Code search: preselect the tests that cover that class.
  const coversClass = /^covers:([A-Za-z_]\w*)$/.exec(param || '')?.[1] || null;
  const [coverNote, setCoverNote] = useState(null);

  useEffect(() => {
    getActiveOrg().then(async o => {
      setOrg(o);
      if (!o) return;
      const list = await load(o);
      if (coversClass && list) {
        const found = await tests.findCoveringTests(o, coversClass, list);
        setSelected(new Set(found.map(f => f.id)));
        setCoverNote({ name: coversClass, found });
      }
    });
    return () => clearTimeout(pollRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const load = async (o = org) => {
    setLoading(true);
    try {
      const [c, s] = await Promise.all([
        tests.listTestClasses(o),
        tests.listTestSuites(o).catch(() => []),
      ]);
      setClasses(c);
      setSuites(s);
      return c;
    } catch (e) {
      toast(`Couldn't load test classes: ${e.message}`, 'error');
    } finally {
      setLoading(false);
    }
  };

  const poll = async jobId => {
    try {
      const summary = await tests.getRunStatus(org, jobId);
      setRun(r => (r?.jobId === jobId ? { ...r, summary } : r));
      if (!summary.done) {
        pollRef.current = setTimeout(() => poll(jobId), POLL_MS);
      } else {
        toast(
          `Tests finished: ${summary.passed} passed, ${summary.failed} failed.`,
          summary.failed ? 'warning' : 'success'
        );
        if (view === 'coverage') loadCoverage();
      }
    } catch (e) {
      toast(`Lost track of the run: ${e.message}`, 'error');
    }
  };

  const start = async spec => {
    clearTimeout(pollRef.current);
    try {
      const jobId = await tests.runTests(org, spec);
      setRun({ jobId, summary: null, startedAt: Date.now() });
      setView('results');
      setExpanded(null);
      pollRef.current = setTimeout(() => poll(jobId), 800);
    } catch (e) {
      toast(`Couldn't start the run: ${e.message}`, 'error');
    }
  };

  const loadCoverage = async () => {
    try {
      setCoverage(await tests.getCoverage(org));
    } catch (e) {
      toast(`Couldn't load coverage: ${e.message}`, 'error');
    }
  };

  const openSource = async row => {
    try {
      setSource({ row, body: await tests.getSource(org, row.id) });
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const toggle = id =>
    setSelected(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });

  if (!org)
    return (
      <div className="empty-state">
        <h3>No org connected</h3>
        <p>Connect an org to run its Apex tests.</p>
        <button className="btn btn-primary" onClick={() => navigate('orgs')}>
          Connect an org
        </button>
      </div>
    );

  const q = filter.toLowerCase();
  const visible = classes.filter(c => c.name.toLowerCase().includes(q));
  const summary = run?.summary;
  const failed = summary ? tests.failedTests(summary) : [];
  const ordered = summary
    ? [...summary.results].sort((a, b) => (a.outcome === 'Pass') - (b.outcome === 'Pass'))
    : [];
  const covRows = (coverage || []).filter(r =>
    r.name.toLowerCase().includes(coverageFilter.toLowerCase())
  );
  const orgCov = (() => {
    if (!coverage?.length) return null;
    const c = coverage.reduce((n, r) => n + r.covered, 0);
    const t = coverage.reduce((n, r) => n + r.covered + r.uncovered, 0);
    return t ? Math.round((c / t) * 100) : null;
  })();

  return (
    <div className="tests-panel">
      <aside className="tests-side" aria-label="Test classes">
        <div className="tests-side-head">
          <input
            className="input"
            placeholder="Filter test classes…"
            aria-label="Filter test classes"
            value={filter}
            onChange={e => setFilter(e.target.value)}
          />
          <button
            className="icon-btn"
            onClick={() => load()}
            title="Reload test classes"
            aria-label="Reload test classes"
          >
            <Icon name="refresh" size={14} />
          </button>
        </div>
        <label className="tests-all">
          <input
            type="checkbox"
            checked={visible.length > 0 && visible.every(c => selected.has(c.id))}
            onChange={e =>
              setSelected(prev => {
                const next = new Set(prev);
                visible.forEach(c => (e.target.checked ? next.add(c.id) : next.delete(c.id)));
                return next;
              })
            }
          />
          {loading ? 'Loading…' : `${classes.length} test classes`}
        </label>
        <div className="tests-list">
          {visible.map(c => (
            <label key={c.id} className="tests-item">
              <input type="checkbox" checked={selected.has(c.id)} onChange={() => toggle(c.id)} />
              <span>{c.name}</span>
            </label>
          ))}
          {!loading && classes.length === 0 && (
            <div className="tests-empty">No test classes found.</div>
          )}
        </div>
        {suites.length > 0 && (
          <div className="tests-suites">
            <div className="nav-section">Suites</div>
            {suites.map(s => (
              <button
                key={s.id}
                className="tests-suite"
                onClick={() => start({ suiteIds: [s.id] })}
              >
                <Icon name="play" size={12} /> {s.name}
                <span className="tests-count">{s.classIds.length}</span>
              </button>
            ))}
          </div>
        )}
      </aside>

      <section className="tests-main">
        <div className="tests-toolbar">
          <button
            className="btn btn-primary"
            disabled={!selected.size || (run && summary && !summary.done) || (run && !summary)}
            onClick={() => start({ classIds: [...selected] })}
          >
            <Icon name="play" size={13} /> Run {selected.size || ''} selected
          </button>
          <button
            className="btn"
            disabled={!failed.length || !summary?.done}
            onClick={() => start({ tests: failed })}
          >
            Re-run failed ({failed.reduce((n, f) => n + f.methods.length, 0)})
          </button>
          <button
            className="btn btn-ghost"
            disabled={!summary?.results.length}
            onClick={async () => {
              await navigator.clipboard.writeText(
                tests.resultsToMarkdown(summary, { orgLabel: org.label })
              );
              toast('Results copied as Markdown.', 'success');
            }}
          >
            <Icon name="copy" size={13} /> Copy as Markdown
          </button>
          <div
            className="segmented"
            role="tablist"
            aria-label="View"
            style={{ marginLeft: 'auto' }}
          >
            <button
              role="tab"
              aria-selected={view === 'results'}
              className={view === 'results' ? 'on' : ''}
              onClick={() => setView('results')}
            >
              Results
            </button>
            <button
              role="tab"
              aria-selected={view === 'coverage'}
              className={view === 'coverage' ? 'on' : ''}
              onClick={() => {
                setView('coverage');
                if (!coverage) loadCoverage();
              }}
            >
              Coverage
            </button>
          </div>
        </div>

        {view === 'results' && (
          <div className="tests-results">
            {coverNote && !run && (
              <div className="tests-cover-note" role="status">
                {coverNote.found.length ? (
                  <>
                    Selected {coverNote.found.length} test class
                    {coverNote.found.length === 1 ? '' : 'es'} that cover{' '}
                    <strong className="mono">{coverNote.name}</strong>:{' '}
                    {coverNote.found
                      .map(f => `${f.name} (${f.why === 'coverage' ? 'coverage data' : 'name'})`)
                      .join(', ')}
                    .
                  </>
                ) : (
                  <>
                    No test class covers <strong className="mono">{coverNote.name}</strong> by
                    coverage data or by name (like {coverNote.name}Test). Pick tests on the left.
                  </>
                )}
              </div>
            )}
            {!run && !coverNote && (
              <EmptyState icon="flask" title="Run tests and see results here">
                Pick test classes on the left (or a suite), then Run. Failures show their stack
                trace; Coverage shows uncovered lines. From Code search, "Run tests that cover this"
                picks the right classes for you.
              </EmptyState>
            )}
            {run && (
              <div className="tests-progress" aria-live="polite">
                {!summary
                  ? 'Queued…'
                  : summary.done
                    ? `Done in ${Math.round((Date.now() - run.startedAt) / 1000)} s`
                    : `Running: ${summary.classesDone} of ${summary.classesTotal} classes`}
                {summary && (
                  <span className="tests-counts">
                    <span className="ok">{summary.passed} passed</span>
                    <span className="bad">{summary.failed} failed</span>
                    {summary.skipped > 0 && <span>{summary.skipped} skipped</span>}
                  </span>
                )}
                {summary && !summary.done && (
                  <div className="tests-bar">
                    <span
                      style={{
                        width: `${(summary.classesDone / Math.max(1, summary.classesTotal)) * 100}%`,
                      }}
                    />
                  </div>
                )}
              </div>
            )}
            {ordered.length > 0 && (
              <table className="table tests-table">
                <thead>
                  <tr>
                    <th>Outcome</th>
                    <th>Class</th>
                    <th>Method</th>
                    <th style={{ textAlign: 'right' }}>ms</th>
                  </tr>
                </thead>
                <tbody>
                  {ordered.map(r => (
                    <React.Fragment key={r.id}>
                      <tr
                        className={r.outcome === 'Pass' ? '' : 'fail'}
                        onClick={() => r.message && setExpanded(expanded === r.id ? null : r.id)}
                        style={{ cursor: r.message ? 'pointer' : 'default' }}
                      >
                        <td>
                          <span className={`outcome ${r.outcome.toLowerCase()}`}>{r.outcome}</span>
                        </td>
                        <td>{r.className}</td>
                        <td className="mono">{r.method}</td>
                        <td style={{ textAlign: 'right' }}>{r.runTime ?? ''}</td>
                      </tr>
                      {expanded === r.id && (
                        <tr className="tests-detail">
                          <td colSpan={4}>
                            <div className="tests-msg">{r.message}</div>
                            {r.stackTrace && <pre className="mono">{r.stackTrace}</pre>}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {view === 'coverage' && !source && (
          <div className="tests-results">
            <div className="tests-toolbar" style={{ padding: 0, border: 0 }}>
              <input
                className="input"
                placeholder="Filter classes and triggers…"
                aria-label="Filter coverage"
                value={coverageFilter}
                onChange={e => setCoverageFilter(e.target.value)}
              />
              <button className="btn btn-ghost" onClick={loadCoverage}>
                <Icon name="refresh" size={13} /> Refresh
              </button>
              {orgCov !== null && <span className="tests-orgcov">Overall {orgCov}%</span>}
            </div>
            {!coverage ? (
              <div className="tests-empty">Loading coverage…</div>
            ) : covRows.length === 0 ? (
              <div className="tests-empty">No coverage yet. Run tests first.</div>
            ) : (
              <table className="table tests-table">
                <thead>
                  <tr>
                    <th>Class or trigger</th>
                    <th style={{ width: '45%' }}>Coverage</th>
                    <th style={{ textAlign: 'right' }}>Lines</th>
                  </tr>
                </thead>
                <tbody>
                  {covRows.map(r => (
                    <tr key={r.id} onClick={() => openSource(r)} style={{ cursor: 'pointer' }}>
                      <td>{r.name}</td>
                      <td>
                        <div
                          className={`cov-bar ${r.percent !== null && r.percent < 75 ? 'low' : ''}`}
                        >
                          <span style={{ width: `${r.percent || 0}%` }} />
                        </div>
                        <span className="cov-pct">
                          {r.percent === null ? '—' : `${r.percent}%`}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        {r.covered}/{r.covered + r.uncovered}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {view === 'coverage' && source && (
          <div className="tests-results">
            <div className="tests-toolbar" style={{ padding: 0, border: 0 }}>
              <button className="btn btn-ghost" onClick={() => setSource(null)}>
                <Icon name="chevronRight" size={13} style={{ transform: 'rotate(180deg)' }} /> All
                classes
              </button>
              <strong>{source.row.name}</strong>
              {aiEnabled && source.row.name && (
                <button className="btn btn-sm" onClick={() => setAiOpen(true)}>
                  <Icon name="zap" size={13} /> Write a test with AI
                </button>
              )}
              <span className="tests-orgcov">
                {source.row.percent ?? '—'}% · {source.row.uncovered} uncovered lines
              </span>
            </div>
            {aiOpen && (
              <Suspense fallback={null}>
                <ApexTestAiDialog
                  org={org}
                  className={source.row.name}
                  body={source.body}
                  uncoveredLines={source.row.uncoveredLines}
                  onClose={() => setAiOpen(false)}
                />
              </Suspense>
            )}
            <CoverageSource
              source={source.body}
              coveredLines={source.row.coveredLines}
              uncoveredLines={source.row.uncoveredLines}
            />
          </div>
        )}
      </section>
    </div>
  );
}
