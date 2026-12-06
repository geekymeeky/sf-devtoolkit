// Analysis view for one Apex debug log: summary, errors, limits, flame chart,
// query hotspots (with repeated-query detection) and debug statements.
import React, { useMemo, useState, Suspense, lazy } from 'react';
import { analyzeLog, flameBars } from '../../../lib/logAnalyzer.js';
import { Icon } from '../../icons.jsx';
import { useAiEnabled } from '../../ai/aiSettings.js';
import { useApp } from '../../AppContext.jsx';
import { openInQuery } from '../query/shared.js';

const LogAiDialog = lazy(() =>
  import('../../ai/aiFeatures.jsx').then(m => ({ default: m.LogAiDialog }))
);

const KIND_COLOR = {
  unit: 'var(--text-faint)',
  method: '#5e6ad2',
  soql: '#d9822b',
  dml: '#d6457b',
  callout: '#2b9fd9',
  flow: '#3aa76d',
  validation: '#8a8f98',
};

function LimitBar({ name, used, max }) {
  const pct = max ? Math.min(100, Math.round((used / max) * 100)) : 0;
  const warn = pct >= 80;
  return (
    <div className="la-limit" title={`${used} of ${max}`}>
      <div className="la-limit-name">{name.replace(/^Number of |^Maximum /, '')}</div>
      <div className="la-limit-bar">
        <div
          className="la-limit-fill"
          style={{ width: `${pct}%`, background: warn ? 'var(--danger)' : 'var(--text-dim)' }}
        />
      </div>
      <div className={`la-limit-num ${warn ? 'warn' : ''}`}>
        {used.toLocaleString()} / {max.toLocaleString()}
      </div>
    </div>
  );
}

/** Next steps for a log row: edit the query, or open the class it ran in. */
function RowLinks({ query, source, line }) {
  const { navigate } = useApp();
  return (
    <span className="la-links">
      {query && (
        <button
          className="link-btn"
          title="Open this query in a new Query tab (binds become :variables)"
          onClick={() => openInQuery(query, navigate)}
        >
          Open in Query
        </button>
      )}
      {source && (
        <button
          className="link-btn"
          title={`Open ${source}${line ? ` at line ${line}` : ''} in Code search`}
          onClick={() => navigate('code', `open:${source}${line ? `:${line}` : ''}`)}
        >
          {source}
          {line ? `:${line}` : ''}
        </button>
      )}
    </span>
  );
}

export function LogAnalysis({ text, onJumpToLine, org }) {
  const a = useMemo(() => analyzeLog(text), [text]);
  const bars = useMemo(() => flameBars(a.timeline), [a]);
  const depth = bars.reduce((m, b) => Math.max(m, b.depth), 0) + 1;
  const [hover, setHover] = useState(null);
  const [debugFilter, setDebugFilter] = useState('');
  const aiEnabled = useAiEnabled();
  const [aiOpen, setAiOpen] = useState(false);
  const limitEntries = Object.entries(a.limits).sort(
    (x, y) => y[1].used / y[1].max - x[1].used / x[1].max
  );
  const debug = debugFilter
    ? a.debug.filter(d => d.message.toLowerCase().includes(debugFilter.toLowerCase()))
    : a.debug;

  return (
    <div className="log-analysis">
      {aiEnabled && (
        <div className="la-ai">
          <button className="btn btn-sm" onClick={() => setAiOpen(true)}>
            <Icon name="zap" size={13} /> Explain with AI
          </button>
        </div>
      )}
      {aiOpen && (
        <Suspense fallback={null}>
          <LogAiDialog org={org} analysis={a} onClose={() => setAiOpen(false)} />
        </Suspense>
      )}
      <div className="la-cards">
        <div className="la-card">
          <div className="la-card-num">{a.durationMs.toLocaleString()} ms</div>
          <div className="la-card-label">Duration</div>
        </div>
        <div className="la-card">
          <div className="la-card-num">{a.counts.soql}</div>
          <div className="la-card-label">SOQL queries</div>
        </div>
        <div className="la-card">
          <div className="la-card-num">{a.counts.dml}</div>
          <div className="la-card-label">DML statements</div>
        </div>
        <div className={`la-card ${a.counts.errors ? 'bad' : ''}`}>
          <div className="la-card-num">{a.counts.errors}</div>
          <div className="la-card-label">Errors</div>
        </div>
      </div>

      {a.errors.length > 0 && (
        <section>
          <h3>Errors</h3>
          {a.errors.map((e, i) => (
            <div key={i} className="la-row-line">
              <button className="la-row la-error" onClick={() => onJumpToLine?.(e.logLine)}>
                <span className="mono">{e.atMs} ms</span>
                <span>{e.message}</span>
                {e.line && <span className="la-meta">line {e.line}</span>}
              </button>
              <RowLinks source={e.source} line={e.line} />
            </div>
          ))}
        </section>
      )}

      {a.repeated.length > 0 && (
        <section>
          <h3>Repeated queries</h3>
          <p className="la-hint">
            The same query ran several times with different values: usually a query inside a loop.
            Collect the values and query once with <code>IN</code>.
          </p>
          {a.repeated.map((r, i) => (
            <div key={i} className="la-row-line">
              <div className="la-row">
                <span className="la-badge">×{r.count}</span>
                <span className="mono la-query">{r.query}</span>
                <span className="la-meta">
                  {r.totalMs} ms{r.lines.length ? ` · line ${r.lines.join(', ')}` : ''}
                </span>
              </div>
              <RowLinks
                source={a.soql.find(q => q.line === r.lines[0])?.source}
                line={r.lines[0]}
              />
            </div>
          ))}
        </section>
      )}

      {limitEntries.length > 0 && (
        <section>
          <h3>Governor limits</h3>
          <div className="la-limits">
            {limitEntries.map(([name, v]) => (
              <LimitBar key={name} name={name} {...v} />
            ))}
          </div>
        </section>
      )}

      {bars.length > 0 && (
        <section>
          <h3>Timeline</h3>
          <div className="la-legend">
            {Object.entries(KIND_COLOR)
              .filter(([k]) => bars.some(b => b.kind === k))
              .map(([k, c]) => (
                <span key={k}>
                  <i style={{ background: c }} /> {k}
                </span>
              ))}
          </div>
          <div className="la-flame" style={{ height: depth * 20 + 4 }}>
            {bars.map((b, i) => (
              <div
                key={i}
                className="la-bar"
                style={{
                  left: `${b.left * 100}%`,
                  width: `max(2px, ${b.width * 100}%)`,
                  top: b.depth * 20,
                  background: KIND_COLOR[b.kind] || 'var(--text-faint)',
                }}
                onMouseEnter={() => setHover(b)}
                onMouseLeave={() => setHover(null)}
                onClick={() => onJumpToLine?.(b.logLine)}
              >
                {b.width > 0.06 ? b.name : ''}
              </div>
            ))}
          </div>
          <div className="la-hover mono">
            {hover
              ? `${hover.kind} · ${hover.ms} ms · ${hover.name}`
              : 'Hover a bar for details; click to open it in the raw log.'}
          </div>
        </section>
      )}

      {a.soql.length > 0 && (
        <section>
          <h3>Slowest queries</h3>
          {a.soql.slice(0, 10).map((q, i) => (
            <div key={i} className="la-row-line">
              <button className="la-row" onClick={() => onJumpToLine?.(q.logLine)}>
                <span className="mono la-num">{q.ms} ms</span>
                <span className="mono la-query">{q.query}</span>
                <span className="la-meta">
                  {q.rows ?? '?'} rows{q.line ? ` · line ${q.line}` : ''}
                </span>
              </button>
              <RowLinks query={q.query} source={q.source} line={q.line} />
            </div>
          ))}
        </section>
      )}

      {a.debug.length > 0 && (
        <section>
          <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            Debug statements
            <input
              className="la-filter"
              placeholder="Filter…"
              value={debugFilter}
              onChange={e => setDebugFilter(e.target.value)}
            />
          </h3>
          {debug.slice(0, 500).map((d, i) => (
            <button key={i} className="la-row" onClick={() => onJumpToLine?.(d.logLine)}>
              <span className="mono la-num">{d.atMs} ms</span>
              <span className="mono la-debug">{d.message}</span>
              {d.line && <span className="la-meta">line {d.line}</span>}
            </button>
          ))}
        </section>
      )}

      {!a.counts.soql && !a.counts.dml && !a.counts.debug && !a.counts.errors && !bars.length && (
        <div className="empty-state">
          <Icon name="fileText" /> Nothing to analyze in this log.
        </div>
      )}
    </div>
  );
}
