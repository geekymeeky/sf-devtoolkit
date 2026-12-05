// Step 4: job progress, results and downloads.
import React from 'react';
import { Icon } from '../../icons.jsx';

export function RunStep({ imp }) {
  const { jobId, jobStatus, polling, results, cancelImport, downloadResults, reset, retryFailed } =
    imp;
  return (
    <div style={{ maxWidth: '600px', margin: '0 auto', textAlign: 'center', paddingTop: '40px' }}>
      <h2 style={{ marginBottom: '8px' }}>
        Job Status:{' '}
        <span style={{ color: jobStatus === 'Failed' ? 'var(--danger)' : 'var(--brand)' }}>
          {jobStatus}
        </span>
      </h2>
      {jobId && (
        <div style={{ fontSize: '13px', color: 'var(--text-dim)', marginBottom: '30px' }}>
          Job ID: {jobId}
        </div>
      )}

      {polling && (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '20px',
          }}
        >
          <div
            style={{
              width: '40px',
              height: '40px',
              border: '3px solid rgba(56, 189, 248, 0.2)',
              borderTopColor: 'var(--brand)',
              borderRadius: '50%',
              animation: 'spin 1s linear infinite',
            }}
          ></div>
          <div style={{ color: 'var(--text-dim)' }}>Waiting for Salesforce…</div>
          <button className="btn btn-sm" onClick={cancelImport} disabled={!jobId}>
            Abort job
          </button>
        </div>
      )}

      {results && (
        <div className="card" style={{ padding: '30px', marginTop: '20px', textAlign: 'left' }}>
          <h3
            style={{
              margin: '0 0 20px 0',
              borderBottom: '1px solid var(--border)',
              paddingBottom: '10px',
            }}
          >
            Import Summary
          </h3>

          <div style={{ display: 'flex', gap: '20px', marginBottom: '30px' }}>
            <div
              style={{
                flex: 1,
                padding: '20px',
                background: 'rgba(34, 197, 94, 0.1)',
                borderRadius: '8px',
                border: '1px solid rgba(34, 197, 94, 0.3)',
              }}
            >
              <div style={{ fontSize: '32px', fontWeight: 'bold', color: '#4ade80' }}>
                {results.recordsProcessed - results.recordsFailed}
              </div>
              <div style={{ fontSize: '13px', color: 'var(--text-dim)' }}>Successful Records</div>
            </div>

            <div
              style={{
                flex: 1,
                padding: '20px',
                background: 'rgba(239, 68, 68, 0.1)',
                borderRadius: '8px',
                border: '1px solid rgba(239, 68, 68, 0.3)',
              }}
            >
              <div style={{ fontSize: '32px', fontWeight: 'bold', color: '#f87171' }}>
                {results.recordsFailed}
              </div>
              <div style={{ fontSize: '13px', color: 'var(--text-dim)' }}>Failed Records</div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '10px', flexDirection: 'column' }}>
            {results.recordsProcessed - results.recordsFailed > 0 && (
              <button
                className="btn btn-ghost"
                style={{ border: '1px solid var(--border)' }}
                onClick={() => downloadResults('success')}
              >
                <Icon name="download" size={14} /> Successful rows (CSV)
              </button>
            )}
            {results.recordsFailed > 0 && (
              <button
                className="btn btn-ghost"
                style={{ border: '1px solid var(--danger-dim)', color: 'var(--danger)' }}
                onClick={() => downloadResults('failed')}
              >
                <Icon name="download" size={14} /> Failed rows (CSV)
              </button>
            )}
            {results.recordsFailed > 0 && (
              <button className="btn btn-primary" onClick={retryFailed}>
                Fix and re-run the {results.recordsFailed.toLocaleString()} failed row
                {results.recordsFailed === 1 ? '' : 's'}
              </button>
            )}
            {results.state === 'JobComplete' && (
              <button
                className="btn btn-ghost"
                style={{ border: '1px solid var(--border)' }}
                onClick={() => downloadResults('unprocessed')}
              >
                <Icon name="download" size={14} /> Unprocessed rows (CSV)
              </button>
            )}
          </div>

          <div style={{ marginTop: '30px', textAlign: 'center' }}>
            <button className="btn btn-primary" onClick={reset}>
              Start New Import
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
