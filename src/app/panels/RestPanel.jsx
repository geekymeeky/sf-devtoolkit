import React, { useState, useEffect } from 'react';
import { useApp } from '../AppContext.jsx';
import * as storage from "../../lib/storage.js";
import * as sfClient from "../../lib/sfClient.js";
import { inferSchemaFromJson, generateApexFromSchema } from "../../lib/apexGenerator.js";

function Modal({ children, onClose, width = "800px" }) {
  return (
    <div className="modal-backdrop" onClick={(e) => { if (e.target.className === 'modal-backdrop') onClose(); }}>
      <div className="modal-card" style={{ width, maxWidth: '95vw', maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}>
        {children}
      </div>
    </div>
  );
}

export function RestPanel() {
  const { toast, navigate, getActiveOrg } = useApp();
  const [org, setOrg] = useState(null);
  const [method, setMethod] = useState("GET");
  const [path, setPath] = useState("");
  const [reqBody, setReqBody] = useState('{\n  "Name": "New Account"\n}');
  const [resBody, setResBody] = useState("");
  const [errorText, setErrorText] = useState("");
  const [loading, setLoading] = useState(false);
  const [resultsMeta, setResultsMeta] = useState([]);
  const [currentResponseJson, setCurrentResponseJson] = useState(null);
  const [schemaModal, setSchemaModal] = useState(null);
  const [apexModal, setApexModal] = useState(null);

  useEffect(() => {
    const init = async () => {
      setOrg(await getActiveOrg());
    };
    init();
  }, []);

  if (!org) {
    return (
      <div className="empty-state">
        <h3>No org connected</h3>
        <p>Connect a Salesforce org to start exploring REST APIs.</p>
        <button className="btn btn-primary" style={{ marginTop: '8px' }} onClick={() => navigate('orgs')}>Connect an org</button>
      </div>
    );
  }

  const executeRequest = async () => {
    let p = path.trim() || "/services/data/";
    if (!p.startsWith("/")) p = "/" + p;
    setPath(p);

    let body = undefined;
    if (method !== "GET" && method !== "DELETE" && reqBody.trim()) {
      try {
        body = JSON.parse(reqBody.trim());
      } catch (e) {
        setErrorText("Invalid Request Body: " + e.message);
        return;
      }
    }

    setLoading(true);
    setErrorText("");
    setResBody("");
    setCurrentResponseJson(null);
    setResultsMeta([]);

    const start = performance.now();
    try {
      const res = await sfClient.authedFetch(org, p, { method, body, raw: true });
      const durationMs = Math.round(performance.now() - start);
      
      const isJson = (res.headers.get("content-type") || "").includes("application/json");
      let text = "";
      
      if (isJson) {
        const data = await res.json();
        text = JSON.stringify(data, null, 2);
        setCurrentResponseJson(data);
      } else {
        text = await res.text();
      }

      setResBody(text || "(Empty Response)");
      
      if (!res.ok) {
        setErrorText(`HTTP Error ${res.status}: ${res.statusText}`);
      }

      setResultsMeta([
        { label: 'Status', value: `${res.status} ${res.statusText}` },
        { label: 'Time', value: `${durationMs} ms` }
      ]);
    } catch (e) {
      const durationMs = Math.round(performance.now() - start);
      setErrorText(e.message || "Request failed.");
      setResultsMeta([
        { label: 'Error', value: '' },
        { label: 'Time', value: `${durationMs} ms` }
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleGenerateApex = () => {
    if (!currentResponseJson) return;
    try {
      const schemaMap = inferSchemaFromJson(currentResponseJson, "RootClass");
      // Convert to array format for state
      const classes = Object.values(schemaMap).map(cls => ({
        ...cls,
        fields: cls.fields.map(f => ({ ...f }))
      }));
      setSchemaModal(classes);
    } catch (e) {
      toast("Failed to build schema: " + e.message, "error");
    }
  };

  const submitSchema = () => {
    const map = {};
    for (const cls of schemaModal) {
      map[cls.className] = cls;
    }
    const apexCode = generateApexFromSchema(map, "RootClass");
    setSchemaModal(null);
    setApexModal(apexCode);
  };

  return (
    <>
      <div className="panel-header">
        <div>
          <h1 className="panel-title">REST API Explorer</h1>
          <div className="panel-subtitle">Test standard and custom REST APIs directly against <strong style={{ color: 'var(--text)' }}>{org.label}</strong>.</div>
        </div>
      </div>

      <div className="query-toolbar" style={{ gap: '12px', marginBottom: '20px' }}>
        <select style={{ width: '100px', fontWeight: 'bold' }} value={method} onChange={e => setMethod(e.target.value)}>
          <option value="GET">GET</option>
          <option value="POST">POST</option>
          <option value="PUT">PUT</option>
          <option value="PATCH">PATCH</option>
          <option value="DELETE">DELETE</option>
        </select>
        <input style={{ flex: 1, minWidth: '200px', fontFamily: 'var(--font-mono)' }} placeholder="/services/data/v66.0/limits" value={path} onChange={e => setPath(e.target.value)} onKeyDown={e => e.key === 'Enter' && executeRequest()} />
        <button className="btn btn-primary" disabled={loading} onClick={executeRequest}>{loading ? "Sending…" : "Send Request"}</button>
        {currentResponseJson && <button className="btn btn-ghost" onClick={handleGenerateApex}>Generate Apex Wrapper</button>}
      </div>

      {(method === "POST" || method === "PUT" || method === "PATCH") && (
        <div style={{ marginBottom: '20px' }}>
          <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-dim)', marginBottom: '6px' }}>Request Body (JSON)</div>
          <textarea className="soql-editor mono" style={{ minHeight: '100px' }} spellCheck="false" value={reqBody} onChange={e => setReqBody(e.target.value)} placeholder='{\n  "Name": "New Account"\n}' />
        </div>
      )}

      {errorText && (
        <div style={{ marginBottom: '20px', padding: '10px 12px', border: '1px solid var(--danger-bg)', background: 'var(--danger-bg)', color: 'var(--danger)', borderRadius: 'var(--radius-md)', fontSize: '12.5px' }}>
          {errorText}
        </div>
      )}

      <div className="results-meta">
        {resultsMeta.map((m, i) => (
          <span key={i}><strong>{m.label}</strong>{m.value ? `: ${m.value}` : ''}</span>
        ))}
      </div>

      <div style={{ position: 'relative' }}>
        <textarea className="soql-editor mono" style={{ minHeight: '240px', color: 'var(--text-dim)' }} readOnly spellCheck="false" placeholder="Response will appear here..." value={resBody} />
      </div>

      {schemaModal && (
        <Modal onClose={() => setSchemaModal(null)}>
          <h2>Apex Schema Builder</h2>
          <p style={{ fontSize: '12px', color: 'var(--text-dim)', marginTop: '-10px', marginBottom: '16px' }}>
            Customize the inferred schema before generating Apex.
          </p>
          <div style={{ flex: 1, overflowY: 'auto', marginBottom: '20px', paddingRight: '10px' }}>
            {schemaModal.map((cls, cIdx) => (
              <div key={cls.className} style={{ marginBottom: '24px' }}>
                <h3 style={{ marginBottom: '8px', fontSize: '14px', fontFamily: 'var(--font-mono)', color: 'var(--accent)' }}>{cls.className}</h3>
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
                          <input type="checkbox" checked={f.isIncluded} onChange={e => {
                            const newModal = [...schemaModal];
                            newModal[cIdx].fields[fIdx].isIncluded = e.target.checked;
                            setSchemaModal(newModal);
                          }} />
                        </td>
                        <td style={{ fontFamily: 'var(--font-mono)', fontSize: '12px', color: 'var(--text-dim)' }}>{f.jsonKey}</td>
                        <td>
                          <input type="text" value={f.apexName} style={{ width: '100%', fontFamily: 'var(--font-mono)', fontSize: '12px' }} onChange={e => {
                            const newModal = [...schemaModal];
                            newModal[cIdx].fields[fIdx].apexName = e.target.value.trim() || f.jsonKey;
                            setSchemaModal(newModal);
                          }} />
                        </td>
                        <td>
                          <select value={f.type} style={{ width: '100%', fontFamily: 'var(--font-mono)', fontSize: '12px' }} onChange={e => {
                            const newModal = [...schemaModal];
                            newModal[cIdx].fields[fIdx].type = e.target.value;
                            setSchemaModal(newModal);
                          }}>
                            {Array.from(new Set(["String", "Integer", "Decimal", "Boolean", "Date", "Datetime", "Id", "Object", "List<String>", "List<Integer>", "List<Id>", "List<Object>", f.type])).map(t => (
                              <option key={t} value={t}>{t}</option>
                            ))}
                          </select>
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <input type="checkbox" checked={f.isRequired} onChange={e => {
                            const newModal = [...schemaModal];
                            newModal[cIdx].fields[fIdx].isRequired = e.target.checked;
                            setSchemaModal(newModal);
                          }} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
          <div className="modal-actions">
            <button className="btn btn-ghost" onClick={() => setSchemaModal(null)}>Cancel</button>
            <button className="btn btn-primary" onClick={submitSchema}>Generate Code</button>
          </div>
        </Modal>
      )}

      {apexModal && (
        <Modal onClose={() => setApexModal(null)} width="720px">
          <h2>Generated Apex Classes</h2>
          <p style={{ fontSize: '12px', color: 'var(--text-dim)', marginTop: '-10px', marginBottom: '12px' }}>
            Ready to copy into your Salesforce org. Uses @AuraEnabled for LWC/Aura compatibility.
          </p>
          <div className="form-row">
            <textarea className="soql-editor mono" style={{ minHeight: '360px', fontSize: '11.5px', whiteSpace: 'pre' }} readOnly value={apexModal} />
          </div>
          <div className="modal-actions">
            <button className="btn btn-ghost" onClick={() => setApexModal(null)}>Close</button>
            <button className="btn btn-primary" onClick={async () => {
              await navigator.clipboard.writeText(apexModal);
              toast("Apex code copied to clipboard.", "success");
            }}>Copy to Clipboard</button>
          </div>
        </Modal>
      )}
    </>
  );
}
