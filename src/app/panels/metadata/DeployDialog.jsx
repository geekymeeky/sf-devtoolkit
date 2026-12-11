// Retrieve the current package.xml from one org and deploy (or validate) it in another.
import React, { useRef, useState } from 'react';
import { useApp } from '../../AppContext.jsx';
import { retrieve, deploy } from '../../../lib/metadataApi.js';
import { Icon, EnvBadge } from '../../icons.jsx';
import { useFocusTrap } from '../../Dialog.jsx';

export function DeployDialog({ manifest, sourceOrg, orgs, onClose }) {
  const { confirmWrite, toast, toastWrite } = useApp();
  const targets = Object.values(orgs).filter(o => o.id !== sourceOrg?.id);
  const [targetId, setTargetId] = useState(targets[0]?.id || '');
  const [checkOnly, setCheckOnly] = useState(true);
  const [testLevel, setTestLevel] = useState('default');
  const [phase, setPhase] = useState('setup'); // setup | running | done
  const [status, setStatus] = useState('');
  const [result, setResult] = useState(null);
  const target = orgs[targetId];
  const count = [...manifest.values()].reduce((n, s) => n + s.size, 0);
  const cardRef = useRef(null);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  useFocusTrap(cardRef, { onEscape: () => phaseRef.current !== 'running' && onClose() });

  const run = async () => {
    if (!target) return;
    if (!checkOnly) {
      const ok = await confirmWrite({
        org: target,
        title: `Deploy ${count} component(s) to ${target.label}?`,
        summary: `From ${sourceOrg.label}. Changes are rolled back if anything fails.`,
        actionLabel: 'Deploy',
        always: true,
      });
      if (!ok) return;
    }
    setPhase('running');
    setResult(null);
    try {
      setStatus(`Retrieving from ${sourceOrg.label}…`);
      const pkg = await retrieve(sourceOrg, manifest, {
        onStatus: s => setStatus(`Retrieving from ${sourceOrg.label}: ${s}`),
      });
      setStatus(`${checkOnly ? 'Validating' : 'Deploying'} in ${target.label}…`);
      const res = await deploy(target, pkg.zipBase64, {
        checkOnly,
        testLevel: testLevel === 'default' ? undefined : testLevel,
        audit: { source: sourceOrg.label, components: count },
        onStatus: r =>
          setStatus(
            `${checkOnly ? 'Validating' : 'Deploying'} in ${target.label}: ${r.status} (${r.componentsDeployed}/${r.componentsTotal} components${r.testsCompleted ? `, ${r.testsCompleted} tests` : ''})`
          ),
      });
      setResult({ ...res, retrieveProblems: pkg.problems });
      setPhase('done');
      if (res.success && !checkOnly) toastWrite('Deployed.');
      else
        toast(
          res.success ? 'Validation passed.' : 'Deployment failed.',
          res.success ? 'success' : 'error'
        );
    } catch (e) {
      setResult({ success: false, errorMessage: e.message, failures: [], testFailures: [] });
      setPhase('done');
    }
  };

  return (
    <div
      className="modal-backdrop"
      onMouseDown={e => e.target === e.currentTarget && phase !== 'running' && onClose()}
    >
      <div
        ref={cardRef}
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-label="Deploy metadata"
        style={{ width: 620 }}
      >
        <h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Icon name="upload" /> Deploy {count} component(s)
        </h2>

        <div className="deploy-grid">
          <span className="deploy-label">From</span>
          <span className="deploy-org">
            <EnvBadge env={sourceOrg?.env} compact /> {sourceOrg?.label}
          </span>
          <span className="deploy-label">To</span>
          {targets.length ? (
            <select
              value={targetId}
              onChange={e => setTargetId(e.target.value)}
              disabled={phase === 'running'}
            >
              {targets.map(o => (
                <option key={o.id} value={o.id}>
                  {o.env === 'production' ? '[PROD] ' : ''}
                  {o.label}
                  {o.readOnly ? ' (read-only)' : ''}
                </option>
              ))}
            </select>
          ) : (
            <span className="section-desc">Connect a second org to deploy to it.</span>
          )}
          <span className="deploy-label">Mode</span>
          <div className="segmented">
            <button
              className={checkOnly ? 'on' : ''}
              onClick={() => setCheckOnly(true)}
              disabled={phase === 'running'}
            >
              Validate only
            </button>
            <button
              className={!checkOnly ? 'on' : ''}
              onClick={() => setCheckOnly(false)}
              disabled={phase === 'running'}
            >
              Deploy
            </button>
          </div>
          <span className="deploy-label">Tests</span>
          <select
            value={testLevel}
            onChange={e => setTestLevel(e.target.value)}
            disabled={phase === 'running'}
          >
            <option value="default">
              Default ({target?.env === 'production' ? 'run local tests' : 'no tests'})
            </option>
            <option value="NoTestRun">No tests</option>
            <option value="RunLocalTests">Run local tests</option>
            <option value="RunAllTestsInOrg">Run all tests</option>
          </select>
        </div>

        {phase !== 'setup' && <div className="deploy-status mono">{status}</div>}

        {result && (
          <div className={`deploy-result ${result.success ? 'ok' : 'bad'}`}>
            <strong>
              {result.success
                ? result.checkOnly
                  ? `Validation passed: ${result.componentsDeployed} component(s) would deploy.`
                  : `Deployed ${result.componentsDeployed} component(s).`
                : result.errorMessage ||
                  `${result.componentErrors || 0} component error(s), ${result.testErrors || 0} test failure(s).`}
            </strong>
            {result.failures?.length > 0 && (
              <table className="deploy-failures">
                <tbody>
                  {result.failures.map((f, i) => (
                    <tr key={i}>
                      <td>{f.type}</td>
                      <td className="mono">
                        {f.name}
                        {f.line ? `:${f.line}` : ''}
                      </td>
                      <td>{f.problem}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {result.testFailures?.map((t, i) => (
              <div key={i} className="mono deploy-test-fail">
                {t.name}: {t.message}
              </div>
            ))}
            {result.retrieveProblems?.length > 0 && (
              <div className="section-desc">
                Retrieve warnings: {result.retrieveProblems.join('; ')}
              </div>
            )}
          </div>
        )}

        <div className="modal-actions">
          <button className="btn btn-ghost" onClick={onClose} disabled={phase === 'running'}>
            {phase === 'done' ? 'Close' : 'Cancel'}
          </button>
          <button
            className={`btn ${!checkOnly && target?.env === 'production' ? 'btn-danger-solid' : 'btn-primary'}`}
            onClick={run}
            disabled={!target || phase === 'running' || (!checkOnly && target?.readOnly)}
          >
            {phase === 'running' ? 'Working…' : checkOnly ? 'Validate' : 'Deploy'}
          </button>
        </div>
      </div>
    </div>
  );
}
