// package.xml built from the checked components, with copy, download and deploy.
import React from 'react';
import { Icon } from '../../icons.jsx';

export function ManifestView({ m }) {
  const {
    org,
    setDeployOpen,
    items,
    manifest,
    clearManifest,
    generatePackageXml,
    copyManifest,
    downloadManifest,
    totalSelected,
  } = m;
  return (
    <>
      {totalSelected === 0 ? (
        <div className="empty-state" style={{ border: 'none', marginTop: '40px' }}>
          <h3>Manifest is empty</h3>
          <p>Check the boxes next to metadata items to build a package.xml manifest.</p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'flex-end',
              gap: '8px',
              marginBottom: '16px',
            }}
          >
            <button className="btn btn-sm btn-ghost" onClick={clearManifest}>
              Clear all
            </button>
            <button className="btn btn-sm btn-ghost" onClick={copyManifest}>
              Copy
            </button>
            <button className="btn btn-sm" onClick={downloadManifest}>
              Download
            </button>
            <button
              className="btn btn-sm btn-primary"
              onClick={() => setDeployOpen(true)}
              title="Retrieve these components from this org and deploy or validate them in another"
            >
              <Icon name="upload" size={13} /> Deploy to another org…
            </button>
          </div>
          <pre
            style={{
              flex: 1,
              background: 'var(--surface-raised)',
              color: 'var(--text)',
              padding: '16px',
              borderRadius: '8px',
              overflow: 'auto',
              fontSize: '13px',
              lineHeight: 1.4,
              border: '1px solid var(--border-soft)',
            }}
          >
            <code>{generatePackageXml()}</code>
          </pre>
        </div>
      )}
    </>
  );
}
