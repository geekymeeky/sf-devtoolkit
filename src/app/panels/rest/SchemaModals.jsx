// Apex wrapper generator: schema builder and generated-code modals.
import React from 'react';
import { Modal } from './Modal.jsx';

export function SchemaModals({
  schemaModal,
  setSchemaModal,
  submitSchema,
  apexModal,
  setApexModal,
  toast,
}) {
  return (
    <>
      {schemaModal && (
        <Modal onClose={() => setSchemaModal(null)}>
          <h2>Apex Schema Builder</h2>
          <p
            style={{
              fontSize: '12px',
              color: 'var(--text-dim)',
              marginTop: '-10px',
              marginBottom: '16px',
            }}
          >
            Customize the inferred schema before generating Apex.
          </p>
          <div style={{ flex: 1, overflowY: 'auto', marginBottom: '20px', paddingRight: '10px' }}>
            {schemaModal.map((cls, cIdx) => (
              <div key={cls.className} style={{ marginBottom: '24px' }}>
                <h3
                  style={{
                    marginBottom: '8px',
                    fontSize: '14px',
                    fontFamily: 'var(--font-mono)',
                    color: 'var(--accent)',
                  }}
                >
                  {cls.className}
                </h3>
                <table className="results-table" style={{ width: '100%', margin: 0 }}>
                  <thead>
                    <tr>
                      <th style={{ width: '40px', textAlign: 'center' }}>Inc</th>
                      <th>JSON Key</th>
                      <th>Apex Name</th>
                      <th>Type</th>
                      <th style={{ width: '60px', textAlign: 'center' }}>Req?</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cls.fields.map((f, fIdx) => (
                      <tr key={f.jsonKey}>
                        <td style={{ textAlign: 'center' }}>
                          <input
                            type="checkbox"
                            checked={f.isIncluded}
                            onChange={e => {
                              const newModal = [...schemaModal];
                              newModal[cIdx].fields[fIdx].isIncluded = e.target.checked;
                              setSchemaModal(newModal);
                            }}
                          />
                        </td>
                        <td
                          style={{
                            fontFamily: 'var(--font-mono)',
                            fontSize: '12px',
                            color: 'var(--text-dim)',
                          }}
                        >
                          {f.jsonKey}
                        </td>
                        <td>
                          <input
                            type="text"
                            value={f.apexName}
                            style={{
                              width: '100%',
                              fontFamily: 'var(--font-mono)',
                              fontSize: '12px',
                            }}
                            onChange={e => {
                              const newModal = [...schemaModal];
                              newModal[cIdx].fields[fIdx].apexName =
                                e.target.value.trim() || f.jsonKey;
                              setSchemaModal(newModal);
                            }}
                          />
                        </td>
                        <td>
                          <select
                            value={f.type}
                            style={{
                              width: '100%',
                              fontFamily: 'var(--font-mono)',
                              fontSize: '12px',
                            }}
                            onChange={e => {
                              const newModal = [...schemaModal];
                              newModal[cIdx].fields[fIdx].type = e.target.value;
                              setSchemaModal(newModal);
                            }}
                          >
                            {Array.from(
                              new Set([
                                'String',
                                'Integer',
                                'Decimal',
                                'Boolean',
                                'Date',
                                'Datetime',
                                'Id',
                                'Object',
                                'List<String>',
                                'List<Integer>',
                                'List<Id>',
                                'List<Object>',
                                f.type,
                              ])
                            ).map(t => (
                              <option key={t} value={t}>
                                {t}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <input
                            type="checkbox"
                            checked={f.isRequired}
                            onChange={e => {
                              const newModal = [...schemaModal];
                              newModal[cIdx].fields[fIdx].isRequired = e.target.checked;
                              setSchemaModal(newModal);
                            }}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
          <div className="modal-actions">
            <button className="btn btn-ghost" onClick={() => setSchemaModal(null)}>
              Cancel
            </button>
            <button className="btn btn-primary" onClick={submitSchema}>
              Generate Code
            </button>
          </div>
        </Modal>
      )}

      {/* Generated Apex code modal */}
      {apexModal && (
        <Modal onClose={() => setApexModal(null)} width="720px">
          <h2>Generated Apex Classes</h2>
          <p
            style={{
              fontSize: '12px',
              color: 'var(--text-dim)',
              marginTop: '-10px',
              marginBottom: '12px',
            }}
          >
            Ready to copy into your Salesforce org. Uses @AuraEnabled for LWC/Aura compatibility.
          </p>
          <div className="form-row">
            <textarea
              className="soql-editor mono"
              style={{ minHeight: '360px', fontSize: '11.5px', whiteSpace: 'pre' }}
              readOnly
              value={apexModal}
            />
          </div>
          <div className="modal-actions">
            <button className="btn btn-ghost" onClick={() => setApexModal(null)}>
              Close
            </button>
            <button
              className="btn btn-primary"
              onClick={async () => {
                await navigator.clipboard.writeText(apexModal);
                toast('Apex code copied to clipboard.', 'success');
              }}
            >
              Copy to Clipboard
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
