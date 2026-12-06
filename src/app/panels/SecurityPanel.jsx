// Security analyzer: why a user can (or can't) read, edit or delete an object, a field
// and a record; and a side-by-side comparison of two users' access.
import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '../AppContext.jsx';
import { Icon } from '../icons.jsx';
import * as sfClient from '../../lib/sfClient.js';
import { getDescribe } from '../../lib/describeCache.js';
import * as access from '../../lib/accessAnalyzer.js';
import { AccessMatrix } from './AccessMatrix.jsx';

function UserPicker({ org, label, value, onChange }) {
  const [term, setTerm] = useState('');
  const [results, setResults] = useState([]);
  const [open, setOpen] = useState(false);
  const timer = useRef(null);
  const listId = useRef(`users-${Math.random().toString(36).slice(2, 8)}`).current;

  useEffect(() => {
    clearTimeout(timer.current);
    if (!open) return undefined;
    timer.current = setTimeout(() => {
      access
        .searchUsers(org, term)
        .then(setResults)
        .catch(() => setResults([]));
    }, 250);
    return () => clearTimeout(timer.current);
  }, [term, open, org]);

  return (
    <div className="sec-field sec-user">
      <label htmlFor={`${listId}-input`}>{label}</label>
      {value ? (
        <div className="sec-chip">
          <Icon name="user" size={13} />
          <span>
            <strong>{value.Name}</strong> <span className="sec-dim">{value.Profile?.Name}</span>
          </span>
          <button className="icon-btn" aria-label={`Clear ${label}`} onClick={() => onChange(null)}>
            <Icon name="x" size={12} />
          </button>
        </div>
      ) : (
        <>
          <input
            id={`${listId}-input`}
            className="input"
            placeholder="Search users by name or username…"
            value={term}
            role="combobox"
            aria-expanded={open && results.length > 0}
            aria-controls={listId}
            onFocus={() => setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 150)}
            onChange={e => setTerm(e.target.value)}
          />
          {open && results.length > 0 && (
            <div className="sec-results" id={listId} role="listbox" aria-label={`${label} results`}>
              {results.map(u => (
                <div
                  key={u.Id}
                  role="option"
                  aria-selected="false"
                  tabIndex={-1}
                  className="sec-result"
                  onMouseDown={e => {
                    e.preventDefault();
                    onChange(u);
                    setTerm('');
                    setOpen(false);
                  }}
                >
                  <strong>{u.Name}</strong>
                  <span className="sec-dim">
                    {u.Username} · {u.Profile?.Name}
                    {u.IsActive ? '' : ' · inactive'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Grant({ label, item }) {
  if (!item) return null;
  return (
    <div className={`sec-grant ${item.granted ? 'yes' : 'no'}`}>
      <span className="sec-mark" aria-hidden="true">
        <Icon name={item.granted ? 'check' : 'x'} size={13} />
      </span>
      <span className="sec-action">
        {label}
        <span className="sr-only">{item.granted ? ': allowed' : ': not allowed'}</span>
      </span>
      <span className="sec-why">
        {item.granted ? item.grants.join(' · ') : 'Not granted by any profile or permission set'}
      </span>
    </div>
  );
}

function useObjects(org) {
  const [objects, setObjects] = useState([]);
  useEffect(() => {
    sfClient
      .describeGlobal(org)
      .then(r =>
        setObjects(
          (r.sobjects || [])
            .filter(o => o.queryable)
            .map(o => o.name)
            .sort()
        )
      )
      .catch(() => {});
  }, [org]);
  return objects;
}

export function SecurityPanel({ param }) {
  const { getActiveOrg, toast, navigate } = useApp();
  const [org, setOrg] = useState(null);
  const [tab, setTab] = useState('explain');
  // #/security/record:<Id> from the grid's inspector or the record panel on a Salesforce page.
  const prefillRecord = /^record:([a-zA-Z0-9]{15,18})$/.exec(param || '')?.[1] || '';
  useEffect(() => {
    getActiveOrg().then(setOrg);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!org)
    return (
      <div className="empty-state">
        <h3>No org connected</h3>
        <p>Connect an org to analyze user access.</p>
        <button className="btn btn-primary" onClick={() => navigate('orgs')}>
          Connect an org
        </button>
      </div>
    );

  return (
    <div className="sec-panel">
      <div className="sec-head">
        <h2>Security analyzer</h2>
        <div className="segmented" role="tablist" aria-label="Mode">
          <button
            role="tab"
            aria-selected={tab === 'explain'}
            className={tab === 'explain' ? 'on' : ''}
            onClick={() => setTab('explain')}
          >
            Why can this user…?
          </button>
          <button
            role="tab"
            aria-selected={tab === 'compare'}
            className={tab === 'compare' ? 'on' : ''}
            onClick={() => setTab('compare')}
          >
            Compare two users
          </button>
          <button
            role="tab"
            aria-selected={tab === 'matrix'}
            className={tab === 'matrix' ? 'on' : ''}
            onClick={() => setTab('matrix')}
          >
            Access matrix
          </button>
        </div>
      </div>
      {tab === 'explain' ? (
        <Explain org={org} toast={toast} prefillRecord={prefillRecord} />
      ) : tab === 'compare' ? (
        <Compare org={org} toast={toast} />
      ) : (
        <AccessMatrix org={org} toast={toast} />
      )}
    </div>
  );
}

function ObjectField({ org, object, setObject, field, setField, withField = true }) {
  const objects = useObjects(org);
  const [fields, setFields] = useState([]);
  useEffect(() => {
    setFields([]);
    if (!withField || !object || !objects.includes(object)) return;
    getDescribe(org, object)
      .then(({ data }) => setFields((data.fields || []).map(f => f.name).sort()))
      .catch(() => {});
  }, [org, object, objects, withField]);
  return (
    <>
      <div className="sec-field">
        <label htmlFor="sec-object">Object</label>
        <input
          id="sec-object"
          className="input"
          list="sec-objects"
          value={object}
          onChange={e => setObject(e.target.value.trim())}
          placeholder="Account"
        />
        <datalist id="sec-objects">
          {objects.map(o => (
            <option key={o} value={o} />
          ))}
        </datalist>
      </div>
      {withField && (
        <div className="sec-field">
          <label htmlFor="sec-fieldname">Field (optional)</label>
          <select
            id="sec-fieldname"
            className="input"
            value={field}
            onChange={e => setField(e.target.value)}
          >
            <option value="">—</option>
            {fields.map(f => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        </div>
      )}
    </>
  );
}

function Explain({ org, toast, prefillRecord = '' }) {
  const [user, setUser] = useState(null);
  const [object, setObject] = useState('Account');
  const [field, setField] = useState('');
  const [recordId, setRecordId] = useState(prefillRecord);
  // A prefilled record sets the object from its Id prefix.
  useEffect(() => {
    if (!prefillRecord) return;
    sfClient
      .describeGlobal(org)
      .then(r => {
        const o = (r.sobjects || []).find(x => x.keyPrefix === prefillRecord.slice(0, 3));
        if (o) setObject(o.name);
      })
      .catch(() => {});
  }, [org, prefillRecord]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  const run = async () => {
    if (!user || !object) return;
    setBusy(true);
    setResult(null);
    try {
      const rid = recordId.trim();
      if (rid && !/^[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?$/.test(rid))
        throw new Error("That record Id doesn't look like a Salesforce Id.");
      setResult(await access.analyzeAccess(org, { user, object, field, recordId: rid }));
    } catch (e) {
      toast(`Analysis failed: ${e.message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sec-body">
      {prefillRecord && !result && (
        <p className="sec-dim" role="status" style={{ margin: '0 0 8px' }}>
          Checking access to record <span className="mono">{prefillRecord}</span>. Pick a user, then
          Explain access.
        </p>
      )}
      <div className="sec-form">
        <UserPicker org={org} label="User" value={user} onChange={setUser} />
        <ObjectField
          org={org}
          object={object}
          setObject={setObject}
          field={field}
          setField={setField}
        />
        <div className="sec-field">
          <label htmlFor="sec-record">Record Id (optional)</label>
          <input
            id="sec-record"
            className="input mono"
            value={recordId}
            onChange={e => setRecordId(e.target.value)}
            placeholder="001…"
          />
        </div>
        <button className="btn btn-primary" disabled={!user || !object || busy} onClick={run}>
          <Icon name="shield" size={13} /> {busy ? 'Analyzing…' : 'Explain access'}
        </button>
      </div>

      {result && (
        <div className="sec-results-grid">
          <section className="sec-card" aria-label="Object access">
            <h3>
              {object} <span className="sec-dim">object</span>
            </h3>
            <Grant label="Read" item={result.objectAccess.read} />
            <Grant label="Create" item={result.objectAccess.create} />
            <Grant label="Edit" item={result.objectAccess.edit} />
            <Grant label="Delete" item={result.objectAccess.delete} />
            <Grant label="View All" item={result.objectAccess.viewAll} />
            <Grant label="Modify All" item={result.objectAccess.modifyAll} />
          </section>

          {result.fieldAccess && (
            <section className="sec-card" aria-label="Field access">
              <h3>
                {object}.{field} <span className="sec-dim">field</span>
              </h3>
              <Grant label="Read" item={result.fieldAccess.read} />
              <Grant label="Edit" item={result.fieldAccess.edit} />
              {result.fieldAccess.controlled && !result.objectAccess.read.granted && (
                <p className="sec-note">
                  Field permissions only matter once the user can read the object.
                </p>
              )}
            </section>
          )}

          {result.recordAccess && (
            <section className="sec-card sec-wide" aria-label="Record access">
              <h3>
                Record <span className="mono sec-dim">{recordId}</span>
              </h3>
              {result.recordAccess.flags ? (
                <div className="sec-flags">
                  {['read', 'edit', 'delete', 'transfer', 'all'].map(k => (
                    <span
                      key={k}
                      className={`sec-flag ${result.recordAccess.flags[k] ? 'yes' : 'no'}`}
                    >
                      <Icon name={result.recordAccess.flags[k] ? 'check' : 'x'} size={12} />{' '}
                      {k === 'all' ? 'Full access' : k[0].toUpperCase() + k.slice(1)}
                    </span>
                  ))}
                  <span className="sec-dim">Max level: {result.recordAccess.level}</span>
                </div>
              ) : (
                <p className="sec-note">Salesforce returned no access row for this record.</p>
              )}
              {result.recordAccess.sharingModel && (
                <p className="sec-note">Org-wide default: {result.recordAccess.sharingModel}</p>
              )}
              <ul className="sec-reasons">
                {result.recordAccess.reasons.map(r => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            </section>
          )}

          <section className="sec-card sec-wide" aria-label="Assignments">
            <h3>
              Profile and permission sets{' '}
              <span className="sec-dim">({result.assignments.length})</span>
            </h3>
            <ul className="sec-list">
              {result.assignments.map(a => (
                <li key={a.PermissionSetId}>{access.sourceLabel(a)}</li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </div>
  );
}

function Compare({ org, toast }) {
  const [a, setA] = useState(null);
  const [b, setB] = useState(null);
  const [object, setObject] = useState('Account');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  const run = async () => {
    setBusy(true);
    setResult(null);
    try {
      const [ra, rb] = await Promise.all([
        access.analyzeAccess(org, { user: a, object }),
        access.analyzeAccess(org, { user: b, object }),
      ]);
      setResult({
        sets: access.comparePermissionSets(ra.assignments, rb.assignments),
        crud: access.compareObjectAccess(ra.objectAccess, rb.objectAccess),
      });
    } catch (e) {
      toast(`Comparison failed: ${e.message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const yes = v =>
    v ? <Icon name="check" size={13} title="Yes" /> : <span className="sec-dim">—</span>;
  return (
    <div className="sec-body">
      <div className="sec-form">
        <UserPicker org={org} label="User A" value={a} onChange={setA} />
        <UserPicker org={org} label="User B" value={b} onChange={setB} />
        <ObjectField org={org} object={object} setObject={setObject} withField={false} />
        <button className="btn btn-primary" disabled={!a || !b || !object || busy} onClick={run}>
          {busy ? 'Comparing…' : 'Compare'}
        </button>
      </div>
      {result && (
        <div className="sec-results-grid">
          <section className="sec-card" aria-label="Object access comparison">
            <h3>{object} access</h3>
            <table className="table">
              <thead>
                <tr>
                  <th>Action</th>
                  <th>{a.Name}</th>
                  <th>{b.Name}</th>
                </tr>
              </thead>
              <tbody>
                {result.crud.map(r => (
                  <tr key={r.action} className={r.differs ? 'sec-diff' : ''}>
                    <td>{r.action}</td>
                    <td>{yes(r.a)}</td>
                    <td>{yes(r.b)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <section className="sec-card" aria-label="Permission set comparison">
            <h3>
              Profile and permission sets{' '}
              <span className="sec-dim">
                ({result.sets.filter(s => s.a !== s.b).length} differ)
              </span>
            </h3>
            <table className="table">
              <thead>
                <tr>
                  <th>Source</th>
                  <th>{a.Name}</th>
                  <th>{b.Name}</th>
                </tr>
              </thead>
              <tbody>
                {result.sets.map(s => (
                  <tr key={s.name} className={s.a !== s.b ? 'sec-diff' : ''}>
                    <td>{s.name}</td>
                    <td>{yes(s.a)}</td>
                    <td>{yes(s.b)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      )}
    </div>
  );
}
