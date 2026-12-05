// Bulk API 2.0: query jobs (streamed results) and ingest jobs.
import { authedFetch, apiVersion } from '../sfClient.js';

// ---------- Bulk API v2 ----------
export async function createBulkQueryJob(org, soql) {
  const v = await apiVersion(org);
  return authedFetch(org, `/services/data/${v}/jobs/query`, {
    method: 'POST',
    body: {
      operation: 'query',
      query: soql,
    },
  });
}

export async function getBulkQueryJobStatus(org, jobId, { signal } = {}) {
  const v = await apiVersion(org);
  return authedFetch(org, `/services/data/${v}/jobs/query/${jobId}`, { signal });
}

/** Stop a running Bulk API query job on the server. */
export async function abortBulkQueryJob(org, jobId) {
  const v = await apiVersion(org);
  return authedFetch(org, `/services/data/${v}/jobs/query/${jobId}`, {
    method: 'PATCH',
    body: { state: 'Aborted' },
  });
}

/** Stop a Bulk API ingest job on the server. */
export async function abortBulkIngestJob(org, jobId) {
  const v = await apiVersion(org);
  return authedFetch(org, `/services/data/${v}/jobs/ingest/${jobId}/`, {
    method: 'PATCH',
    body: { state: 'Aborted' },
  });
}

/**
 * Downloads ALL results of a Bulk API 2.0 query job.
 * Results are paged: each response carries a `Sforce-Locator` header pointing at the
 * next page, and the literal string "null" when there are no more pages. Every page
 * repeats the CSV header row, so only the first one is kept.
 *
 * Pass `onChunk(text)` to stream: each page is handed over as it arrives and nothing is
 * kept in memory (use it with `exportUtils.openFileSink`). Without it, the whole CSV is
 * returned as one string.
 * @returns {Promise<string|{pages: number, records: number}>}
 */
export async function getBulkQueryJobResults(org, jobId, { onPage, onChunk, signal } = {}) {
  const v = await apiVersion(org);
  const chunks = onChunk ? null : [];
  let locator = null;
  let page = 0;
  let records = 0;
  let endsWithNewline = true;
  do {
    const qs = new URLSearchParams({ maxRecords: '50000' });
    if (locator) qs.set('locator', locator);
    const res = await authedFetch(org, `/services/data/${v}/jobs/query/${jobId}/results?${qs}`, {
      raw: true,
      signal,
      headers: { Accept: 'text/csv' },
    });
    if (!res.ok)
      throw new Error(`Failed to fetch bulk results (page ${page + 1}, HTTP ${res.status})`);
    let text = await res.text();
    if (page > 0) {
      const nl = text.indexOf('\n');
      text = nl === -1 ? '' : text.slice(nl + 1);
    }
    if (text) {
      const piece = page > 0 && !endsWithNewline ? '\n' + text : text;
      endsWithNewline = /\n$/.test(text);
      if (onChunk) await onChunk(piece);
      else chunks.push(piece);
    }
    locator = res.headers.get('Sforce-Locator');
    page++;
    const n = Number(res.headers.get('Sforce-NumberOfRecords')) || 0;
    records += n;
    if (onPage) onPage(page, n);
  } while (locator && locator !== 'null');
  return onChunk ? { pages: page, records } : chunks.join('');
}

export async function createBulkIngestJob(org, object, operation, externalIdFieldName = null) {
  const v = await apiVersion(org);
  const body = {
    object,
    operation,
    contentType: 'CSV',
    lineEnding: 'CRLF',
  };
  if (externalIdFieldName && operation === 'upsert') {
    body.externalIdFieldName = externalIdFieldName;
  }
  return authedFetch(org, `/services/data/${v}/jobs/ingest/`, {
    method: 'POST',
    body,
    audit: false,
  });
}

export async function uploadBulkIngestData(org, jobId, csvData) {
  const v = await apiVersion(org);
  const res = await authedFetch(org, `/services/data/${v}/jobs/ingest/${jobId}/batches`, {
    method: 'PUT',
    raw: true,
    rawBody: true,
    audit: false,
    headers: {
      'Content-Type': 'text/csv; charset=UTF-8',
      Accept: 'application/json',
    },
    body: csvData,
  });
  if (!res.ok) {
    let err = '';
    try {
      err = await res.text();
    } catch (e) {}
    throw new Error(`Failed to upload bulk data: ${err}`);
  }
  return true;
}

export async function closeBulkIngestJob(org, jobId) {
  const v = await apiVersion(org);
  return authedFetch(org, `/services/data/${v}/jobs/ingest/${jobId}/`, {
    method: 'PATCH',
    body: { state: 'UploadComplete' },
    audit: false,
  });
}

export async function getBulkIngestJobStatus(org, jobId) {
  const v = await apiVersion(org);
  return authedFetch(org, `/services/data/${v}/jobs/ingest/${jobId}/`);
}

export async function getBulkIngestJobSuccessfulResults(org, jobId) {
  const v = await apiVersion(org);
  const res = await authedFetch(
    org,
    `/services/data/${v}/jobs/ingest/${jobId}/successfulResults/`,
    {
      raw: true,
      headers: { Accept: 'text/csv' },
    }
  );
  if (!res.ok) throw new Error('Failed to fetch successful results');
  return res.text();
}

export async function getBulkIngestJobFailedResults(org, jobId) {
  const v = await apiVersion(org);
  const res = await authedFetch(org, `/services/data/${v}/jobs/ingest/${jobId}/failedResults/`, {
    raw: true,
    headers: { Accept: 'text/csv' },
  });
  if (!res.ok) throw new Error('Failed to fetch failed results');
  return res.text();
}

export async function getBulkIngestJobUnprocessedRecords(org, jobId) {
  const v = await apiVersion(org);
  const res = await authedFetch(
    org,
    `/services/data/${v}/jobs/ingest/${jobId}/unprocessedrecords/`,
    {
      raw: true,
      headers: { Accept: 'text/csv' },
    }
  );
  if (!res.ok) throw new Error('Failed to fetch unprocessed records');
  return res.text();
}
