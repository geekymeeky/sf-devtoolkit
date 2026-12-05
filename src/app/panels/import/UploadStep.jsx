// Step 1: upload a CSV/JSON file or paste data.
import React from 'react';
import { Icon } from '../../icons.jsx';

export function UploadStep({ imp }) {
  const {
    org,
    file,
    inputMethod,
    setInputMethod,
    pastedData,
    setPastedData,
    handleFileUpload,
    handlePasteSubmit,
    pendingTemplate,
  } = imp;
  return (
    <div style={{ maxWidth: '600px', margin: '0 auto' }}>
      {pendingTemplate && (
        <p className="import-template-note" role="status">
          Template <strong>{pendingTemplate}</strong>: load the data and its object, operation and
          mapping are applied.
        </p>
      )}
      <div
        style={{
          display: 'flex',
          gap: '8px',
          marginBottom: '24px',
          justifyContent: 'center',
        }}
      >
        <button
          className={`btn ${inputMethod === 'upload' ? 'btn-primary' : 'btn-ghost'}`}
          onClick={() => setInputMethod('upload')}
          style={{ minWidth: '120px' }}
        >
          Upload File
        </button>
        <button
          className={`btn ${inputMethod === 'paste' ? 'btn-primary' : 'btn-ghost'}`}
          onClick={() => setInputMethod('paste')}
          style={{ minWidth: '120px' }}
        >
          Paste Data
        </button>
      </div>

      {inputMethod === 'upload' ? (
        <div
          style={{
            border: '2px dashed var(--border)',
            borderRadius: '12px',
            padding: '60px 20px',
            background: 'var(--bg-elevated)',
            cursor: 'pointer',
            position: 'relative',
            transition: 'all 0.2s',
            textAlign: 'center',
          }}
          className="upload-dropzone"
        >
          <input
            type="file"
            aria-label="Choose a CSV or JSON file"
            accept=".csv,.json"
            onChange={handleFileUpload}
            style={{
              position: 'absolute',
              inset: 0,
              opacity: 0,
              cursor: 'pointer',
              zIndex: 10,
            }}
          />
          <div style={{ marginBottom: '12px', color: 'var(--text-faint)' }}>
            <Icon name="upload" size={28} />
          </div>
          <h3 style={{ margin: '0 0 8px 0' }}>Click or drag a CSV/JSON file to upload</h3>
          <p style={{ margin: 0, color: 'var(--text-dim)', fontSize: '13px' }}>
            All processing happens locally in your browser. Data is sent directly to your Salesforce
            org.
          </p>
        </div>
      ) : (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
            background: 'var(--bg-elevated)',
            padding: '20px',
            borderRadius: '12px',
            border: '1px solid var(--border)',
          }}
        >
          <h3 style={{ margin: 0 }}>Paste your data</h3>
          <p style={{ margin: '0 0 8px 0', color: 'var(--text-dim)', fontSize: '13px' }}>
            Paste raw CSV or JSON array data below.
          </p>
          <textarea
            className="input"
            style={{
              minHeight: '200px',
              resize: 'vertical',
              fontFamily: 'monospace',
              fontSize: '13px',
              padding: '12px',
              width: '100%',
            }}
            placeholder="name,email,company&#10;Alice,alice@example.com,Acme Corp&#10;Bob,bob@example.com,Globex"
            value={pastedData}
            onChange={e => setPastedData(e.target.value)}
          />
          <button
            className="btn btn-primary"
            onClick={handlePasteSubmit}
            style={{ alignSelf: 'flex-end', padding: '8px 24px' }}
          >
            Parse & continue <Icon name="arrowRight" size={12} />
          </button>
        </div>
      )}
    </div>
  );
}
