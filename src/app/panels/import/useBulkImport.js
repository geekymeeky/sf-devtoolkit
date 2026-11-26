// Wizard state and actions for Bulk Import: load data, pick object and operation, map
// fields, run Bulk API 2.0 jobs, and download results. Pure logic is in lib/importMapping.js.
import { useState, useEffect } from 'react';
import { useApp } from '../../AppContext.jsx';
import * as storage from '../../../lib/storage.js';
import * as sfClient from '../../../lib/sfClient.js';
import { generateCSV } from '../../../lib/csvParser.js';
import {
  parseImportText,
  sortFieldsRequiredFirst,
  autoMapFields,
  isRequiredField,
  validateMapping,
  buildOutputRows,
  chunkRowsBySize,
} from '../../../lib/importMapping.js';

export const STEP_UPLOAD = 1;
export const STEP_SETUP = 2;
export const STEP_MAP = 3;
export const STEP_EXECUTE = 4;

const MAPPINGS_KEY = 'sf_import_mappings_v2';

function downloadCsv(data, filename) {
  const blob = new Blob([data], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function useBulkImport() {
  const { getActiveOrg, toast, confirmWrite } = useApp();
  const [org, setOrg] = useState(null);
  const [step, setStep] = useState(STEP_UPLOAD);

  // Data
  const [file, setFile] = useState(null);
  const [inputMethod, setInputMethod] = useState('upload'); // 'upload' or 'paste'
  const [pastedData, setPastedData] = useState('');
  const [fileHeaders, setFileHeaders] = useState([]);
  const [fileData, setFileData] = useState([]); // array of string arrays

  // Setup
  const [objects, setObjects] = useState([]);
  const [selectedObject, setSelectedObject] = useState('');
  const [operation, setOperation] = useState('insert');
  const [externalIdField, setExternalIdField] = useState('');

  // Mapping
  const [objectFields, setObjectFields] = useState([]);
  const [mapping, setMapping] = useState({});
  const [customSourceFields, setCustomSourceFields] = useState([]);
  const [savedMappings, setSavedMappings] = useState([]);

  // Execution
  const [jobId, setJobId] = useState(null);
  const [jobStatus, setJobStatus] = useState(null);
  const [polling, setPolling] = useState(false);
  const [results, setResults] = useState(null);

  useEffect(() => {
    try {
      const stored = localStorage.getItem(MAPPINGS_KEY);
      if (stored) setSavedMappings(JSON.parse(stored));
    } catch {
      /* ignore a corrupt entry */
    }
  }, []);

  useEffect(() => {
    getActiveOrg().then(o => {
      setOrg(o);
      if (o) {
        sfClient
          .describeGlobal(o)
          .then(res => setObjects(res.sobjects.sort((a, b) => a.name.localeCompare(b.name))))
          .catch(err => toast(`Error loading objects: ${err.message}`, 'error'));
      }
    });
  }, [getActiveOrg, toast]);

  const saveMappingTemplate = name => {
    const next = [
      ...savedMappings.filter(m => m.name !== name),
      { name, object: selectedObject, mapping },
    ];
    setSavedMappings(next);
    localStorage.setItem(MAPPINGS_KEY, JSON.stringify(next));
  };

  // ---------- Step 1: data ----------
  const processRawData = (text, isJson) => {
    try {
      const { headers, rows } = parseImportText(text, isJson);
      setFileHeaders(headers);
      setFileData(rows);
      setStep(STEP_SETUP);
      toast(`Loaded ${rows.length} rows.`, 'success');
    } catch (err) {
      toast(`Error parsing data: ${err.message}`, 'error');
      setFile(null);
      throw err;
    }
  };

  const handleFileUpload = e => {
    const f = e.target.files?.[0];
    if (!f) return;
    if (f.size > 50 * 1024 * 1024)
      toast('Warning: Files over 50MB might slow down the browser.', 'warn');
    setFile(f);
    const reader = new FileReader();
    reader.onload = evt => {
      try {
        processRawData(evt.target.result, f.name.toLowerCase().endsWith('.json'));
      } catch {
        /* reported by processRawData */
      }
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
    } catch {
      /* reported by processRawData */
    }
  };

  // ---------- Step 2: object and operation ----------
  const handleSetupNext = async () => {
    if (!selectedObject) {
      toast('Please select a target object.', 'error');
      return;
    }
    if (operation === 'upsert' && !externalIdField) {
      toast('Please specify an External ID field for Upsert.', 'error');
      return;
    }
    try {
      const desc = await sfClient.describeSObject(org, selectedObject);
      const sortedFields = sortFieldsRequiredFirst(desc.fields);
      setObjectFields(sortedFields);
      setMapping(autoMapFields(sortedFields, fileHeaders, operation));
      setStep(STEP_MAP);
    } catch (err) {
      toast(`Error describing object: ${err.message}`, 'error');
    }
  };

  const downloadTemplate = async () => {
    if (!selectedObject) {
      toast('Select an object first', 'error');
      return;
    }
    try {
      const desc = await sfClient.describeSObject(org, selectedObject);
      const reqFields = desc.fields.filter(isRequiredField).map(f => f.name);
      const optFields = desc.fields
        .filter(f => !reqFields.includes(f.name) && f.createable)
        .map(f => f.name);
      downloadCsv(generateCSV([[...reqFields, ...optFields]]), `${selectedObject}_Template.csv`);
    } catch (err) {
      toast(`Failed to create template: ${err.message}`, 'error');
    }
  };

  // ---------- Step 3: mapping ----------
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

  // ---------- Step 4: run ----------
  const waitForIngestJob = async (id, part) => {
    for (;;) {
      const status = await sfClient.getBulkIngestJobStatus(org, id);
      setJobStatus(`${status.state}${part}`);
      if (['JobComplete', 'Failed', 'Aborted'].includes(status.state)) return status;
      await new Promise(r => setTimeout(r, 3000));
    }
  };

  const handleExecute = async () => {
    const problem = validateMapping({ mapping, operation, fields: objectFields });
    if (problem) {
      toast(problem, 'error');
      return;
    }
    const outputRows = buildOutputRows({
      mapping,
      rows: fileData,
      headers: fileHeaders,
      customFields: customSourceFields,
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

    const chunks = chunkRowsBySize(outputRows[0], outputRows.slice(1));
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

  const jobIds = () =>
    String(jobId || '')
      .split(',')
      .map(x => x.trim())
      .filter(Boolean);

  const cancelImport = async () => {
    for (const id of jobIds()) await sfClient.abortBulkIngestJob(org, id).catch(() => {});
    toast(
      'Asked Salesforce to abort the job. Records already processed stay processed.',
      'warning'
    );
  };

  const downloadResults = async type => {
    if (!jobId) return;
    try {
      const fetchOne = id =>
        type === 'success'
          ? sfClient.getBulkIngestJobSuccessfulResults(org, id)
          : type === 'failed'
            ? sfClient.getBulkIngestJobFailedResults(org, id)
            : sfClient.getBulkIngestJobUnprocessedRecords(org, id);
      let data = '';
      for (const [i, id] of jobIds().entries()) {
        let part = await fetchOne(id);
        if (i > 0) part = part.slice(part.indexOf('\n') + 1); // drop repeated header
        if (data && part && !data.endsWith('\n')) data += '\n';
        data += part;
      }
      downloadCsv(data, `${org.label}_${selectedObject}_${type}_results.csv`);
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

  return {
    toast,
    org,
    step,
    setStep,
    file,
    inputMethod,
    setInputMethod,
    pastedData,
    setPastedData,
    fileHeaders,
    fileData,
    objects,
    selectedObject,
    setSelectedObject,
    operation,
    setOperation,
    externalIdField,
    setExternalIdField,
    objectFields,
    mapping,
    setMapping,
    customSourceFields,
    setCustomSourceFields,
    savedMappings,
    saveMappingTemplate,
    jobId,
    jobStatus,
    polling,
    results,
    handleFileUpload,
    handlePasteSubmit,
    handleSetupNext,
    downloadTemplate,
    handleMapChange,
    insertFormulaVar,
    handleExecute,
    cancelImport,
    downloadResults,
    reset,
  };
}
