// Running a query tab: REST or Bulk API, explain plans, and committing grid edits.
// Pulled out of QueryTabContent so the component is mostly layout.
import { useRef } from 'react';
import * as storage from '../../../lib/storage.js';
import * as sfClient from '../../../lib/sfClient.js';
import * as exportUtils from '../../../lib/exportUtils.js';
import { coerceFieldValue } from '../../../lib/fieldValues.js';
import { blankComments } from '../../editor/editorCore.js';
import { exportFilenameBase } from './shared.js';

export function useQueryRun({
  tab,
  org,
  updateTab,
  updateTabState,
  loadSidebarData,
  toast,
  toastWrite,
  confirmWrite,
  setRunning,
  getStatementInfo,
  getStatementToRun,
  withBinds,
  errorRangeFor,
  ensureSObjectDescribe,
}) {
  // One in-flight run per tab; Cancel aborts the request (and the bulk job, if any).
  const runCtrlRef = useRef(null);
  const handleCancel = () => runCtrlRef.current?.abort();

  const handleExplain = async () => {
    const soql = getStatementToRun();
    if (!soql) return;
    setRunning(true);
    updateTabState({ error: null, explainData: null });
    try {
      const explainData = await sfClient.explainQuery(org, soql);
      updateTabState({ explainData });
    } catch (e) {
      updateTabState({ error: e.message || 'Explain Plan failed.' });
    } finally {
      setRunning(false);
    }
  };

  const handleRun = async () => {
    const info = getStatementInfo();
    const raw = blankComments(info.text).trim();
    if (!raw) return;
    const soql = withBinds(raw);
    if (!soql) return;

    const ctrl = new AbortController();
    runCtrlRef.current = ctrl;
    const { signal } = ctrl;
    const isAbort = e => e?.name === 'AbortError' || signal.aborted;
    setRunning(true);
    updateTabState({ error: null, errorRange: null, explainData: null, bulkStatus: null });
    const start = performance.now();

    if (tab.state.bulkMode) {
      // Ask where to save first: the file picker needs the click that started the run.
      // Results then stream to disk page by page instead of piling up in memory.
      const sink = await exportUtils.openFileSink(
        exportFilenameBase(soql, org) + '.csv',
        'text/csv;charset=utf-8'
      );
      if (!sink) {
        setRunning(false);
        runCtrlRef.current = null;
        return;
      }
      updateTabState({ bulkStatus: 'Starting Bulk Job...' });
      let job = null;
      try {
        job = await sfClient.createBulkQueryJob(org, soql);
        let status = job;
        while (status.state === 'UploadComplete' || status.state === 'InProgress') {
          await new Promise((r, reject) => {
            const t = setTimeout(r, 2000);
            signal.addEventListener('abort', () => {
              clearTimeout(t);
              reject(new DOMException('Cancelled', 'AbortError'));
            });
          });
          status = await sfClient.getBulkQueryJobStatus(org, job.id, { signal });
          updateTabState({
            bulkStatus: `Bulk Job ${status.state}... (${status.numberRecordsProcessed || 0} processed)`,
          });
        }
        if (status.state === 'JobComplete') {
          updateTabState({ bulkStatus: 'JobComplete. Downloading results...' });
          let rows = 0;
          await sfClient.getBulkQueryJobResults(org, job.id, {
            signal,
            onChunk: chunk => sink.write(chunk),
            onPage: (p, n) => {
              rows += n;
              updateTabState({
                bulkStatus: `Downloading results… (page ${p}, ${rows.toLocaleString()} rows)`,
              });
            },
          });
          await sink.close();
          updateTabState({
            bulkStatus:
              sink.kind === 'file'
                ? `Saved ${rows.toLocaleString()} rows as CSV.`
                : 'Downloaded as CSV.',
            durationMs: Math.round(performance.now() - start),
          });
        } else {
          throw new Error(`Bulk Job Failed: ${status.errorMessage || status.state}`);
        }
      } catch (e) {
        await sink.abort();
        if (isAbort(e)) {
          if (job?.id) await sfClient.abortBulkQueryJob(org, job.id).catch(() => {});
          updateTabState({ bulkStatus: 'Bulk job cancelled.' });
        } else {
          updateTabState({ error: e.message || 'Bulk Query failed.', bulkStatus: null });
        }
      } finally {
        setRunning(false);
        runCtrlRef.current = null;
      }
      return;
    }

    try {
      const page = await sfClient.query(org, soql, {
        tooling: tab.state.tooling,
        includeDeleted: tab.state.includeDeleted,
        signal,
      });
      const durationMs = Math.round(performance.now() - start);

      let name = tab.name;
      const m = soql.match(/\bFROM\s+([A-Za-z_][A-Za-z0-9_]*)/i);
      if (m && tab.name.startsWith('Query ')) name = m[1];

      updateTab({ name });
      updateTabState({
        records: page.records || [],
        nextRecordsUrl: page.nextRecordsUrl || null,
        totalSize: page.totalSize ?? (page.records ? page.records.length : 0),
        lastSoql: soql,
        sortCol: null,
        sortDir: 1,
        durationMs,
        error: null,
        pendingEdits: {},
        pendingDeletes: new Set(),
        rowErrors: {},
      });

      await storage.pushHistory({
        id: crypto.randomUUID(),
        orgId: org.id,
        soql: info.text,
        rowCount: page.totalSize ?? (page.records ? page.records.length : 0),
        ranAt: Date.now(),
        durationMs,
        success: true,
      });
      loadSidebarData();

      const mMatch = soql.match(/\bFROM\s+([A-Za-z_][A-Za-z0-9_]*)/i);
      if (mMatch) ensureSObjectDescribe(mMatch[1]);
    } catch (e) {
      if (isAbort(e)) {
        updateTabState({ error: 'Query cancelled.' });
        return;
      }
      updateTabState({
        error: e.message || 'Query failed.',
        errorRange: errorRangeFor(e.message, info),
        records: [],
        nextRecordsUrl: null,
      });
      await storage.pushHistory({
        id: crypto.randomUUID(),
        orgId: org.id,
        soql: info.text,
        rowCount: 0,
        ranAt: Date.now(),
        durationMs: Math.round(performance.now() - start),
        success: false,
        error: e.message,
      });
      loadSidebarData();
    } finally {
      setRunning(false);
      runCtrlRef.current = null;
    }
  };

  const handleCommit = async () => {
    const objMatch = tab.state.lastSoql.match(/\bFROM\s+([A-Za-z_][A-Za-z0-9_]*)/i);
    const objectName = objMatch ? objMatch[1] : null;
    if (!objectName) return;

    const editIds = Object.keys(tab.state.pendingEdits);
    const deleteIds = Array.from(tab.state.pendingDeletes);
    const ok = await confirmWrite({
      org,
      title: `Save changes to ${org.label}?`,
      summary: [
        editIds.length && `Update ${editIds.length} ${objectName} record(s)`,
        deleteIds.length && `Delete ${deleteIds.length} ${objectName} record(s)`,
      ]
        .filter(Boolean)
        .join(' and '),
    });
    if (!ok) return;

    setRunning(true);
    const describe = await ensureSObjectDescribe(objectName);
    const fieldDef = name =>
      describe?.fields?.find(f => f.name === name) || { name, type: 'string' };
    const byId = new Map(tab.state.records.map(r => [r.Id, r]));
    const newRowErrors = { ...(tab.state.rowErrors || {}) };
    const newPendingEdits = { ...tab.state.pendingEdits };
    const newPendingDeletes = new Set(tab.state.pendingDeletes);
    let newRecords = [...tab.state.records];
    let newTotalSize = tab.state.totalSize;
    let successCount = 0;
    let errorCount = 0;

    // Convert typed values to each field's API type before sending.
    const changes = [];
    for (const id of editIds) {
      try {
        const fields = {};
        const before = {};
        for (const [col, val] of Object.entries(tab.state.pendingEdits[id])) {
          fields[col] = coerceFieldValue(fieldDef(col), val);
          before[col] = byId.get(id)?.[col] ?? null;
        }
        changes.push({ id, fields, before });
      } catch (e) {
        newRowErrors[id] = e.message;
        errorCount++;
      }
    }

    try {
      if (changes.length) {
        const results = await sfClient.updateRecords(org, objectName, changes);
        for (const r of results) {
          if (r.success) {
            const c = changes.find(x => x.id === r.id);
            newRecords = newRecords.map(rec => (rec.Id === r.id ? { ...rec, ...c.fields } : rec));
            delete newPendingEdits[r.id];
            delete newRowErrors[r.id];
            successCount++;
          } else {
            newRowErrors[r.id] = r.error;
            errorCount++;
          }
        }
      }
      if (deleteIds.length) {
        const results = await sfClient.deleteRecords(org, deleteIds, {
          audit: {
            objectName,
            deleted: deleteIds.map(id => ({ id, before: byId.get(id) || null })),
          },
        });
        for (const r of results) {
          if (r.success) {
            newRecords = newRecords.filter(rec => rec.Id !== r.id);
            newTotalSize--;
            newPendingDeletes.delete(r.id);
            delete newRowErrors[r.id];
            successCount++;
          } else {
            newRowErrors[r.id] = r.error;
            errorCount++;
          }
        }
      }
    } catch (e) {
      toast(e.message, 'error');
    }

    updateTabState({
      records: newRecords,
      pendingEdits: newPendingEdits,
      pendingDeletes: newPendingDeletes,
      rowErrors: newRowErrors,
      totalSize: newTotalSize,
    });
    if (errorCount === 0 && successCount > 0) {
      toastWrite(`Saved ${successCount} change(s). Undo from the Change log.`);
    } else if (errorCount > 0) {
      (successCount ? toastWrite : toast)(
        `${successCount} saved, ${errorCount} failed. Hover the red rows for the reason.`,
        successCount ? 'warning' : 'error'
      );
    }
    setRunning(false);
  };

  return { handleRun, handleCancel, handleExplain, handleCommit, runCtrlRef };
}
