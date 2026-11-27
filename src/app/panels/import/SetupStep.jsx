// Step 2: target object, operation and external ID.
import React from 'react';
import { Icon } from '../../icons.jsx';
import { STEP_UPLOAD } from './useBulkImport.js';

export function SetupStep({ imp }) {
  const {
    setStep,
    objects,
    selectedObject,
    setSelectedObject,
    operation,
    setOperation,
    externalIdField,
    setExternalIdField,
    handleSetupNext,
    downloadTemplate,
  } = imp;
  return (
    <div style={{ maxWidth: '600px', margin: '0 auto' }}>
      <div className="card" style={{ padding: '20px' }}>
        <div style={{ marginBottom: '20px' }}>
          <label style={{ display: 'block', marginBottom: '8px', fontWeight: 'bold' }}>
            Target Object
          </label>
          <select
            className="input"
            value={selectedObject}
            onChange={e => setSelectedObject(e.target.value)}
            style={{ width: '100%' }}
          >
            <option value="">-- Select an Object --</option>
            {objects.map(o => (
              <option key={o.name} value={o.name}>
                {o.name} ({o.label})
              </option>
            ))}
          </select>
        </div>

        <div style={{ marginBottom: '20px' }}>
          <label style={{ display: 'block', marginBottom: '8px', fontWeight: 'bold' }}>
            Operation
          </label>
          <div style={{ display: 'flex', gap: '10px' }}>
            {['insert', 'update', 'upsert', 'delete', 'hardDelete'].map(op => (
              <label
                key={op}
                style={{
                  flex: 1,
                  padding: '12px',
                  border: `1px solid ${operation === op ? 'var(--brand)' : 'var(--border)'}`,
                  borderRadius: '6px',
                  textAlign: 'center',
                  background: operation === op ? 'rgba(56, 189, 248, 0.1)' : 'transparent',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="radio"
                  name="op"
                  value={op}
                  checked={operation === op}
                  onChange={e => setOperation(e.target.value)}
                  style={{ display: 'none' }}
                />
                <span
                  style={{
                    textTransform: 'capitalize',
                    fontWeight: operation === op ? 'bold' : 'normal',
                  }}
                >
                  {op}
                </span>
              </label>
            ))}
          </div>
        </div>

        {(operation === 'upsert' || operation === 'update') && (
          <div style={{ marginBottom: '20px' }}>
            <label style={{ display: 'block', marginBottom: '8px', fontWeight: 'bold' }}>
              External ID Field API Name{' '}
              <span style={{ color: 'var(--text-dim)', fontWeight: 'normal' }}>
                (Required for Upsert)
              </span>
            </label>
            <input
              type="text"
              className="input"
              value={externalIdField}
              onChange={e => setExternalIdField(e.target.value)}
              placeholder="e.g. Id or Custom_External_Id__c"
              style={{ width: '100%' }}
            />
          </div>
        )}

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            marginTop: '30px',
            alignItems: 'center',
          }}
        >
          <button className="btn btn-ghost" onClick={() => setStep(STEP_UPLOAD)}>
            Back
          </button>
          <div style={{ display: 'flex', gap: '10px' }}>
            <button
              className="btn btn-ghost"
              onClick={downloadTemplate}
              title="Generates a CSV with headers for this object"
            >
              <Icon name="download" size={14} /> Download CSV template
            </button>
            <button className="btn btn-primary" onClick={handleSetupNext}>
              Next: Map Fields
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
