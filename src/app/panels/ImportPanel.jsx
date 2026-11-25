import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useApp } from '../AppContext.jsx';
import { Icon } from '../icons.jsx';
import * as storage from '../../lib/storage.js';
import * as sfClient from '../../lib/sfClient.js';
import { evaluateFormula as evalFormula } from '../../lib/formula.js';
import { parseCSV, generateCSV } from '../../lib/csvParser.js';

// Wizard steps
const STEP_UPLOAD = 1;
const STEP_SETUP = 2;
const STEP_MAP = 3;
const STEP_EXECUTE = 4;

export function ImportPanel() {
  const { getActiveOrg, toast, confirmWrite } = useApp();
  const [org, setOrg] = useState(null);

  // Step state
  const [step, setStep] = useState(STEP_UPLOAD);

  // File state
  const [file, setFile] = useState(null);
  const [inputMethod, setInputMethod] = useState('upload'); // 'upload' or 'paste'
  const [pastedData, setPastedData] = useState('');
  const [fileHeaders, setFileHeaders] = useState([]);
  const [fileData, setFileData] = useState([]); // Array of string arrays

  // Setup state
  const [objects, setObjects] = useState([]);
  const [selectedObject, setSelectedObject] = useState('');
  const [operation, setOperation] = useState('insert'); // insert, update, upsert
  const [externalIdField, setExternalIdField] = useState('');

  // Mapping state: { [sfFieldApiName]: { type: 'column'|'constant'|'formula', value: '...' } }
  const [objectFields, setObjectFields] = useState([]);
  const [mapping, setMapping] = useState({});
  const [showOptionalFields, setShowOptionalFields] = useState(false);

  // Execute state
  const [jobId, setJobId] = useState(null);
  const [jobStatus, setJobStatus] = useState(null);
  const [polling, setPolling] = useState(false);
  const [results, setResults] = useState(null);

  // Interactive UI state
  const [hoveredCsv, setHoveredCsv] = useState(null);
  const [hoveredSfField, setHoveredSfField] = useState(null);
  const [draggedCsv, setDraggedCsv] = useState(null);
  const [dragOverField, setDragOverField] = useState(null);

  // Custom Source Fields (Formulas on the left side)
  const [customSourceFields, setCustomSourceFields] = useState([]);
  const [showCustomFieldForm, setShowCustomFieldForm] = useState(false);
  const [newCustomName, setNewCustomName] = useState('');
  const [newCustomFormula, setNewCustomFormula] = useState('');

  // Autocomplete state
  const [acAnchor, setAcAnchor] = useState(null); // { field, prefix }

  // Mappings storage
  const [savedMappings, setSavedMappings] = useState([]);
  const [mappingName, setMappingName] = useState('');

  useEffect(() => {
    try {
      const stored = localStorage.getItem('sf_import_mappings_v2');
      if (stored) setSavedMappings(JSON.parse(stored));
    } catch (e) {}
  }, []);

  const handleSaveMapping = () => {
    if (!mappingName.trim()) {
      toast('Enter a name for this mapping template', 'error');
      return;
    }
    const newSaved = [
      ...savedMappings.filter(m => m.name !== mappingName),
      { name: mappingName, object: selectedObject, mapping },
    ];
    setSavedMappings(newSaved);
    localStorage.setItem('sf_import_mappings_v2', JSON.stringify(newSaved));
    setMappingName('');
    toast('Mapping template saved!', 'success');
  };

  const handleLoadMapping = e => {
    const val = e.target.value;
    if (!val) return;
    const match = savedMappings.find(m => m.name === val);
    if (match) {
      if (match.object !== selectedObject) {
        toast(`Warning: This template was saved for ${match.object}`, 'warn');
      }
      setMapping(match.mapping);
      toast('Mapping applied', 'success');
    }
  };

  useEffect(() => {
    getActiveOrg().then(o => {
      setOrg(o);
      if (o) {
        sfClient
          .describeGlobal(o)
          .then(res => {
            const sorted = res.sobjects.sort((a, b) => a.name.localeCompare(b.name));
            setObjects(sorted);
          })
          .catch(err => toast(`Error loading objects: ${err.message}`, 'error'));
      }
    });
  }, [getActiveOrg, toast]);

  const processRawData = (text, isJson) => {
    try {
      let parsed;
      if (isJson) {
        const jsonArr = JSON.parse(text);
        if (!Array.isArray(jsonArr) || jsonArr.length === 0)
          throw new Error('JSON must be a non-empty array of objects');
        const headers = Object.keys(jsonArr[0]);
        parsed = [headers];
        for (const item of jsonArr) {
          parsed.push(headers.map(h => item[h] ?? ''));
        }
      } else {
        parsed = parseCSV(text);
      }

      if (!parsed || parsed.length < 2) {
        throw new Error('Data must contain headers and at least one row.');
      }

      setFileHeaders(parsed[0]);
      setFileData(parsed.slice(1));
      setStep(STEP_SETUP);
      toast(`Loaded ${parsed.length - 1} rows.`, 'success');
    } catch (err) {
      toast(`Error parsing data: ${err.message}`, 'error');
      setFile(null);
      throw err;
    }
  };

  const handleFileUpload = e => {
    const f = e.target.files?.[0];
    if (!f) return;

    if (f.size > 50 * 1024 * 1024) {
      toast('Warning: Files over 50MB might slow down the browser.', 'warn');
    }

    setFile(f);
    const reader = new FileReader();
    reader.onload = evt => {
      const text = evt.target.result;
      const isJson = f.name.toLowerCase().endsWith('.json');
      try {
        processRawData(text, isJson);
      } catch (err) {}
    };
    reader.readAsText(f);
  };

  const handlePasteSubmit = () => {
    if (!pastedData.trim()) {
      toast('Please paste some data first.', 'error');
      return;
    }
    const isJson = pastedData.trim().startsWith('[');
    try {
      setFile({ name: isJson ? 'pasted.json' : 'pasted.csv', size: pastedData.length });
      processRawData(pastedData, isJson);
    } catch (err) {}
  };

  const handleSetupNext = async () => {
    if (!selectedObject) {
      toast('Please select a target object.', 'error');
      return;
    }
    if ((operation === 'upsert' || operation === 'update') && !externalIdField) {
      if (operation === 'upsert') {
        toast('Please specify an External ID field for Upsert.', 'error');
        return;
      }
    }

    try {
      const desc = await sfClient.describeSObject(org, selectedObject);
      // Sort fields: required first, then alphabetically
      const sortedFields = desc.fields.sort((a, b) => {
        const aReq = !a.nillable && !a.defaultedOnCreate && a.createable;
        const bReq = !b.nillable && !b.defaultedOnCreate && b.createable;
        if (aReq && !bReq) return -1;
        if (!aReq && bReq) return 1;
        return a.label.localeCompare(b.label);
      });
      setObjectFields(sortedFields);

      // Auto-map based on exact, label, and normalized fuzzy matches
      const initialMap = {};
      const normalize = s =>
        String(s || '')
          .toLowerCase()
          .replace(/[^a-z0-9]/g, '');
      sortedFields.forEach(f => {
        if (['delete', 'hardDelete'].includes(operation)) {
          if (f.name !== 'Id') return;
        } else {
          if (!f.createable && !(operation === 'update' && f.name === 'Id')) return;
        }
        const normField = normalize(f.name);
        const normLabel = normalize(f.label);
        const match = fileHeaders.find(h => {
          const normH = normalize(h);
          return (
            normH === normField || normH === normLabel || normH === normField.replace(/c$/, '')
          );
        });
        if (match) {
          initialMap[f.name] = { type: 'column', value: match };
        }
      });
      setMapping(initialMap);
      setStep(STEP_MAP);
    } catch (err) {
      toast(`Error describing object: ${err.message}`, 'error');
    }
  };

  // Formulas use the shared parser in lib/formula.js. Columns resolve to the row's
  // values; custom source fields can reference other custom fields (depth-limited).
  const evaluateFormula = (formulaStr, rowValues, depth = 0) =>
    evalFormula(formulaStr, name => {
      const idx = fileHeaders.indexOf(name);
      if (idx >= 0) return rowValues[idx] ?? '';
      const custom = depth < 5 && customSourceFields.find(c => c.name === name);
      if (custom) return evaluateFormula(custom.formula, rowValues, depth + 1);
      return undefined;
    });

  const evaluateMapping = (mapConfig, rowValues) => {
    if (!mapConfig || !mapConfig.value) return '';

    if (mapConfig.type === 'column') {
      const idx = fileHeaders.indexOf(mapConfig.value);
      if (idx >= 0) return rowValues[idx] || '';

      // Check if it's a custom source field
      const customMatch = customSourceFields.find(c => c.name === mapConfig.value);
      if (customMatch) return evaluateFormula(customMatch.formula, rowValues);

      return '';
    }

    if (mapConfig.type === 'constant') {
      return String(mapConfig.value);
    }

    if (mapConfig.type === 'formula') {
      return evaluateFormula(mapConfig.value, rowValues);
    }
    return '';
  };

  const handleExecute = async () => {
    // Validate mapping
    const activeSfFields = Object.keys(mapping).filter(k => mapping[k]?.value);

    if (activeSfFields.length === 0) {
      toast('Please map at least one field.', 'error');
      return;
    }

    if (['update', 'delete', 'hardDelete'].includes(operation) && !activeSfFields.includes('Id')) {
      toast(`${operation} operation requires the 'Id' field to be mapped.`, 'error');
      return;
    }

    // Pre-flight validation: check required fields
    if (operation === 'insert') {
      const missingRequired = [];
      objectFields.forEach(f => {
        if (!f.nillable && !f.defaultedOnCreate && f.createable) {
          if (!activeSfFields.includes(f.name)) {
            missingRequired.push(f.label);
          }
        }
      });
      if (missingRequired.length > 0) {
        toast(`Missing required fields: ${missingRequired.join(', ')}`, 'error');
        return;
      }
    }

    // Generate output CSV for Bulk API
    const outputRows = [activeSfFields];
    fileData.forEach(row => {
      const outRow = activeSfFields.map(sfField => {
        return evaluateMapping(mapping[sfField], row);
      });
      outputRows.push(outRow);
    });

    const opLabel = { hardDelete: 'Hard delete', delete: 'Delete' }[operation] || operation;
    const ok = await confirmWrite({
      org,
      title: `${opLabel} ${fileData.length.toLocaleString()} ${selectedObject} record(s)?`,
      summary: `Bulk API ${operation} into ${selectedObject} in ${org.label}.${
        operation === 'hardDelete'
          ? ' Hard-deleted records skip the Recycle Bin and cannot be recovered.'
          : ''
      }`,
      actionLabel: `Run ${operation}`,
      always: operation === 'hardDelete',
    });
    if (!ok) return;

    // Bulk API 2.0 accepts one upload of up to ~150 MB per job. Split larger files into
    // several jobs of at most ~90 MB each and run them one after another.
    const MAX_BYTES = 90 * 1024 * 1024;
    const enc = new TextEncoder();
    const header = generateCSV([outputRows[0]]);
    const chunks = [];
    let current = [];
    let size = enc.encode(header).length + 2;
    for (const row of outputRows.slice(1)) {
      const line = generateCSV([row]);
      const bytes = enc.encode(line).length + 2;
      if (current.length && size + bytes > MAX_BYTES) {
        chunks.push(current);
        current = [];
        size = enc.encode(header).length + 2;
      }
      current.push(row);
      size += bytes;
    }
    if (current.length) chunks.push(current);

    setStep(STEP_EXECUTE);
    setPolling(true);
    const ids = [];
    const totals = { recordsProcessed: 0, recordsFailed: 0, state: 'JobComplete' };
    try {
      for (let i = 0; i < chunks.length; i++) {
        const part = chunks.length > 1 ? ` (job ${i + 1} of ${chunks.length})` : '';
        setJobStatus(`Creating job${part}`);
        const job = await sfClient.createBulkIngestJob(
          org,
          selectedObject,
          operation,
          externalIdField
        );
        ids.push(job.id);
        setJobId(ids.join(', '));
        setJobStatus(`Uploading data${part}`);
        await sfClient.uploadBulkIngestData(
          org,
          job.id,
          generateCSV([outputRows[0], ...chunks[i]])
        );
        await sfClient.closeBulkIngestJob(org, job.id);
        const status = await waitForIngestJob(job.id, part);
        totals.recordsProcessed += status.numberRecordsProcessed || 0;
        totals.recordsFailed += status.numberRecordsFailed || 0;
        if (status.state !== 'JobComplete') {
          totals.state = status.state;
          if (status.errorMessage) toast(status.errorMessage, 'error');
          break;
        }
      }
      setJobStatus(totals.state);
      setResults(totals);
      storage.addAudit({
        orgId: org.id,
        orgLabel: org.label,
        env: org.env,
        method: 'BULK',
        path: `/jobs/ingest (${ids.join(', ')})`,
        ok: totals.state === 'JobComplete',
        status: 200,
        kind: 'import',
        operation,
        objectName: selectedObject,
        jobIds: ids,
        body: {
          records: fileData.length,
          processed: totals.recordsProcessed,
          failed: totals.recordsFailed,
        },
      });
    } catch (err) {
      toast(`Execution failed: ${err.message}`, 'error');
      setJobStatus(`Error: ${err.message}`);
    } finally {
      setPolling(false);
    }
  };

  const waitForIngestJob = async (id, part) => {
    for (;;) {
      const status = await sfClient.getBulkIngestJobStatus(org, id);
      setJobStatus(`${status.state}${part}`);
      if (['JobComplete', 'Failed', 'Aborted'].includes(status.state)) return status;
      await new Promise(r => setTimeout(r, 3000));
    }
  };

  const cancelImport = async () => {
    const ids = String(jobId || '')
      .split(',')
      .map(x => x.trim())
      .filter(Boolean);
    for (const id of ids) await sfClient.abortBulkIngestJob(org, id).catch(() => {});
    toast(
      'Asked Salesforce to abort the job. Records already processed stay processed.',
      'warning'
    );
  };

  const downloadResults = async type => {
    if (!jobId) return;
    try {
      const ids = String(jobId)
        .split(',')
        .map(x => x.trim())
        .filter(Boolean);
      const fetchOne = id =>
        type === 'success'
          ? sfClient.getBulkIngestJobSuccessfulResults(org, id)
          : type === 'failed'
            ? sfClient.getBulkIngestJobFailedResults(org, id)
            : sfClient.getBulkIngestJobUnprocessedRecords(org, id);
      let data = '';
      for (const [i, id] of ids.entries()) {
        let part = await fetchOne(id);
        if (i > 0) part = part.slice(part.indexOf('\n') + 1); // drop repeated header
        if (data && part && !data.endsWith('\n')) data += '\n';
        data += part;
      }

      const blob = new Blob([data], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${org.label}_${selectedObject}_${type}_results.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast(`Download failed: ${err.message}`, 'error');
    }
  };

  const reset = () => {
    setFile(null);
    setPastedData('');
    setInputMethod('upload');
    setFileHeaders([]);
    setFileData([]);
    setCustomSourceFields([]);
    setStep(STEP_UPLOAD);
    setJobId(null);
    setResults(null);
    setJobStatus(null);
  };

  const downloadTemplate = async () => {
    if (!selectedObject) {
      toast('Select an object first', 'error');
      return;
    }
    try {
      const desc = await sfClient.describeSObject(org, selectedObject);
      const reqFields = desc.fields
        .filter(f => !f.nillable && !f.defaultedOnCreate && f.createable)
        .map(f => f.name);
      const optFields = desc.fields
        .filter(f => !reqFields.includes(f.name) && f.createable)
        .map(f => f.name);
      const csv = generateCSV([[...reqFields, ...optFields]]);
      const blob = new Blob([csv], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${selectedObject}_Template.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast(`Failed to create template: ${err.message}`, 'error');
    }
  };

  // Mapping UI Helpers
  const handleMapChange = (sfField, fieldName, value) => {
    setMapping(prev => ({
      ...prev,
      [sfField]: {
        ...(prev[sfField] || { type: 'column', value: '' }),
        [fieldName]: value,
        ...(fieldName === 'type' ? { value: '' } : {}),
      },
    }));
  };

  const insertFormulaVar = (sfField, varName) => {
    const current = mapping[sfField]?.value || '';
    handleMapChange(sfField, 'value', current + `\${${varName}}`);
  };

  // Drag and Drop Handlers
  const handleDragStart = (e, header) => {
    e.dataTransfer.setData('text/plain', header);
    setDraggedCsv(header);
  };

  const handleDragOver = (e, sfField) => {
    e.preventDefault(); // Necessary to allow dropping
    if (dragOverField !== sfField) setDragOverField(sfField);
  };

  const handleDragLeave = e => {
    setDragOverField(null);
  };

  const handleDrop = (e, sfField) => {
    e.preventDefault();
    setDragOverField(null);
    setDraggedCsv(null);
    const csvHeader = e.dataTransfer.getData('text/plain');
    if (!csvHeader) return;

    const currentConfig = mapping[sfField] || { type: 'column', value: '' };

    if (currentConfig.type === 'formula') {
      // Append to formula
      insertFormulaVar(sfField, csvHeader);
    } else {
      // Switch to column mode and map it
      handleMapChange(sfField, 'type', 'column');
      handleMapChange(sfField, 'value', csvHeader);
    }
  };

  const isCsvMapped = header => {
    return Object.values(mapping).some(
      m =>
        (m.type === 'column' && m.value === header) ||
        (m.type === 'formula' && m.value?.includes(`\${${header}}`))
    );
  };

  const doesSfUseCsv = (sfField, header) => {
    const config = mapping[sfField];
    if (!config) return false;
    return (
      (config.type === 'column' && config.value === header) ||
      (config.type === 'formula' && config.value?.includes(`\${${header}}`))
    );
  };

  const handleAddCustomField = () => {
    if (!newCustomName.trim() || !newCustomFormula.trim()) {
      toast('Please provide a name and formula.', 'error');
      return;
    }
    if (
      fileHeaders.includes(newCustomName) ||
      customSourceFields.find(c => c.name === newCustomName)
    ) {
      toast('Name already in use.', 'error');
      return;
    }
    setCustomSourceFields([
      ...customSourceFields,
      { name: newCustomName, formula: newCustomFormula },
    ]);
    setNewCustomName('');
    setNewCustomFormula('');
    setShowCustomFieldForm(false);
  };

  const handleDeleteCustomField = (e, name) => {
    e.stopPropagation();
    setCustomSourceFields(customSourceFields.filter(c => c.name !== name));
  };

  // Autocomplete UI Handlers
  const handleTextareaChange = (e, fieldId, setterCallback) => {
    const val = e.target.value;
    setterCallback(val);

    const cursor = e.target.selectionStart;
    const textBefore = val.substring(0, cursor);
    const match = textBefore.match(/\$\{([^}]*)$/);

    if (match) {
      setAcAnchor(prev => {
        // preserve selected index if still matching same prefix length roughly, else 0
        const newIdx = prev?.field === fieldId ? prev.selectedIndex : 0;
        return { field: fieldId, prefix: match[1].toLowerCase(), cursor, selectedIndex: newIdx };
      });
    } else {
      if (acAnchor?.field === fieldId) setAcAnchor(null);
    }
  };

  const handleKeyDown = (e, fieldId, currentValue, setterCallback) => {
    if (acAnchor?.field === fieldId) {
      const allSourceFields = [...fileHeaders, ...customSourceFields.map(f => f.name)];
      const filtered = allSourceFields.filter(h => h.toLowerCase().includes(acAnchor.prefix));

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setAcAnchor(prev => ({
          ...prev,
          selectedIndex: (prev.selectedIndex + 1) % filtered.length,
        }));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setAcAnchor(prev => ({
          ...prev,
          selectedIndex: (prev.selectedIndex - 1 + filtered.length) % filtered.length,
        }));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (filtered[acAnchor.selectedIndex]) {
          insertAutoComplete(
            fieldId,
            filtered[acAnchor.selectedIndex],
            currentValue,
            setterCallback,
            acAnchor.cursor
          );
        }
      } else if (e.key === 'Escape') {
        setAcAnchor(null);
      }
    }
  };

  const insertAutoComplete = (fieldId, colName, currentValue, setterCallback, cursorPosition) => {
    const val = currentValue || '';
    const before = val.substring(0, cursorPosition);
    const after = val.substring(cursorPosition);

    // Replace the trailing ${... in the `before` string
    const newBefore = before.replace(/\$\{([^}]*)$/, `\${${colName}}`);

    setterCallback(newBefore + after);
    setAcAnchor(null);
  };

  const allSourceFields = [...fileHeaders, ...customSourceFields.map(f => f.name)];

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
              background: 'var(--brand)',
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
        {/* Modern Stepper */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            position: 'relative',
            maxWidth: '800px',
            margin: '0 auto 60px auto',
          }}
        >
          {/* Background connecting line */}
          <div
            style={{
              position: 'absolute',
              top: '20px',
              left: '10%',
              right: '10%',
              height: '2px',
              background: 'var(--border)',
              zIndex: 0,
              transform: 'translateY(-50%)',
            }}
          />
          {/* Active connecting line */}
          <div
            style={{
              position: 'absolute',
              top: '20px',
              left: '10%',
              width: `${((step - 1) / 3) * 80}%`,
              height: '2px',
              background: 'var(--brand)',
              zIndex: 0,
              transform: 'translateY(-50%)',
              transition: 'width 0.4s cubic-bezier(0.4, 0, 0.2, 1)',
            }}
          />

          {[
            { id: 1, label: 'Upload data' },
            { id: 2, label: 'Object' },
            { id: 3, label: 'Map fields' },
            { id: 4, label: 'Run' },
          ].map(s => {
            const isActive = step === s.id;
            const isCompleted = step > s.id;
            return (
              <div
                key={s.id}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  zIndex: 1,
                  position: 'relative',
                  width: '100px',
                }}
              >
                <div
                  style={{
                    width: '40px',
                    height: '40px',
                    borderRadius: '50%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: isCompleted
                      ? 'var(--brand)'
                      : isActive
                        ? 'var(--brand)'
                        : 'var(--bg-elevated)',
                    border: `2px solid ${isActive || isCompleted ? 'transparent' : 'var(--border)'}`,
                    color: isActive || isCompleted ? 'white' : 'var(--text-dim)',
                    boxShadow: isActive ? '0 0 0 6px rgba(56, 189, 248, 0.15)' : 'none',
                    transition: 'all 0.4s cubic-bezier(0.4, 0, 0.2, 1)',
                    fontSize: '16px',
                    fontWeight: 'bold',
                  }}
                >
                  {isCompleted ? '✓' : s.id}
                </div>
                <div
                  style={{
                    fontSize: '13px',
                    fontWeight: isActive ? '600' : '500',
                    color: isActive || isCompleted ? 'var(--text)' : 'var(--text-dim)',
                    position: 'absolute',
                    top: '50px',
                    whiteSpace: 'nowrap',
                    transition: 'all 0.3s ease',
                  }}
                >
                  {s.label}
                </div>
              </div>
            );
          })}
        </div>

        {/* --- STEP 1: UPLOAD --- */}
        {step === STEP_UPLOAD && (
          <div style={{ maxWidth: '600px', margin: '0 auto' }}>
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
                  All processing happens locally in your browser. Data is sent directly to your
                  Salesforce org.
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
        )}

        {/* --- STEP 2: SETUP --- */}
        {step === STEP_SETUP && (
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
        )}

        {/* --- STEP 3: MAPPING --- */}
        {step === STEP_MAP && (
          <div style={{ maxWidth: '1200px', margin: '0 auto' }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '16px',
              }}
            >
              <div>
                <h3 style={{ margin: 0 }}>Define Data Mappings</h3>
                <div style={{ fontSize: '13px', color: 'var(--text-dim)' }}>
                  Drag columns to map them, inject constants, or build formulas.
                </div>
              </div>
              <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                {savedMappings.length > 0 && (
                  <select
                    className="input"
                    onChange={handleLoadMapping}
                    style={{ fontSize: '12px', padding: '4px 8px' }}
                  >
                    <option value="">Load Template...</option>
                    {savedMappings.map(m => (
                      <option key={m.name} value={m.name}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                )}
                <div style={{ display: 'flex', gap: '4px' }}>
                  <input
                    type="text"
                    className="input"
                    placeholder="Template Name"
                    value={mappingName}
                    onChange={e => setMappingName(e.target.value)}
                    style={{ fontSize: '12px', padding: '4px 8px', width: '120px' }}
                  />
                  <button
                    className="btn btn-ghost"
                    onClick={handleSaveMapping}
                    style={{ fontSize: '12px', padding: '4px 8px' }}
                  >
                    Save
                  </button>
                </div>
              </div>
            </div>

            <div className="mapping-split-pane">
              {/* LEFT PANE: Draggable Chips */}
              <div style={{ width: '250px', flexShrink: 0 }}>
                <div
                  style={{
                    position: 'sticky',
                    top: '20px',
                    maxHeight: 'calc(100vh - 200px)',
                    overflowY: 'auto',
                  }}
                >
                  <div
                    className="csv-chips-sidebar"
                    style={{
                      width: '100%',
                      position: 'static',
                      maxHeight: 'none',
                      overflowY: 'visible',
                      top: 'auto',
                    }}
                  >
                    <h4 style={{ margin: '0 0 16px 0', fontSize: '14px' }}>Source Columns</h4>
                    {allSourceFields.map(h => {
                      const isCustom = customSourceFields.some(c => c.name === h);
                      const mapped = isCsvMapped(h);
                      const glowing = hoveredSfField && doesSfUseCsv(hoveredSfField, h);

                      let sample = '';
                      if (isCustom) {
                        const customObj = customSourceFields.find(c => c.name === h);
                        sample = evaluateFormula(customObj.formula, fileData[0] || []);
                      } else {
                        sample = fileData[0]?.[fileHeaders.indexOf(h)] || '';
                      }

                      return (
                        <div
                          key={h}
                          className={`csv-chip ${mapped ? 'is-mapped' : ''} ${glowing ? 'glow' : ''}`}
                          draggable
                          onDragStart={e => handleDragStart(e, h)}
                          onDragEnd={() => setDraggedCsv(null)}
                          onMouseEnter={() => setHoveredCsv(h)}
                          onMouseLeave={() => setHoveredCsv(null)}
                          title={`Sample: ${sample}`}
                          style={{ borderStyle: isCustom ? 'dashed' : 'solid' }}
                        >
                          <div
                            style={{
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              maxWidth: '140px',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '6px',
                            }}
                          >
                            {isCustom && (
                              <span
                                style={{
                                  fontSize: '10px',
                                  background: 'var(--brand)',
                                  color: 'white',
                                  padding: '1px 4px',
                                  borderRadius: '4px',
                                }}
                              >
                                ƒ
                              </span>
                            )}
                            {h}
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                            {mapped && (
                              <span style={{ color: 'var(--success)', fontSize: '14px' }}>✓</span>
                            )}
                            {isCustom && (
                              <button
                                className="btn btn-ghost"
                                style={{
                                  padding: '2px',
                                  fontSize: '10px',
                                  color: 'var(--danger)',
                                  height: '20px',
                                  width: '20px',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                }}
                                onClick={e => handleDeleteCustomField(e, h)}
                                title="Delete custom field"
                              >
                                ✕
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}

                    <div
                      style={{
                        marginTop: '20px',
                        borderTop: '1px solid var(--border)',
                        paddingTop: '16px',
                      }}
                    >
                      {!showCustomFieldForm ? (
                        <button
                          className="btn btn-ghost"
                          style={{ width: '100%', fontSize: '12px' }}
                          onClick={() => setShowCustomFieldForm(true)}
                        >
                          <Icon name="plus" size={14} /> Add formula field
                        </button>
                      ) : (
                        <div
                          style={{
                            background: 'var(--bg-elevated)',
                            padding: '12px',
                            borderRadius: '8px',
                            border: '1px solid var(--border)',
                          }}
                        >
                          <input
                            type="text"
                            className="input"
                            placeholder="Field Name"
                            value={newCustomName}
                            onChange={e => setNewCustomName(e.target.value)}
                            style={{ width: '100%', marginBottom: '8px', fontSize: '12px' }}
                          />
                          <div style={{ position: 'relative' }}>
                            <textarea
                              className="input"
                              placeholder="Formula (e.g. ${FirstName} ${LastName})"
                              value={newCustomFormula}
                              onChange={e =>
                                handleTextareaChange(e, 'custom_field', setNewCustomFormula)
                              }
                              onKeyDown={e =>
                                handleKeyDown(
                                  e,
                                  'custom_field',
                                  newCustomFormula,
                                  setNewCustomFormula
                                )
                              }
                              onBlur={() => setTimeout(() => setAcAnchor(null), 150)}
                              style={{
                                width: '100%',
                                minHeight: '50px',
                                marginBottom: '8px',
                                fontSize: '12px',
                              }}
                            />
                            {acAnchor?.field === 'custom_field' &&
                              (() => {
                                const filtered = allSourceFields.filter(h =>
                                  h.toLowerCase().includes(acAnchor.prefix)
                                );
                                return (
                                  <div
                                    style={{
                                      position: 'absolute',
                                      top: '52px',
                                      left: 0,
                                      background: 'var(--bg-elevated)',
                                      border: '1px solid var(--brand)',
                                      borderRadius: '4px',
                                      zIndex: 100,
                                      maxHeight: '150px',
                                      overflowY: 'auto',
                                      width: '100%',
                                      boxShadow: '0 4px 12px rgba(0,0,0,0.2)',
                                    }}
                                  >
                                    {filtered.map((h, i) => (
                                      <div
                                        key={h}
                                        style={{
                                          padding: '6px 10px',
                                          cursor: 'pointer',
                                          fontSize: '12px',
                                          background:
                                            acAnchor.selectedIndex === i
                                              ? 'var(--brand)'
                                              : 'transparent',
                                          color:
                                            acAnchor.selectedIndex === i ? 'white' : 'var(--text)',
                                        }}
                                        onMouseDown={e => {
                                          e.preventDefault();
                                          insertAutoComplete(
                                            'custom_field',
                                            h,
                                            newCustomFormula,
                                            setNewCustomFormula,
                                            acAnchor.cursor
                                          );
                                        }}
                                      >
                                        {h}
                                      </div>
                                    ))}
                                    {filtered.length === 0 && (
                                      <div
                                        style={{
                                          padding: '6px 10px',
                                          fontSize: '12px',
                                          color: 'var(--text-faint)',
                                        }}
                                      >
                                        No matching columns
                                      </div>
                                    )}
                                  </div>
                                );
                              })()}
                          </div>
                          <div style={{ display: 'flex', gap: '8px' }}>
                            <button
                              className="btn btn-primary"
                              style={{ flex: 1, padding: '4px', fontSize: '12px' }}
                              onClick={handleAddCustomField}
                            >
                              Add
                            </button>
                            <button
                              className="btn btn-ghost"
                              style={{ flex: 1, padding: '4px', fontSize: '12px' }}
                              onClick={() => setShowCustomFieldForm(false)}
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* RIGHT PANE: Drop Zones */}
              <div
                style={{
                  flex: 1,
                  border: '1px solid var(--border)',
                  borderRadius: '8px',
                  overflow: 'hidden',
                  background: 'var(--bg-card)',
                }}
              >
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                  <thead>
                    <tr
                      style={{
                        background: 'var(--bg-elevated)',
                        borderBottom: '1px solid var(--border)',
                      }}
                    >
                      <th style={{ padding: '12px 16px', width: '25%' }}>
                        Target Salesforce Field
                      </th>
                      <th style={{ padding: '12px 16px', width: '25%' }}>Mapping Type</th>
                      <th style={{ padding: '12px 16px', width: '30%' }}>Source / Value</th>
                      <th style={{ padding: '12px 16px', width: '20%' }}>Live Preview</th>
                    </tr>
                  </thead>
                  <tbody>
                    {objectFields
                      .filter(f => {
                        if (['delete', 'hardDelete'].includes(operation)) return f.name === 'Id';
                        return (
                          (f.createable || (operation === 'update' && f.name === 'Id')) &&
                          (showOptionalFields ||
                            (!f.nillable && !f.defaultedOnCreate) ||
                            mapping[f.name]?.value)
                        );
                      })
                      .map((f, idx) => {
                        const isRequired = ['delete', 'hardDelete'].includes(operation)
                          ? f.name === 'Id'
                          : (!f.nillable && !f.defaultedOnCreate && f.createable) ||
                            (operation === 'update' && f.name === 'Id');
                        const mapConfig = mapping[f.name] || { type: 'column', value: '' };
                        const hasValue = !!mapConfig.value;
                        const previewValue = evaluateMapping(mapConfig, fileData[0] || []);

                        const isDragOver = dragOverField === f.name;
                        const isGlowing = hoveredCsv && doesSfUseCsv(f.name, hoveredCsv);

                        return (
                          <tr
                            key={f.name}
                            className={`sf-field-row ${isDragOver ? 'drag-over' : ''} ${isGlowing ? 'glow' : ''}`}
                            onDragOver={e => handleDragOver(e, f.name)}
                            onDragLeave={handleDragLeave}
                            onDrop={e => handleDrop(e, f.name)}
                            onMouseEnter={() => setHoveredSfField(f.name)}
                            onMouseLeave={() => setHoveredSfField(null)}
                            style={{
                              borderBottom: '1px solid var(--border-soft)',
                              background: isRequired && !hasValue ? 'rgba(239, 68, 68, 0.05)' : '',
                            }}
                          >
                            <td style={{ padding: '12px 16px' }}>
                              <div
                                style={{
                                  fontWeight: 'bold',
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '6px',
                                }}
                              >
                                {f.label}
                                {isRequired && (
                                  <span
                                    style={{ color: 'var(--danger)', fontSize: '16px' }}
                                    title="Required Field"
                                  >
                                    *
                                  </span>
                                )}
                              </div>
                              <div style={{ fontSize: '11px', color: 'var(--text-dim)' }}>
                                {f.name} · {f.type}
                              </div>
                            </td>

                            <td style={{ padding: '12px 16px' }}>
                              <select
                                className="input"
                                value={mapConfig.type}
                                onChange={e => handleMapChange(f.name, 'type', e.target.value)}
                                style={{ width: '100%', fontSize: '13px' }}
                              >
                                <option value="column">CSV column</option>
                                <option value="constant">Constant value</option>
                                <option value="formula">Formula</option>
                              </select>
                            </td>

                            <td style={{ padding: '12px 16px' }}>
                              {mapConfig.type === 'column' && (
                                <select
                                  className="input"
                                  value={mapConfig.value}
                                  onChange={e => handleMapChange(f.name, 'value', e.target.value)}
                                  style={{
                                    width: '100%',
                                    borderColor: isDragOver ? 'var(--brand)' : '',
                                  }}
                                >
                                  <option value="">-- Drop Column Here --</option>
                                  {allSourceFields.map(h => (
                                    <option key={h} value={h}>
                                      {h}
                                    </option>
                                  ))}
                                </select>
                              )}

                              {mapConfig.type === 'constant' && (
                                <input
                                  type="text"
                                  className="input"
                                  placeholder="Hardcoded value"
                                  value={mapConfig.value}
                                  onChange={e => handleMapChange(f.name, 'value', e.target.value)}
                                  style={{ width: '100%' }}
                                />
                              )}

                              {mapConfig.type === 'formula' && (
                                <div
                                  style={{
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '6px',
                                    position: 'relative',
                                  }}
                                >
                                  <textarea
                                    className="input"
                                    placeholder="Drop chips here or type e.g. ${FirstName} ${LastName}"
                                    value={mapConfig.value}
                                    onChange={e =>
                                      handleTextareaChange(e, f.name, val =>
                                        handleMapChange(f.name, 'value', val)
                                      )
                                    }
                                    onKeyDown={e =>
                                      handleKeyDown(e, f.name, mapConfig.value, val =>
                                        handleMapChange(f.name, 'value', val)
                                      )
                                    }
                                    onBlur={() => setTimeout(() => setAcAnchor(null), 150)}
                                    style={{
                                      width: '100%',
                                      minHeight: '60px',
                                      fontFamily: 'monospace',
                                      fontSize: '12px',
                                      resize: 'vertical',
                                      borderColor: isDragOver ? 'var(--brand)' : '',
                                    }}
                                  />
                                  {acAnchor?.field === f.name &&
                                    (() => {
                                      const filtered = allSourceFields.filter(h =>
                                        h.toLowerCase().includes(acAnchor.prefix)
                                      );
                                      return (
                                        <div
                                          style={{
                                            position: 'absolute',
                                            top: '65px',
                                            left: 0,
                                            background: 'var(--bg-elevated)',
                                            border: '1px solid var(--brand)',
                                            borderRadius: '4px',
                                            zIndex: 100,
                                            maxHeight: '150px',
                                            overflowY: 'auto',
                                            width: '100%',
                                            boxShadow: '0 4px 12px rgba(0,0,0,0.2)',
                                          }}
                                        >
                                          {filtered.map((h, i) => (
                                            <div
                                              key={h}
                                              style={{
                                                padding: '6px 10px',
                                                cursor: 'pointer',
                                                fontSize: '12px',
                                                background:
                                                  acAnchor.selectedIndex === i
                                                    ? 'var(--brand)'
                                                    : 'transparent',
                                                color:
                                                  acAnchor.selectedIndex === i
                                                    ? 'white'
                                                    : 'var(--text)',
                                              }}
                                              onMouseDown={e => {
                                                e.preventDefault();
                                                insertAutoComplete(
                                                  f.name,
                                                  h,
                                                  mapConfig.value,
                                                  val => handleMapChange(f.name, 'value', val),
                                                  acAnchor.cursor
                                                );
                                              }}
                                            >
                                              {h}
                                            </div>
                                          ))}
                                          {filtered.length === 0 && (
                                            <div
                                              style={{
                                                padding: '6px 10px',
                                                fontSize: '12px',
                                                color: 'var(--text-faint)',
                                              }}
                                            >
                                              No matching columns
                                            </div>
                                          )}
                                        </div>
                                      );
                                    })()}
                                  <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                                    {allSourceFields.slice(0, 5).map(h => (
                                      <button
                                        key={h}
                                        className="btn btn-ghost"
                                        style={{ padding: '2px 6px', fontSize: '10px' }}
                                        onClick={() => insertFormulaVar(f.name, h)}
                                      >
                                        + {h}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </td>

                            <td style={{ padding: '12px 16px' }}>
                              {hasValue ? (
                                <div
                                  style={{
                                    background: 'var(--bg-elevated)',
                                    padding: '6px 10px',
                                    borderRadius: '4px',
                                    border: '1px solid var(--border-soft)',
                                    fontSize: '12px',
                                    fontFamily: 'monospace',
                                    wordBreak: 'break-all',
                                    maxHeight: '100px',
                                    overflowY: 'auto',
                                  }}
                                >
                                  {previewValue || (
                                    <span
                                      style={{ color: 'var(--text-faint)', fontStyle: 'italic' }}
                                    >
                                      empty output
                                    </span>
                                  )}
                                </div>
                              ) : (
                                <span
                                  style={{
                                    color: 'var(--text-faint)',
                                    fontSize: '12px',
                                    fontStyle: 'italic',
                                  }}
                                >
                                  Unmapped
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            </div>

            <div style={{ marginTop: '16px', textAlign: 'center' }}>
              <button
                className="btn btn-ghost"
                onClick={() => setShowOptionalFields(!showOptionalFields)}
              >
                {showOptionalFields ? 'Hide Optional Fields' : 'Show All Optional Fields'}
              </button>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '30px' }}>
              <button className="btn btn-ghost" onClick={() => setStep(STEP_SETUP)}>
                Back
              </button>
              <button className="btn btn-danger" onClick={handleExecute}>
                Confirm & Execute Import
              </button>
            </div>
          </div>
        )}

        {/* --- STEP 4: EXECUTION --- */}
        {step === STEP_EXECUTE && (
          <div
            style={{ maxWidth: '600px', margin: '0 auto', textAlign: 'center', paddingTop: '40px' }}
          >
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
              <div
                className="card"
                style={{ padding: '30px', marginTop: '20px', textAlign: 'left' }}
              >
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
                    <div style={{ fontSize: '13px', color: 'var(--text-dim)' }}>
                      Successful Records
                    </div>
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
        )}
      </div>
    </div>
  );
}
