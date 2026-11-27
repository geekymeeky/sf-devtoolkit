// Cross-org comparison of fields, permissions or components, and the delta manifest.
import React from 'react';
import { Icon } from '../../icons.jsx';
import * as sfClient from '../../../lib/sfClient.js';

export function DiffView({ m }) {
  const {
    org,
    allOrgs,
    diffSourceOrgId,
    setDiffSourceOrgId,
    diffTargetOrgId,
    setDiffTargetOrgId,
    diffMode,
    setDiffMode,
    diffSObject,
    setDiffSObject,
    diffMetadataType,
    setDiffMetadataType,
    diffPermSetFilter,
    setDiffPermSetFilter,
    diffResults,
    loadingDiff,
    diffFilter,
    setDiffFilter,
    runCrossOrgDiff,
    handleGenerateDeltaManifest,
    filteredDiffResults,
  } = m;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div
        style={{
          display: 'flex',
          gap: '16px',
          alignItems: 'center',
          background: 'var(--surface-solid)',
          padding: '16px',
          borderRadius: 'var(--radius-md)',
          border: '1px solid var(--border-soft)',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ flex: 1, minWidth: '180px' }}>
          <label
            style={{
              fontSize: '12px',
              fontWeight: 600,
              color: 'var(--text-dim)',
              marginBottom: '4px',
              display: 'block',
            }}
          >
            Source Org
          </label>
          <select
            value={diffSourceOrgId}
            onChange={e => setDiffSourceOrgId(e.target.value)}
            style={{ width: '100%' }}
          >
            {Object.values(allOrgs).map(o => (
              <option key={o.id} value={o.id}>
                {o.label} ({o.username || o.env})
              </option>
            ))}
          </select>
        </div>

        <div style={{ fontSize: '16px', color: 'var(--accent)', fontWeight: 'bold' }}>vs</div>

        <div style={{ flex: 1, minWidth: '180px' }}>
          <label
            style={{
              fontSize: '12px',
              fontWeight: 600,
              color: 'var(--text-dim)',
              marginBottom: '4px',
              display: 'block',
            }}
          >
            Target Org
          </label>
          <select
            value={diffTargetOrgId}
            onChange={e => setDiffTargetOrgId(e.target.value)}
            style={{ width: '100%' }}
          >
            {Object.values(allOrgs).map(o => (
              <option key={o.id} value={o.id}>
                {o.label} ({o.username || o.env})
              </option>
            ))}
          </select>
        </div>

        <button
          className="btn btn-primary"
          disabled={loadingDiff || !diffSourceOrgId || !diffTargetOrgId}
          onClick={runCrossOrgDiff}
          style={{ marginTop: '16px' }}
        >
          {loadingDiff ? 'Comparing…' : 'Run cross-org diff'}
        </button>
      </div>

      <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
        <select
          value={diffMode}
          onChange={e => setDiffMode(e.target.value)}
          style={{ fontSize: '12px', padding: '6px 10px', fontWeight: 600 }}
        >
          <option value="sobject">1. SObject Fields &amp; Data Model</option>
          <option value="permissions">2. Security, PermSets &amp; FLS</option>
          <option value="component">3. Component Existence (All Types)</option>
        </select>

        {diffMode === 'sobject' && (
          <input
            type="text"
            placeholder="SObject API Name (e.g. Account)"
            value={diffSObject}
            onChange={e => setDiffSObject(e.target.value)}
            style={{ fontSize: '12px', padding: '6px 10px', width: '200px' }}
          />
        )}

        {diffMode === 'permissions' && (
          <input
            type="text"
            placeholder="PermSet Name filter (e.g. Sales_Ops)"
            value={diffPermSetFilter}
            onChange={e => setDiffPermSetFilter(e.target.value)}
            style={{ fontSize: '12px', padding: '6px 10px', width: '220px' }}
          />
        )}

        {diffMode === 'component' && (
          <select
            value={diffMetadataType}
            onChange={e => setDiffMetadataType(e.target.value)}
            style={{ fontSize: '12px', padding: '6px 10px' }}
          >
            {sfClient.METADATA_TYPES.map(t => (
              <option key={t.type} value={t.type}>
                {t.label} ({t.type})
              </option>
            ))}
          </select>
        )}

        {diffResults && (
          <select
            value={diffFilter}
            onChange={e => setDiffFilter(e.target.value)}
            style={{ fontSize: '12px', padding: '6px 10px', marginLeft: 'auto' }}
          >
            <option value="diffs_only">Differences Only ({filteredDiffResults.length})</option>
            <option value="all">Show All Items ({diffResults.length})</option>
            <option value="missing_target">Missing in Target Only</option>
            <option value="modified">Modified Only</option>
          </select>
        )}
      </div>

      {diffResults && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <h4 style={{ margin: 0, fontSize: '14px' }}>
              Diff Results ({filteredDiffResults.length})
            </h4>
            <button
              className="btn btn-sm btn-ghost"
              onClick={handleGenerateDeltaManifest}
              style={{ border: '1px solid var(--border)' }}
            >
              Add differences to package.xml <Icon name="arrowRight" size={12} />
            </button>
          </div>

          <div
            style={{
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-md)',
              overflow: 'hidden',
            }}
          >
            <table className="results-table" style={{ width: '100%', fontSize: '12px' }}>
              <thead>
                <tr>
                  <th style={{ width: '160px' }}>Diff Status</th>
                  <th>Scope / Component / Field</th>
                  <th>Source Org Value</th>
                  <th>Target Org Value</th>
                </tr>
              </thead>
              <tbody>
                {filteredDiffResults.length === 0 ? (
                  <tr>
                    <td
                      colSpan={4}
                      style={{
                        textAlign: 'center',
                        color: 'var(--text-dim)',
                        padding: '24px',
                      }}
                    >
                      No differences found matching current filter!
                    </td>
                  </tr>
                ) : (
                  filteredDiffResults.map((r, idx) => (
                    <tr
                      key={idx}
                      style={{
                        background:
                          r.status === 'MISSING_IN_TARGET'
                            ? 'rgba(34, 197, 94, 0.08)'
                            : r.status === 'MODIFIED'
                              ? 'rgba(245, 158, 11, 0.08)'
                              : 'transparent',
                      }}
                    >
                      <td>
                        {r.status === 'MISSING_IN_TARGET' && (
                          <span
                            className="pill"
                            style={{
                              background: 'rgba(34, 197, 94, 0.2)',
                              color: '#4ade80',
                              borderColor: 'transparent',
                            }}
                          >
                            Missing in target
                          </span>
                        )}
                        {r.status === 'MISSING_IN_SOURCE' && (
                          <span className="pill pill-warn">Missing in source</span>
                        )}
                        {r.status === 'MODIFIED' && (
                          <span
                            className="pill"
                            style={{
                              background: 'rgba(245, 158, 11, 0.2)',
                              color: '#fbbf24',
                              borderColor: 'transparent',
                            }}
                          >
                            Modified / access
                          </span>
                        )}
                        {r.status === 'IDENTICAL' && (
                          <span className="pill" style={{ opacity: 0.6 }}>
                            Equal
                          </span>
                        )}
                      </td>
                      <td className="mono" style={{ fontWeight: 600 }}>
                        {r.name}
                      </td>
                      <td>{r.sourceVal || '—'}</td>
                      <td>{r.targetVal || '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
