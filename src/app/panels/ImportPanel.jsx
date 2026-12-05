// Bulk Import wizard (Bulk API 2.0). Each step is its own component under import/;
// state and actions live in import/useBulkImport.js.
import React from 'react';
import {
  useBulkImport,
  STEP_UPLOAD,
  STEP_SETUP,
  STEP_MAP,
  STEP_EXECUTE,
} from './import/useBulkImport.js';
import { Stepper } from './import/Stepper.jsx';
import { UploadStep } from './import/UploadStep.jsx';
import { SetupStep } from './import/SetupStep.jsx';
import { MapStep } from './import/MapStep.jsx';
import { RunStep } from './import/RunStep.jsx';

export function ImportPanel({ param } = {}) {
  // #/import/tpl:<name> comes from "Run import template" in the command palette.
  const templateName =
    param && param.startsWith('tpl:') ? decodeURIComponent(param.slice(4)) : null;
  const imp = useBulkImport({ templateName });
  const { org, step } = imp;

  if (!org)
    return (
      <div className="panel">
        <div className="panel-body">Loading...</div>
      </div>
    );

  return (
    <div
      className="panel"
      style={{ display: 'flex', flexDirection: 'column', minHeight: '100%', overflow: 'visible' }}
    >
      <div
        className="panel-header"
        style={{
          flexShrink: 0,
          padding: '16px 20px',
          borderBottom: '1px solid var(--border)',
          background: 'var(--bg-card)',
        }}
      >
        <h2
          style={{ margin: 0, fontSize: '18px', display: 'flex', alignItems: 'center', gap: '8px' }}
        >
          Bulk Import
          <span
            style={{
              fontSize: '12px',
              background: 'var(--accent)',
              color: 'white',
              padding: '2px 8px',
              borderRadius: '12px',
              fontWeight: 'bold',
            }}
          >
            BETA
          </span>
        </h2>
        <div style={{ fontSize: '13px', color: 'var(--text-dim)', marginTop: '4px' }}>
          Insert, Update, or Upsert millions of records instantly via Salesforce Bulk API v2.
        </div>
      </div>

      <div className="panel-body" style={{ flex: 1, padding: '20px' }}>
        <Stepper step={step} />
        {step === STEP_UPLOAD && <UploadStep imp={imp} />}
        {step === STEP_SETUP && <SetupStep imp={imp} />}
        {step === STEP_MAP && <MapStep imp={imp} />}
        {step === STEP_EXECUTE && <RunStep imp={imp} />}
      </div>
    </div>
  );
}
