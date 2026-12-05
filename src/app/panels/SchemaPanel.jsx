// Schema diagram: an object with its lookup and master-detail relationships, one or two
// hops out, as plain SVG. Click a node to re-center on it. Optional field usage report.
import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../AppContext.jsx';
import { Icon } from '../icons.jsx';
import * as sfClient from '../../lib/sfClient.js';
import { getDescribe } from '../../lib/describeCache.js';
import { mapLimit } from '../../lib/concurrency.js';
import { buildSchemaGraph, layoutSchema, usageFields, countQuery } from '../../lib/schemaGraph.js';

const FieldWizard = lazy(() => import('./FieldWizard.jsx').then(m => ({ default: m.FieldWizard })));

function FieldUsage({ org, object, toast }) {
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(false);
  const [fields, setFields] = useState([]);
  useEffect(() => {
    setRows(null);
    getDescribe(org, object)
      .then(({ data }) => setFields(usageFields(data)))
      .catch(() => setFields([]));
  }, [org, object]);

  const measure = async () => {
    const calls = fields.length + 1;
    const usage = sfClient.getApiUsage(org.id);
    if (
      sfClient.exceedsApiBudget(org.id, calls) &&
      !window.confirm(
        `This uses ${calls} API calls, more than 1% of this org's daily limit (${usage.max.toLocaleString()}; ${usage.used.toLocaleString()} used today). Continue?`
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      const total = (await sfClient.query(org, countQuery(object))).totalSize || 0;
      const results = await mapLimit(fields, 4, f =>
        sfClient.query(org, countQuery(object, f.name))
      );
      setRows({
        total,
        fields: fields
          .map((f, i) => ({
            ...f,
            count: results[i].ok ? results[i].value.totalSize : null,
            error: results[i].ok ? null : results[i].error.message,
          }))
          .sort((a, b) => (b.count ?? -1) - (a.count ?? -1)),
      });
    } catch (e) {
      toast(`Couldn't measure usage: ${e.message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="schema-usage" aria-label="Field usage">
      <div className="schema-usage-head">
        <h3>Field usage · {object}</h3>
        {!rows && (
          <button className="btn btn-sm" onClick={measure} disabled={busy || !fields.length}>
            {busy ? 'Measuring…' : `Measure (${fields.length + 1} API calls)`}
          </button>
        )}
      </div>
      {!rows && (
        <p className="sec-note">
          Counts how many records have a value in each field. This uses one COUNT() query per field,
          so it only runs when you ask.
        </p>
      )}
      {rows && (
        <>
          <p className="sec-note">{rows.total.toLocaleString()} records in total.</p>
          <table className="table">
            <thead>
              <tr>
                <th>Field</th>
                <th style={{ width: '45%' }}>Filled</th>
              </tr>
            </thead>
            <tbody>
              {rows.fields.map(f => {
                const pct =
                  rows.total && f.count !== null ? Math.round((f.count / rows.total) * 100) : null;
                return (
                  <tr key={f.name}>
                    <td>
                      {f.label} <span className="sec-dim mono">{f.name}</span>
                    </td>
                    <td title={f.error || `${f.count ?? '?'} of ${rows.total}`}>
                      <div className={`cov-bar ${pct !== null && pct < 10 ? 'low' : ''}`}>
                        <span style={{ width: `${pct || 0}%` }} />
                      </div>
                      <span className="cov-pct">{pct === null ? 'n/a' : `${pct}%`}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}

export function SchemaPanel({ param }) {
  const { getActiveOrg, toast, navigate } = useApp();
  const [org, setOrg] = useState(null);
  const [root, setRoot] = useState(param || 'Account');
  const [input, setInput] = useState(param || 'Account');
  const [hops, setHops] = useState(1);
  const [hideSystem, setHideSystem] = useState(true);
  const [wizard, setWizard] = useState(false);
  const [graph, setGraph] = useState(null);
  const [loading, setLoading] = useState(false);
  const [objects, setObjects] = useState([]);
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const [hover, setHover] = useState(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const drag = useRef(null);

  useEffect(() => {
    getActiveOrg().then(o => {
      setOrg(o);
      if (o)
        sfClient
          .describeGlobal(o)
          .then(r => setObjects((r.sobjects || []).filter(s => s.queryable).map(s => s.name)))
          .catch(() => {});
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!org || !root) return;
    let live = true;
    setLoading(true);
    const known = objects.length ? new Set(objects) : null;
    const force = refreshTick > 0;
    buildSchemaGraph(
      root,
      name =>
        getDescribe(org, name, { force })
          .then(r => r.data)
          .catch(() => null),
      { hops, hideSystem, known }
    )
      .then(g => {
        if (!live) return;
        setGraph(g);
        setView({ x: 0, y: 0, k: 1 });
      })
      .catch(e => toast(`Couldn't load ${root}: ${e.message}`, 'error'))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [org, root, hops, hideSystem, objects, toast, refreshTick]);

  const layout = useMemo(() => (graph ? layoutSchema(graph) : null), [graph]);

  if (!org)
    return (
      <div className="empty-state">
        <h3>No org connected</h3>
        <p>Connect an org to see its schema.</p>
        <button className="btn btn-primary" onClick={() => navigate('orgs')}>
          Connect an org
        </button>
      </div>
    );

  const pad = 40;
  const vbW = layout ? layout.width + pad * 2 : 800;
  const vbH = layout ? Math.max(layout.height + pad * 2, 200) : 400;
  const related = id =>
    !hover ||
    id === hover ||
    layout.edges.some(e => (e.from === hover && e.to === id) || (e.to === hover && e.from === id));

  return (
    <div className="schema-panel">
      <div className="tests-toolbar">
        <form
          onSubmit={e => {
            e.preventDefault();
            if (input.trim()) setRoot(input.trim());
          }}
          style={{ display: 'flex', gap: 8 }}
        >
          <input
            className="input"
            list="schema-objects"
            aria-label="Object"
            value={input}
            onChange={e => setInput(e.target.value)}
            placeholder="Object API name"
          />
          <datalist id="schema-objects">
            {objects.map(o => (
              <option key={o} value={o} />
            ))}
          </datalist>
          <button className="btn btn-primary" type="submit">
            Show
          </button>
        </form>
        <div className="segmented" role="radiogroup" aria-label="Depth">
          {[1, 2].map(h => (
            <button
              key={h}
              role="radio"
              aria-checked={hops === h}
              className={hops === h ? 'on' : ''}
              onClick={() => setHops(h)}
            >
              {h} hop{h > 1 ? 's' : ''}
            </button>
          ))}
        </div>
        <label className="tests-all" style={{ border: 0, padding: 0 }}>
          <input
            type="checkbox"
            checked={hideSystem}
            onChange={e => setHideSystem(e.target.checked)}
          />
          Hide system relationships
        </label>
        <span className="schema-legend" aria-hidden="true">
          <span className="md" /> master-detail <span className="lk" /> lookup
        </span>
        <button
          className="btn btn-ghost btn-sm"
          style={{ marginLeft: 'auto' }}
          onClick={() => setRefreshTick(t => t + 1)}
          title="Fetch the describes again instead of using the 24-hour cache"
        >
          <Icon name="refresh" size={12} /> Refresh
        </button>
        <button className="btn btn-ghost btn-sm" onClick={() => navigate('metadata', root)}>
          Fields of {root} <Icon name="arrowRight" size={12} />
        </button>
        <button className="btn btn-sm" onClick={() => setWizard(true)}>
          <Icon name="plus" size={12} /> New field
        </button>
      </div>
      {wizard && (
        <Suspense fallback={null}>
          <FieldWizard
            org={org}
            object={root}
            objects={objects}
            onClose={() => setWizard(false)}
            onCreated={() => setRefreshTick(t => t + 1)}
          />
        </Suspense>
      )}

      <div className="schema-body">
        <div
          className="schema-canvas"
          onWheel={e => {
            const k = Math.min(2.5, Math.max(0.3, view.k * (e.deltaY > 0 ? 0.9 : 1.1)));
            setView(v => ({ ...v, k }));
          }}
          onMouseDown={e => {
            if (e.target.closest('.schema-node')) return;
            drag.current = { x: e.clientX - view.x, y: e.clientY - view.y };
          }}
          onMouseMove={e =>
            drag.current &&
            setView(v => ({ ...v, x: e.clientX - drag.current.x, y: e.clientY - drag.current.y }))
          }
          onMouseUp={() => (drag.current = null)}
          onMouseLeave={() => (drag.current = null)}
        >
          {loading && <div className="panel-loading">Loading relationships…</div>}
          {!loading && layout && (
            <svg
              role="group"
              aria-label={`Relationships of ${root}: ${layout.nodes.length - 1} related objects`}
              viewBox={`${-pad} ${-pad} ${vbW} ${vbH}`}
              style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}
              width={vbW}
              height={vbH}
            >
              <defs>
                <marker
                  id="schema-arrow"
                  viewBox="0 0 10 10"
                  refX="9"
                  refY="5"
                  markerWidth="7"
                  markerHeight="7"
                  orient="auto-start-reverse"
                >
                  <path d="M0,0 L10,5 L0,10 z" fill="currentColor" />
                </marker>
              </defs>
              {layout.edges.map(e => (
                <path
                  key={`${e.from}>${e.to}`}
                  d={e.path}
                  className={`schema-edge ${e.kind === 'master-detail' ? 'md' : 'lk'} ${hover && (e.from === hover || e.to === hover) ? 'hot' : ''} ${hover && !(e.from === hover || e.to === hover) ? 'dim' : ''}`}
                  markerEnd="url(#schema-arrow)"
                >
                  <title>{`${e.from}.${e.fields.join(', ')} → ${e.to} (${e.kind})`}</title>
                </path>
              ))}
              {layout.nodes.map(n => (
                <g
                  key={n.id}
                  className={`schema-node ${n.id === root ? 'root' : ''} ${n.custom ? 'custom' : ''} ${related(n.id) ? '' : 'dim'}`}
                  transform={`translate(${n.x},${n.y})`}
                  tabIndex={0}
                  role="button"
                  aria-label={n.id === root ? `${n.id} (center)` : `Center on ${n.id}`}
                  onMouseEnter={() => setHover(n.id)}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(n.id)}
                  onBlur={() => setHover(null)}
                  onClick={() => {
                    setRoot(n.id);
                    setInput(n.id);
                  }}
                  onKeyDown={e => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setRoot(n.id);
                      setInput(n.id);
                    }
                  }}
                >
                  <rect width={n.w} height={n.h} rx="6" />
                  <text x={n.w / 2} y={n.h / 2 + 4} textAnchor="middle">
                    {n.id.length > 24 ? n.id.slice(0, 22) + '…' : n.id}
                  </text>
                </g>
              ))}
            </svg>
          )}
          {!loading && layout && layout.nodes.length === 1 && (
            <div className="tests-empty schema-none">No relationships found for {root}.</div>
          )}
        </div>
        <FieldUsage org={org} object={root} toast={toast} />
      </div>
    </div>
  );
}
