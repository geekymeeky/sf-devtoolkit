// Details of one component: object fields with the SOQL builder, and "where is this used".
import React from 'react';
import { Icon } from '../../icons.jsx';
import { UsedBy } from './UsedBy.jsx';
import * as exportUtils from '../../../lib/exportUtils.js';
import { formatAge, formatExpiry } from '../../../lib/describeCache.js';

export function ObjectDetails({ m }) {
  const {
    toast,
    org,
    selectedItem,
    sobjectDescribe,
    loadingDescribe,
    selectedFields,
    fieldFilter,
    setFieldFilter,
    openInSalesforce,
    toggleFieldSelect,
    toggleAllFields,
    handleBuildQuery,
    describeFetchedAt,
    refreshingDescribe,
    refreshDescribe,
  } = m;
  return (
    <div>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '20px',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div>
          <h2 style={{ fontSize: '20px', wordBreak: 'break-all', margin: 0 }}>
            {selectedItem.namespace ? `${selectedItem.namespace}__` : ''}
            {selectedItem.name}
          </h2>
          {selectedItem.label && (
            <div style={{ fontSize: '13px', color: 'var(--text-dim)' }}>{selectedItem.label}</div>
          )}
          {sobjectDescribe && describeFetchedAt && (
            <div className="describe-age" title="Describes are cached for 24 hours">
              Describe from {formatAge(Date.now() - describeFetchedAt)} · refreshes{' '}
              {formatExpiry(describeFetchedAt)}
            </div>
          )}
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          {sobjectDescribe && (
            <button
              className="btn btn-sm btn-ghost"
              onClick={refreshDescribe}
              disabled={refreshingDescribe}
              title="Fetch the object's fields again and update the cache"
            >
              <Icon name="refresh" size={12} />{' '}
              {refreshingDescribe ? 'Refreshing…' : 'Refresh describe'}
            </button>
          )}
          {sobjectDescribe && (
            <button className="btn btn-sm btn-primary" onClick={handleBuildQuery}>
              Build SOQL ({selectedFields.size}) <Icon name="arrowRight" size={12} />
            </button>
          )}
          <button className="btn btn-sm btn-ghost" onClick={() => openInSalesforce(selectedItem)}>
            Open in Salesforce <Icon name="external" size={12} />
          </button>
        </div>
      </div>

      <UsedBy org={org} item={selectedItem} />

      {loadingDescribe ? (
        <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-dim)' }}>
          Loading SObject field describe...
        </div>
      ) : sobjectDescribe ? (
        <div>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '12px',
            }}
          >
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <input
                type="text"
                placeholder="Filter fields..."
                value={fieldFilter}
                onChange={e => setFieldFilter(e.target.value)}
                style={{
                  padding: '4px 8px',
                  fontSize: '12px',
                  borderRadius: '4px',
                  border: '1px solid var(--border)',
                  width: '200px',
                }}
              />
              <button className="btn btn-sm btn-ghost" onClick={toggleAllFields}>
                {selectedFields.size === sobjectDescribe.fields.length
                  ? 'Deselect all'
                  : 'Select all'}
              </button>
              <button
                className="btn btn-sm btn-ghost"
                onClick={() => {
                  if (!sobjectDescribe?.fields) return;
                  const fieldsList = sobjectDescribe.fields.map(f => ({
                    Name: f.name,
                    Label: f.label,
                    Type: f.type,
                    Length: f.length,
                    Calculated: f.calculated,
                    Nillable: f.nillable,
                    Custom: f.custom,
                    PicklistValues: f.picklistValues
                      ? f.picklistValues.map(p => p.value).join('; ')
                      : '',
                  }));
                  exportUtils.downloadCsv(
                    fieldsList,
                    `${sobjectDescribe.name}_Data_Dictionary.csv`
                  );
                  toast('Exported Data Dictionary', 'success');
                }}
              >
                ⬇ Export Dictionary (CSV)
              </button>
            </div>
            <span style={{ fontSize: '12px', color: 'var(--text-dim)' }}>
              {sobjectDescribe.fields.length} Fields
            </span>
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
                  <th style={{ width: '30px' }}>Select</th>
                  <th>Field Label</th>
                  <th>API Name</th>
                  <th>Type</th>
                  <th>Properties</th>
                </tr>
              </thead>
              <tbody>
                {sobjectDescribe.fields
                  .filter(
                    f =>
                      !fieldFilter ||
                      f.name.toLowerCase().includes(fieldFilter.toLowerCase()) ||
                      f.label.toLowerCase().includes(fieldFilter.toLowerCase())
                  )
                  .map(f => (
                    <tr
                      key={f.name}
                      onClick={() => toggleFieldSelect(f.name)}
                      style={{ cursor: 'pointer' }}
                    >
                      <td onClick={e => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={selectedFields.has(f.name)}
                          onChange={() => toggleFieldSelect(f.name)}
                        />
                      </td>
                      <td style={{ fontWeight: 500 }}>{f.label}</td>
                      <td className="mono" style={{ color: 'var(--accent)' }}>
                        {f.name}
                      </td>
                      <td>
                        {f.type}
                        {f.length ? `(${f.length})` : ''}
                      </td>
                      <td style={{ fontSize: '11px', color: 'var(--text-dim)' }}>
                        {!f.nillable && (
                          <span className="pill pill-warn" style={{ marginRight: '4px' }}>
                            Required
                          </span>
                        )}
                        {f.custom && (
                          <span className="pill" style={{ marginRight: '4px' }}>
                            Custom
                          </span>
                        )}
                        {f.unique && (
                          <span className="pill" style={{ marginRight: '4px' }}>
                            Unique
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '120px 1fr',
            gap: '12px 16px',
            fontSize: '13.5px',
          }}
        >
          <div style={{ color: 'var(--text-dim)', fontWeight: 600 }}>API Name</div>
          <div className="mono">{selectedItem.name}</div>

          <div style={{ color: 'var(--text-dim)', fontWeight: 600 }}>ID</div>
          <div className="mono">{selectedItem.id}</div>

          {selectedItem.namespace && (
            <>
              <div style={{ color: 'var(--text-dim)', fontWeight: 600 }}>Namespace</div>
              <div>{selectedItem.namespace}</div>
            </>
          )}

          {selectedItem.parent && (
            <>
              <div style={{ color: 'var(--text-dim)', fontWeight: 600 }}>Parent / Entity</div>
              <div>{selectedItem.parent}</div>
            </>
          )}

          {selectedItem.createdDate && (
            <>
              <div style={{ color: 'var(--text-dim)', fontWeight: 600 }}>Created</div>
              <div>{new Date(selectedItem.createdDate).toLocaleString()}</div>
            </>
          )}

          {selectedItem.lastModifiedDate && (
            <>
              <div style={{ color: 'var(--text-dim)', fontWeight: 600 }}>Last Modified</div>
              <div>{new Date(selectedItem.lastModifiedDate).toLocaleString()}</div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
