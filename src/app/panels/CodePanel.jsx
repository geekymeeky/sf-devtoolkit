// Code search: search every Apex class, trigger, Visualforce page, Aura and LWC file in
// the org. Sources are indexed once into IndexedDB and refreshed by LastModifiedDate.
import React, { lazy, Suspense, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { useApp } from '../AppContext.jsx';
import { Icon } from '../icons.jsx';
import * as sfClient from '../../lib/sfClient.js';
import * as db from '../../lib/db.js';
import { findReferences } from '../../lib/metadataApi.js';
import { CODE_SOURCES, refreshIndex, searchCode } from '../../lib/codeIndex.js';
import { useAiEnabled } from '../ai/aiSettings.js';
import { EmptyState } from '../EmptyState.jsx';

const ApexReviewAiDialog = lazy(() =>
  import('../ai/aiFeatures.jsx').then(m => ({ default: m.ApexReviewAiDialog }))
);

const WHERE_USED = new Set(['ApexClass', 'ApexTrigger', 'ApexPage', 'ApexComponent']);

function Highlight({ text, ranges }) {
  const out = [];
  let at = 0;
  ranges.forEach(([s, e], i) => {
    if (s > at) out.push(text.slice(at, s));
    out.push(<mark key={i}>{text.slice(s, e)}</mark>);
    at = e;
  });
  out.push(text.slice(at));
  return <>{out}</>;
}

/** "open:AccountService:42" from a log row -> { name, line } */
function parseOpen(param) {
  const m = /^open:([A-Za-z_]\w*)(?::(\d+))?$/.exec(param || '');
  return m ? { name: m[1], line: m[2] ? Number(m[2]) : 1 } : null;
}

export function CodePanel({ param }) {
  const { getActiveOrg, toast, navigate } = useApp();
  const [org, setOrg] = useState(null);
  const [index, setIndex] = useState(undefined); // undefined = loading, null = none yet
  const [progress, setProgress] = useState('');
  const [q, setQ] = useState('');
  const [regex, setRegex] = useState(false);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [types, setTypes] = useState([]);
  const [open, setOpen] = useState(null); // { item, line }
  const [refs, setRefs] = useState(null);
  const deferredQ = useDeferredValue(q);
  const wanted = parseOpen(param);
  const aiEnabled = useAiEnabled();
  const [review, setReview] = useState(null);

  useEffect(() => {
    getActiveOrg().then(async o => {
      setOrg(o);
      if (!o) return;
      setIndex((await db.kvGet(`code:${o.id}`).catch(() => null)) || null);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refresh = async (full = false) => {
    setProgress('Starting…');
    try {
      const next = await refreshIndex(full ? null : index, {
        query: async soql => (await sfClient.queryAll(org, soql, { tooling: true })).records,
        onProgress: label => setProgress(`Reading ${label}…`),
      });
      await db.kvSet(`code:${org.id}`, next);
      setIndex(next);
      if (next.errors.length)
        toast(
          `Indexed with ${next.errors.length} error(s): ${next.errors[0].type}: ${next.errors[0].message}`,
          'warning'
        );
      else toast(`${next.items.length} files indexed (${next.changed} read).`, 'success');
    } catch (e) {
      toast(`Indexing failed: ${e.message}`, 'error');
    } finally {
      setProgress('');
    }
  };

  // Open the class or trigger a log row pointed at, once the index is loaded.
  useEffect(() => {
    if (!wanted || !index) return;
    const item = index.items.find(
      i => i.name === wanted.name && /^Apex(Class|Trigger)$/.test(i.type)
    );
    if (item) setOpen({ item, line: wanted.line });
    else toast(`${wanted.name} isn't in the index. Refresh the index and try again.`, 'warning');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, param]);

  const result = useMemo(
    () => searchCode(index?.items || [], deferredQ, { regex, caseSensitive, wholeWord, types }),
    [index, deferredQ, regex, caseSensitive, wholeWord, types]
  );

  const showRefs = async item => {
    setRefs({ item, list: null });
    try {
      setRefs({ item, list: await findReferences(org, item.id) });
    } catch (e) {
      setRefs({ item, list: [], error: e.message });
    }
  };

  if (!org)
    return (
      <div className="empty-state">
        <h3>No org connected</h3>
        <p>Connect an org to search its code.</p>
        <button className="btn btn-primary" onClick={() => navigate('orgs')}>
          Connect an org
        </button>
      </div>
    );

  const toggleType = t => setTypes(ts => (ts.includes(t) ? ts.filter(x => x !== t) : [...ts, t]));

  return (
    <div className="sec-panel code-panel">
      <div className="sec-head">
        <h2>Code search</h2>
        <span className="sec-dim">
          {index
            ? `${index.items.length} files · indexed ${new Date(index.indexedAt).toLocaleString()}`
            : index === null
              ? 'Not indexed yet'
              : 'Loading…'}
        </span>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          {index && (
            <button
              className="btn btn-primary btn-sm"
              onClick={() => refresh(false)}
              disabled={!!progress}
            >
              <Icon name="refresh" size={13} /> Refresh
            </button>
          )}
          {index && (
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => refresh(true)}
              disabled={!!progress}
            >
              Rebuild
            </button>
          )}
        </div>
      </div>
      {progress && (
        <div className="code-progress" role="status">
          {progress}
        </div>
      )}

      <div className="code-search-bar">
        <input
          className="input"
          placeholder={regex ? 'Regular expression…' : 'Search code…'}
          aria-label="Search code"
          value={q}
          onChange={e => setQ(e.target.value)}
          disabled={!index}
          autoFocus
        />
        <button
          className={`chip ${caseSensitive ? 'on' : ''}`}
          aria-pressed={caseSensitive}
          onClick={() => setCaseSensitive(v => !v)}
          title="Match case"
        >
          Aa
        </button>
        <button
          className={`chip ${wholeWord ? 'on' : ''}`}
          aria-pressed={wholeWord}
          onClick={() => setWholeWord(v => !v)}
          title="Whole word"
        >
          ab
        </button>
        <button
          className={`chip ${regex ? 'on' : ''}`}
          aria-pressed={regex}
          onClick={() => setRegex(v => !v)}
          title="Regular expression"
        >
          .*
        </button>
      </div>
      <div className="code-types" role="group" aria-label="File types">
        {CODE_SOURCES.map(s => (
          <button
            key={s.type}
            className={`chip ${types.includes(s.type) ? 'on' : ''}`}
            aria-pressed={types.includes(s.type)}
            onClick={() => toggleType(s.type)}
          >
            {s.label}
          </button>
        ))}
      </div>

      <div className="code-body">
        {index === null && !progress && (
          <EmptyState
            icon="search"
            title={wanted ? `Build the index to open ${wanted.name}` : 'Search all of your code'}
            example="without sharing   ·   /Database\.query\(/   ·   Account.Rating__c"
            action={{ label: 'Build index', onClick: () => refresh(false) }}
          >
            Reads every Apex class, trigger, Visualforce, Aura and LWC file once into this browser.
            After that, searches are instant and refreshes only read what changed.
          </EmptyState>
        )}
        <div className="code-results" aria-live="polite">
          {result.error && <div className="code-error">{result.error}</div>}
          {q && !result.error && (
            <div className="sec-dim code-count">
              {result.matches} match{result.matches === 1 ? '' : 'es'} in {result.files} file
              {result.files === 1 ? '' : 's'}
              {result.truncated ? ' (showing the first 200 files)' : ''}
            </div>
          )}
          {result.results.map(({ item, matches, total }) => (
            <div className="code-file" key={item.id}>
              <button
                className="code-file-head"
                onClick={() => setOpen({ item, line: matches[0]?.line })}
              >
                <span className="mono">{item.path}</span>
                <span className="sec-dim">{total}</span>
              </button>
              {matches.map(m => (
                <button
                  key={m.line}
                  className="code-line"
                  onClick={() => setOpen({ item, line: m.line })}
                >
                  <span className="code-ln">{m.line}</span>
                  <span className="mono">
                    <Highlight
                      text={m.text.slice(0, 300)}
                      ranges={m.ranges.filter(r => r[0] < 300)}
                    />
                  </span>
                </button>
              ))}
            </div>
          ))}
        </div>
        {open && (
          <SourceView
            key={open.item.id + ':' + open.line}
            item={open.item}
            line={open.line}
            onClose={() => setOpen(null)}
            onRefs={WHERE_USED.has(open.item.type) ? () => showRefs(open.item) : null}
            refs={refs?.item.id === open.item.id ? refs : null}
            onReview={
              aiEnabled && /^Apex(Class|Trigger)$/.test(open.item.type)
                ? () => setReview(open.item)
                : null
            }
            onTests={
              /^Apex(Class|Trigger)$/.test(open.item.type) && !/@isTest/i.test(open.item.body)
                ? () => navigate('tests', `covers:${open.item.name}`)
                : null
            }
          />
        )}
        {review && (
          <Suspense fallback={null}>
            <ApexReviewAiDialog
              org={org}
              name={review.name}
              body={review.body}
              onLine={line => {
                setOpen({ item: review, line });
                setReview(null);
              }}
              onClose={() => setReview(null)}
            />
          </Suspense>
        )}
      </div>
    </div>
  );
}

function SourceView({ item, line, onClose, onRefs, refs, onReview, onTests }) {
  const lines = item.body.split('\n');
  useEffect(() => {
    document.getElementById(`code-src-${line}`)?.scrollIntoView({ block: 'center' });
  }, [line]);
  return (
    <section className="code-source" aria-label={`Source of ${item.path}`}>
      <div className="code-source-head">
        <strong className="mono">{item.path}</strong>
        {onRefs && (
          <button className="btn btn-ghost btn-sm" onClick={onRefs}>
            Where used
          </button>
        )}
        {onTests && (
          <button
            className="btn btn-ghost btn-sm"
            onClick={onTests}
            title="Find the test classes that cover this and open them in Apex Tests"
          >
            <Icon name="flask" size={13} /> Run tests that cover this
          </button>
        )}
        {onReview && (
          <button className="btn btn-ghost btn-sm" onClick={onReview}>
            <Icon name="wand" size={13} /> Review with AI
          </button>
        )}
        <button className="icon-btn" onClick={onClose} aria-label="Close source">
          <Icon name="x" size={14} />
        </button>
      </div>
      {refs && (
        <div className="code-refs">
          {!refs.list ? (
            'Looking up references…'
          ) : refs.error ? (
            `Couldn't load references: ${refs.error}`
          ) : refs.list.length === 0 ? (
            'No references found (dependency data may be incomplete).'
          ) : (
            <ul>
              {refs.list.map(r => (
                <li key={r.id}>
                  <span className="sec-dim">{r.type}</span> {r.name}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <pre className="code-pre">
        {lines.map((t, i) => (
          <div key={i} id={`code-src-${i + 1}`} className={i + 1 === line ? 'hit' : ''}>
            <span className="code-ln">{i + 1}</span>
            {t || ' '}
          </div>
        ))}
      </pre>
    </section>
  );
}
