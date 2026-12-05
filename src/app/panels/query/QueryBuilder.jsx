// Visual query builder, kept in sync both ways with the editor text. The text is the
// source of truth: when it uses something the builder can't show, the builder says so
// and stays out of the way.
import React, { useEffect, useMemo, useState } from 'react';
import * as sfClient from '../../../lib/sfClient.js';
import { getDescribe } from '../../../lib/describeCache.js';
import { parseSoql, buildSoql, filterLiteral, BUILDER_OPS } from '../../../lib/soqlBuilder.js';

export default function QueryBuilder({ org, soql, onChange }) {
  const parsed = useMemo(() => parseSoql(soql), [soql]);
  const model = parsed.model;
  const [objects, setObjects] = useState([]);
  const [fields, setFields] = useState([]);
  const [fieldFilter, setFieldFilter] = useState('');

  useEffect(() => {
    let live = true;
    sfClient
      .describeGlobal(org)
      .then(
        g =>
          live &&
          setObjects(
            (g.sobjects || [])
              .filter(o => o.queryable)
              .map(o => o.name)
              .sort()
          )
      )
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [org]);

  useEffect(() => {
    if (!model?.object) return setFields([]);
    let live = true;
    getDescribe(org, model.object)
      .then(({ data }) => live && setFields(data.fields || []))
      .catch(() => live && setFields([]));
    return () => {
      live = false;
    };
  }, [org, model?.object]);

  if (!model) {
    return (
      <div className="qb qb-off" role="note">
        The builder can&apos;t show this query ({parsed.reason}). Edit it as text, or clear the
        editor to start a new one here.
      </div>
    );
  }

  const update = patch => onChange(buildSoql({ ...model, ...patch }));
  const fieldDef = name => fields.find(f => f.name === name);
  const q = fieldFilter.trim().toLowerCase();
  const shownFields = fields.filter(
    f => !q || f.name.toLowerCase().includes(q) || f.label.toLowerCase().includes(q)
  );
  const selected = new Set(model.fields);
  const toggleField = name =>
    update({
      fields: selected.has(name) ? model.fields.filter(f => f !== name) : [...model.fields, name],
    });

  return (
    <div className="qb" aria-label="Query builder">
      <div className="qb-col">
        <label className="qb-label" htmlFor="qb-object">
          Object
        </label>
        <input
          id="qb-object"
          list="qb-objects"
          value={model.object}
          placeholder="e.g. Account"
          onChange={e =>
            onChange(
              buildSoql({
                object: e.target.value.trim(),
                fields: ['Id'],
                where: [],
                orderBy: [],
                limit: 100,
              })
            )
          }
        />
        <datalist id="qb-objects">
          {objects.map(o => (
            <option key={o} value={o} />
          ))}
        </datalist>
        {model.object && (
          <>
            <label className="qb-label" htmlFor="qb-field-filter">
              Fields ({model.fields.length})
            </label>
            <input
              id="qb-field-filter"
              placeholder="Filter fields"
              value={fieldFilter}
              onChange={e => setFieldFilter(e.target.value)}
            />
            <div className="qb-fields">
              {model.fields
                .filter(n => n.includes('.'))
                .map(n => (
                  <label key={n} className="qb-field">
                    <input type="checkbox" checked onChange={() => toggleField(n)} />
                    <span className="mono">{n}</span>
                  </label>
                ))}
              {shownFields.map(f => (
                <label key={f.name} className="qb-field" title={`${f.label} · ${f.type}`}>
                  <input
                    type="checkbox"
                    checked={selected.has(f.name)}
                    onChange={() => toggleField(f.name)}
                  />
                  <span className="mono">{f.name}</span>
                </label>
              ))}
            </div>
          </>
        )}
      </div>

      {model.object && (
        <div className="qb-col qb-wide">
          <div className="qb-label">Filters (all must match)</div>
          {model.where.map((w, i) => (
            <div className="qb-row" key={i}>
              <select
                aria-label="Filter field"
                value={w.field}
                onChange={e => {
                  const where = [...model.where];
                  where[i] = { ...w, field: e.target.value };
                  update({ where });
                }}
              >
                {!fieldDef(w.field) && <option value={w.field}>{w.field}</option>}
                {fields
                  .filter(f => f.filterable !== false)
                  .map(f => (
                    <option key={f.name} value={f.name}>
                      {f.name}
                    </option>
                  ))}
              </select>
              <select
                aria-label="Operator"
                value={w.op}
                onChange={e => {
                  const where = [...model.where];
                  where[i] = { ...w, op: e.target.value };
                  update({ where });
                }}
              >
                {BUILDER_OPS.map(op => (
                  <option key={op} value={op}>
                    {op}
                  </option>
                ))}
              </select>
              <input
                aria-label="Value"
                defaultValue={w.value}
                key={`${i}|${w.value}`}
                placeholder={w.op.includes('IN') ? "('a', 'b')" : 'value'}
                onBlur={e => {
                  const where = [...model.where];
                  where[i] = { ...w, value: filterLiteral(e.target.value, fieldDef(w.field)) };
                  update({ where });
                }}
                onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()}
              />
              <button
                className="btn btn-ghost btn-sm"
                aria-label="Remove filter"
                onClick={() => update({ where: model.where.filter((_, k) => k !== i) })}
              >
                ×
              </button>
            </div>
          ))}
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => {
              const f = fields.find(x => x.name === 'Name') || fields[0];
              if (!f) return;
              // A filter needs a value to be printed; start with a harmless one.
              update({ where: [...model.where, { field: f.name, op: '!=', value: 'null' }] });
            }}
          >
            + Filter
          </button>

          <div className="qb-label">Order by</div>
          {model.orderBy.map((o, i) => (
            <div className="qb-row" key={i}>
              <select
                aria-label="Order by field"
                value={o.field}
                onChange={e => {
                  const orderBy = [...model.orderBy];
                  orderBy[i] = { ...o, field: e.target.value };
                  update({ orderBy });
                }}
              >
                {!fieldDef(o.field) && <option value={o.field}>{o.field}</option>}
                {fields
                  .filter(f => f.sortable !== false)
                  .map(f => (
                    <option key={f.name} value={f.name}>
                      {f.name}
                    </option>
                  ))}
              </select>
              <select
                aria-label="Direction"
                value={o.dir}
                onChange={e => {
                  const orderBy = [...model.orderBy];
                  orderBy[i] = { ...o, dir: e.target.value };
                  update({ orderBy });
                }}
              >
                <option value="ASC">Ascending</option>
                <option value="DESC">Descending</option>
              </select>
              <button
                className="btn btn-ghost btn-sm"
                aria-label="Remove ordering"
                onClick={() => update({ orderBy: model.orderBy.filter((_, k) => k !== i) })}
              >
                ×
              </button>
            </div>
          ))}
          <button
            className="btn btn-ghost btn-sm"
            onClick={() =>
              update({ orderBy: [...model.orderBy, { field: 'CreatedDate', dir: 'DESC' }] })
            }
          >
            + Order
          </button>

          <label className="qb-label" htmlFor="qb-limit">
            Limit
          </label>
          <input
            id="qb-limit"
            type="number"
            min="1"
            value={model.limit ?? ''}
            placeholder="none"
            onChange={e =>
              update({ limit: e.target.value ? Math.max(1, Number(e.target.value)) : null })
            }
            style={{ width: 100 }}
          />
        </div>
      )}
    </div>
  );
}
