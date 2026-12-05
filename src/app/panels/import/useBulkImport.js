// Wizard state and actions for Bulk Import: load data, pick object and operation, map
// fields, run Bulk API 2.0 jobs, and download results. Pure logic is in lib/importMapping.js.
import { useState, useEffect } from 'react';
import { useApp } from '../../AppContext.jsx';
import * as storage from '../../../lib/storage.js';
import * as sfClient from '../../../lib/sfClient.js';
import { generateCSV } from '../../../lib/csvParser.js';
import {
  retryRowsFromFailed,
  identityMapping,
  ROLLBACK_OPS,
  dryRun as runDryRunCheck,
  withoutRows,
  keyPrefixMap,
  normalizeTemplate,
} from '../../../lib/importTools.js';
import {
  parseImportText,
  sortFieldsRequiredFirst,
  autoMapFields,
  validateMapping,
  buildOutputRows,
  chunkRowsBySize,
} from '../../../lib/importMapping.js';
import {
  resolveNameLookupsFor,
  saveRollbackFor,
  splitJobIds,
  fetchJobResults,
  waitForJob,
  templateCsv,
} from './importSteps.js';
import { downloadBlob } from '../../../lib/exportUtils.js';

export const STEP_UPLOAD = 1;
export const STEP_SETUP = 2;
export const STEP_MAP = 3;
export const STEP_EXECUTE = 4;

const MAPPINGS_KEY = 'sf_import_mappings_v2';

export function useBulkImport({ templateName = null } = {}) {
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
  const [savedMappings, setSavedMappings] = useState([]); // import templates
  const [pendingTemplate, setPendingTemplate] = useState(templateName);
  const [lookupTargets, setLookupTargets] = useState({}); // object → {nameField, externalIds}
  const [keyPrefixes, setKeyPrefixes] = useState({});

  // Safety options (Map step)
  const [saveRollback, setSaveRollback] = useState(true);
  const [skipInvalid, setSkipInvalid] = useState(false);
  const [dryRunResult, setDryRunResult] = useState(null);

  // Execution
  const [jobId, setJobId] = useState(null);
  const [jobStatus, setJobStatus] = useState(null);
  const [polling, setPolling] = useState(false);
  const [results, setResults] = useState(null);

  // Templates live in extension storage (so settings backups include them). Mappings
  // saved by older versions in localStorage are moved over once.
  useEffect(() => {
    (async () => {
      try {
        const legacy = JSON.parse(localStorage.getItem(MAPPINGS_KEY) || '[]');
        for (const t of legacy) {
          const n = normalizeTemplate(t);
          if (n) await storage.saveImportTemplate(n);
        }
        if (legacy.length) localStorage.removeItem(MAPPINGS_KEY);
      } catch {
        /* ignore a corrupt legacy entry */
      }
      const list = (await storage.getImportTemplates()).map(normalizeTemplate).filter(Boolean);
      setSavedMappings(list);
    })();
  }, []);

  useEffect(() => {
    getActiveOrg().then(o => {
      setOrg(o);
      if (o) {
        sfClient
          .describeGlobal(o)
          .then(res => {
            setObjects(res.sobjects.sort((a, b) => a.name.localeCompare(b.name)));
            setKeyPrefixes(keyPrefixMap(res.sobjects));
          })
          .catch(err => toast(`Error loading objects: ${err.message}`, 'error'));
      }
    });
  }, [getActiveOrg, toast]);

  const saveMappingTemplate = async name => {
    const list = await storage.saveImportTemplate({
      name,
      object: selectedObject,
      operation,
      externalIdField,
      mapping,
      customFields: customSourceFields,
    });
    setSavedMappings(list.map(normalizeTemplate).filter(Boolean));
  };

  const deleteMappingTemplate = async name => {
    const list = await storage.deleteImportTemplate(name);
    setSavedMappings(list.map(normalizeTemplate).filter(Boolean));
  };

  /** Describe the object and move to mapping, optionally with a template's mapping. */
  const goToMapping = async ({ object, op, headers, template }) => {
    const desc = await sfClient.describeSObject(org, object);
    const sortedFields = sortFieldsRequiredFirst(desc.fields);
    setObjectFields(sortedFields);
    setMapping(template ? template.mapping : autoMapFields(sortedFields, headers, op));
    setDryRunResult(null);
    setStep(STEP_MAP);
  };

  /** Apply a template to the loaded data: object, operation, options and mapping. */
  const applyTemplate = async (tpl, headers = fileHeaders) => {
    const t = normalizeTemplate(tpl);
    if (!t || !org) return;
    setSelectedObject(t.object);
    setOperation(t.operation);
    setExternalIdField(t.externalIdField);
    setCustomSourceFields(t.customFields);
    try {
      await goToMapping({ object: t.object, op: t.operation, headers, template: t });
      const missing = Object.values(t.mapping)
        .filter(c => (c.type === 'column' || c.type === 'lookup') && c.value)
        .map(c => c.value)
        .filter(col => !headers.includes(col) && !t.customFields.some(f => f.name === col));
      toast(
        missing.length
          ? `Template "${t.name}" applied. Missing columns: ${missing.join(', ')}`
          : `Template "${t.name}" applied.`,
        missing.length ? 'warning' : 'success'
      );
    } catch (err) {
      toast(`Couldn't apply template: ${err.message}`, 'error');
    }
  };

  // ---------- Step 1: data ----------
  const processRawData = (text, isJson) => {
    try {
      const { headers, rows } = parseImportText(text, isJson);
      setFileHeaders(headers);
      setFileData(rows);
      setStep(STEP_SETUP);
      toast(`Loaded ${rows.length} rows.`, 'success');
      // Opened from "Run import template" in the command palette.
      const tpl = pendingTemplate && savedMappings.find(t => t.name === pendingTemplate);
      if (tpl) {
        setPendingTemplate(null);
        applyTemplate(tpl, headers);
      }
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
      await goToMapping({ object: selectedObject, op: operation, headers: fileHeaders });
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
      downloadBlob(templateCsv(desc.fields), `${selectedObject}_Template.csv`, 'text/csv');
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
        ...(fieldName === 'type' && !(prev[sfField]?.type === 'column' && value === 'lookup')
          ? { value: '' }
          : {}),
      },
    }));
  };

  /** Lookup targets: the parent object's name field and external ID fields. */
  const loadLookupTarget = async field => {
    const target = field.referenceTo?.[0];
    if (!target || lookupTargets[target]) return;
    try {
      const desc = await sfClient.describeSObject(org, target);
      const nameField = desc.fields.find(f => f.nameField)?.name || null;
      const externalIds = desc.fields.filter(f => f.externalId).map(f => f.name);
      setLookupTargets(prev => ({ ...prev, [target]: { nameField, externalIds } }));
    } catch (err) {
      toast(`Couldn't describe ${target}: ${err.message}`, 'error');
    }
  };

  const insertFormulaVar = (sfField, varName) => {
    const current = mapping[sfField]?.value || '';
    handleMapChange(sfField, 'value', current + `\${${varName}}`);
  };

  // ---------- Step 4: run ----------
  const waitForIngestJob = (id, part) => waitForJob(org, id, s => setJobStatus(`${s}${part}`));

  /** Resolve lookups mapped by name. Returns lookupMaps, or null if the user stopped. */
  const resolveNameLookups = () =>
    resolveNameLookupsFor({
      org,
      mapping,
      objectFields,
      lookupTargets,
      rows: fileData,
      headers: fileHeaders,
      customFields: customSourceFields,
      onStatus: setJobStatus,
    });

  /** Build the upload rows (resolving name lookups first). */
  const buildUpload = async () => {
    const lookupMaps = await resolveNameLookups();
    if (!lookupMaps) return null;
    return buildOutputRows({
      mapping,
      rows: fileData,
      headers: fileHeaders,
      customFields: customSourceFields,
      fields: objectFields,
      lookupMaps,
    });
  };

  /** Check every row against the describe without calling Salesforce (name lookups excepted). */
  const runDryRun = async () => {
    const problem = validateMapping({ mapping, operation, fields: objectFields });
    if (problem) {
      toast(problem, 'error');
      return null;
    }
    try {
      const output = await buildUpload();
      setJobStatus(null);
      if (!output) return null;
      const result = runDryRunCheck(output, objectFields, { operation, keyPrefixes });
      setDryRunResult(result);
      toast(
        result.badRows.size
          ? `${result.badRows.size.toLocaleString()} of ${result.checked.toLocaleString()} rows have problems.`
          : `All ${result.checked.toLocaleString()} rows look valid.`,
        result.badRows.size ? 'warning' : 'success'
      );
      return result;
    } catch (err) {
      setJobStatus(null);
      toast(`Check failed: ${err.message}`, 'error');
      return null;
    }
  };

  /** Save a CSV of the current values the job will change. False if the user stopped. */
  const saveRollbackFile = output =>
    saveRollbackFor({
      org,
      output,
      objectFields,
      operation,
      selectedObject,
      onStatus: setJobStatus,
    });

  const handleExecute = async () => {
    const problem = validateMapping({ mapping, operation, fields: objectFields });
    if (problem) {
      toast(problem, 'error');
      return;
    }
    let outputRows;
    try {
      outputRows = await buildUpload();
    } catch (err) {
      toast(`Couldn't prepare the upload: ${err.message}`, 'error');
      return;
    } finally {
      setJobStatus(null);
    }
    if (!outputRows) return;
    if (skipInvalid) {
      const check = runDryRunCheck(outputRows, objectFields, { operation, keyPrefixes });
      setDryRunResult(check);
      outputRows = withoutRows(outputRows, check.badRows);
      if (outputRows.length < 2) {
        toast('Every row has a problem; nothing to import.', 'error');
        return;
      }
    }
    const rowCount = outputRows.length - 1;

    const opLabel = { hardDelete: 'Hard delete', delete: 'Delete' }[operation] || operation;
    const ok = await confirmWrite({
      org,
      title: `${opLabel} ${rowCount.toLocaleString()} ${selectedObject} record(s)?`,
      summary: `Bulk API ${operation} into ${selectedObject} in ${org.label}.${
        operation === 'hardDelete'
          ? ' Hard-deleted records skip the Recycle Bin and cannot be recovered.'
          : ''
      }`,
      actionLabel: `Run ${operation}`,
      always: operation === 'hardDelete',
    });
    if (!ok) return;

    setStep(STEP_EXECUTE);
    setPolling(true);
    if (saveRollback && ROLLBACK_OPS.has(operation)) {
      try {
        if (!(await saveRollbackFile(outputRows))) {
          setPolling(false);
          setStep(STEP_MAP);
          return;
        }
      } catch (err) {
        setPolling(false);
        setStep(STEP_MAP);
        toast(`${err.message}. Nothing was imported.`, 'error');
        return;
      }
    }
    const chunks = chunkRowsBySize(outputRows[0], outputRows.slice(1));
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
          records: rowCount,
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

  const jobIds = () => splitJobIds(jobId);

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
      downloadBlob(
        await fetchJobResults(org, jobIds(), type),
        `${org.label}_${selectedObject}_${type}_results.csv`,
        'text/csv'
      );
    } catch (err) {
      toast(`Download failed: ${err.message}`, 'error');
    }
  };

  /** Load the failed rows of the last run back into the wizard, ready to fix and re-run. */
  const retryFailed = async () => {
    try {
      let headers = null;
      const rows = [];
      const errors = [];
      for (const id of jobIds()) {
        const part = retryRowsFromFailed(await sfClient.getBulkIngestJobFailedResults(org, id));
        if (!part.rows.length) continue;
        headers ||= part.headers;
        rows.push(...part.rows);
        errors.push(...part.errors);
      }
      if (!rows.length) {
        toast('No failed rows to re-run.', 'info');
        return;
      }
      setFile({ name: `failed rows (${rows.length})`, size: 0 });
      setFileHeaders(headers);
      setFileData(rows);
      setCustomSourceFields([]);
      setMapping(identityMapping(headers, objectFields));
      setJobId(null);
      setResults(null);
      setJobStatus(null);
      setDryRunResult({
        issues: errors
          .map((message, row) => ({ row, field: 'Salesforce', message }))
          .filter(i => i.message)
          .slice(0, 500),
        badRows: new Set(),
        checked: rows.length,
        truncated: errors.length > 500,
        fromServer: true,
      });
      setStep(STEP_MAP);
      toast(
        `Loaded ${rows.length} failed row(s). Fix the mapping or data, then run again.`,
        'success'
      );
    } catch (err) {
      toast(`Couldn't load failed rows: ${err.message}`, 'error');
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
    setDryRunResult(null);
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
    deleteMappingTemplate,
    applyTemplate,
    pendingTemplate,
    lookupTargets,
    loadLookupTarget,
    saveRollback,
    setSaveRollback,
    skipInvalid,
    setSkipInvalid,
    dryRunResult,
    runDryRun,
    retryFailed,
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
