// "Where is this used?" for a metadata component, via MetadataComponentDependency.
import React, { useEffect, useState } from 'react';
import { findReferences } from '../../../lib/metadataApi.js';
import { Icon } from '../../icons.jsx';

const isSfId = v => typeof v === 'string' && /^[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?$/.test(v);

export function UsedBy({ org, item }) {
  const [state, setState] = useState({ loading: false, refs: null, error: null });
  const canLookUp = isSfId(item?.id);

  useEffect(() => {
    setState({ loading: false, refs: null, error: null });
  }, [item?.id]);

  if (!canLookUp) return null;

  const load = async () => {
    setState({ loading: true, refs: null, error: null });
    try {
      setState({ loading: false, refs: await findReferences(org, item.id), error: null });
    } catch (e) {
      setState({
        loading: false,
        refs: null,
        error: /MetadataComponentDependency/i.test(e.message)
          ? 'Dependency lookup is not available in this org (MetadataComponentDependency).'
          : e.message,
      });
    }
  };

  const groups = {};
  for (const r of state.refs || []) (groups[r.type] ||= []).push(r);

  return (
    <div className="used-by">
      <div className="used-by-head">
        <h3>Where is this used?</h3>
        <button className="btn btn-sm" onClick={load} disabled={state.loading}>
          <Icon name="search" size={13} />{' '}
          {state.loading ? 'Searching…' : state.refs ? 'Refresh' : 'Find references'}
        </button>
      </div>
      {state.error && <div className="used-by-error">{state.error}</div>}
      {state.refs && state.refs.length === 0 && (
        <div className="section-desc">
          No references found. It may still be used by things the dependency API doesn't track
          (dynamic Apex, formulas in some types, external integrations).
        </div>
      )}
      {Object.entries(groups)
        .sort()
        .map(([type, refs]) => (
          <div key={type} className="used-by-group">
            <div className="used-by-type">
              {type} <span>{refs.length}</span>
            </div>
            {refs.map(r => (
              <a
                key={r.id}
                className="used-by-item"
                href={`${org.instanceUrl}/${r.id}`}
                target="_blank"
                rel="noreferrer"
              >
                {r.name} <Icon name="external" size={11} />
              </a>
            ))}
          </div>
        ))}
    </div>
  );
}
