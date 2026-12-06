// Release checklist: Compare → Package → Validate → Test → Deploy → Review, with links into
// the panels that do each step. Built for long, careful release sessions.
import React, { useEffect, useState } from 'react';
import { useApp } from '../AppContext.jsx';
import * as storage from '../../lib/storage.js';
import { Icon, EnvBadge } from '../icons.jsx';
import {
  RELEASE_STEPS,
  emptyRelease,
  loadRelease,
  saveRelease,
  setStepDone,
  nextStep,
} from '../../lib/release.js';

export function ReleasePanel() {
  const { navigate, refreshOrgSwitcher } = useApp();
  const [orgs, setOrgs] = useState({});
  const [state, setState] = useState(loadRelease);

  useEffect(() => {
    storage.getOrgs().then(setOrgs);
  }, []);

  const update = next => {
    setState(next);
    saveRelease(next);
  };
  const list = Object.values(orgs).sort((a, b) => a.label.localeCompare(b.label));
  const source = orgs[state.sourceId];
  const target = orgs[state.targetId];
  const upNext = nextStep(state);
  const doneCount = RELEASE_STEPS.filter(s => state.done[s.id]).length;

  const open = async step => {
    // Steps run in the source org, except validate/deploy (chosen in the deploy dialog) and
    // review, which reads the change log of the org you deployed to.
    const orgId = step.id === 'review' ? state.targetId : state.sourceId;
    if (orgId) {
      await storage.setActiveOrgId(orgId);
      await refreshOrgSwitcher();
    }
    navigate(...step.route);
  };

  const orgSelect = (id, label, value, onChange) => (
    <label className="sec-field" htmlFor={id}>
      <span>{label}</span>
      <select
        id={id}
        className="input"
        value={value || ''}
        onChange={e => onChange(e.target.value)}
      >
        <option value="">Choose an org…</option>
        {list.map(o => (
          <option key={o.id} value={o.id}>
            {o.label}
            {o.env === 'production' ? ' (production)' : ''}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <div className="sec-panel">
      <div className="sec-head">
        <h2>Release checklist</h2>
        <span className="sec-dim">
          {doneCount} of {RELEASE_STEPS.length} done
          {upNext ? ` · next: ${upNext.title.toLowerCase()}` : ' · all done'}
        </span>
        <button
          className="btn btn-ghost btn-sm"
          style={{ marginLeft: 'auto' }}
          onClick={() =>
            update({ ...emptyRelease(), sourceId: state.sourceId, targetId: state.targetId })
          }
        >
          Start a new release
        </button>
      </div>

      <p className="sec-dim" style={{ margin: '0 0 12px', maxWidth: 680 }}>
        One place for the whole release. Each step opens the panel that does it; mark it done when
        you're happy. Progress is kept in this browser.
      </p>

      <div className="sec-form" style={{ marginBottom: 16 }}>
        {orgSelect('rel-source', 'Source org', state.sourceId, v =>
          update({ ...state, sourceId: v || null })
        )}
        <Icon name="arrowRight" />
        {orgSelect('rel-target', 'Target org', state.targetId, v =>
          update({ ...state, targetId: v || null })
        )}
        {target && <EnvBadge env={target.env} />}
      </div>
      {source && target && source.id === target.id && (
        <p className="sec-dim" role="alert" style={{ color: 'var(--warn)' }}>
          Source and target are the same org.
        </p>
      )}
      {target?.env === 'production' && (
        <p className="sec-dim" role="note" style={{ color: 'var(--env-prod)' }}>
          The target is production. Validate first; the deploy asks you to type its name.
        </p>
      )}

      <ol className="release-steps">
        {RELEASE_STEPS.map((step, i) => {
          const done = !!state.done[step.id];
          return (
            <li
              key={step.id}
              className={`release-step ${done ? 'done' : ''}`}
              aria-current={upNext?.id === step.id ? 'step' : undefined}
            >
              <span className="step-num" aria-hidden="true">
                {done ? <Icon name="check" size={13} /> : i + 1}
              </span>
              <div>
                <h3>{step.title}</h3>
                <p>
                  {step.text}{' '}
                  {done && (
                    <span className="sec-dim">
                      Done {new Date(state.done[step.id]).toLocaleString()}.
                    </span>
                  )}
                </p>
              </div>
              <div className="step-actions">
                <button
                  className={`btn btn-sm ${upNext?.id === step.id ? 'btn-primary' : 'btn-ghost'}`}
                  onClick={() => open(step)}
                  title={`Open ${step.open}`}
                >
                  Open {step.open.split(' → ')[0]}
                </button>
                <label className="chk" style={{ fontSize: 12 }}>
                  <input
                    type="checkbox"
                    checked={done}
                    onChange={e => update(setStepDone(state, step.id, e.target.checked))}
                    aria-label={`${step.title} done`}
                  />{' '}
                  Done
                </label>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
