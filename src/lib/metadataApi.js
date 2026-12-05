// src/lib/metadataApi.js
// package.xml generation and Metadata API (SOAP) retrieve / deploy, straight from the
// browser to the org. Retrieve returns a zip that deploy accepts as-is (singlePackage),
// so no zip library is needed to move metadata between orgs.

import * as storage from './storage.js';
import { authedFetch, apiVersion, SfApiError } from './sfClient.js';

export const xmlEscape = v =>
  String(v ?? '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]
  );
const xmlUnescape = v =>
  String(v ?? '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');

/**
 * @param {Map<string, Set<string>>} manifest  type -> members ("*" = all)
 * @param {string} version  e.g. "66.0" or "v66.0"
 */
export function buildPackageXml(manifest, version) {
  const v = String(version).replace(/^v/, '');
  let xml = `<?xml version="1.0" encoding="UTF-8"?>\n<Package xmlns="http://soap.sforce.com/2006/04/metadata">\n`;
  for (const type of Array.from(manifest.keys()).sort()) {
    const set = manifest.get(type);
    if (!set || set.size === 0) continue;
    xml += `    <types>\n`;
    const members = set.has('*') ? ['*'] : Array.from(set).sort();
    for (const m of members) xml += `        <members>${xmlEscape(m)}</members>\n`;
    xml += `        <name>${xmlEscape(type)}</name>\n    </types>\n`;
  }
  return xml + `    <version>${xmlEscape(v)}</version>\n</Package>`;
}

// ---------- tiny XML readers (enough for Metadata API responses) ----------
const tag = (xml, name) => {
  const m = new RegExp(`<(?:\\w+:)?${name}>([\\s\\S]*?)</(?:\\w+:)?${name}>`).exec(xml);
  return m ? xmlUnescape(m[1]) : null;
};
const blocks = (xml, name) =>
  [...xml.matchAll(new RegExp(`<(?:\\w+:)?${name}>([\\s\\S]*?)</(?:\\w+:)?${name}>`, 'g'))].map(
    m => m[1]
  );

async function sessionFor(org) {
  // A cheap REST call refreshes an expired OAuth token before we use it in SOAP.
  await authedFetch(org, '/services/data/', { mutating: false });
  const t = await storage.getTokens(org.id);
  if (!t?.accessToken) throw new SfApiError('Not connected. Please log in to this org again.');
  return t.accessToken;
}

async function soap(org, op, innerXml, { mutating, audit } = {}) {
  const v = (await apiVersion(org)).replace(/^v/, '');
  const sid = await sessionFor(org);
  const envelope = `<?xml version="1.0" encoding="utf-8"?>
<env:Envelope xmlns:env="http://schemas.xmlsoap.org/soap/envelope/" xmlns:met="http://soap.sforce.com/2006/04/metadata">
  <env:Header><met:SessionHeader><met:sessionId>${xmlEscape(sid)}</met:sessionId></met:SessionHeader></env:Header>
  <env:Body><met:${op}>${innerXml}</met:${op}></env:Body>
</env:Envelope>`;
  const res = await authedFetch(org, `/services/Soap/m/${v}`, {
    method: 'POST',
    rawBody: true,
    raw: true,
    body: envelope,
    headers: { 'Content-Type': 'text/xml; charset=UTF-8', SOAPAction: '""' },
    mutating,
    audit,
  });
  const text = await res.text();
  if (!res.ok || text.includes('<faultcode>')) {
    throw new SfApiError(tag(text, 'faultstring') || `Metadata API ${op} failed (${res.status})`);
  }
  return text;
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

/**
 * Retrieve metadata as a base64 zip (singlePackage layout: package.xml at the root).
 * @param {Map<string, Set<string>>} manifest
 */
export async function retrieve(
  org,
  manifest,
  { onStatus, pollMs = 2000, timeoutMs = 10 * 60000 } = {}
) {
  const v = (await apiVersion(org)).replace(/^v/, '');
  let types = '';
  for (const type of Array.from(manifest.keys()).sort()) {
    const set = manifest.get(type);
    if (!set?.size) continue;
    const members = set.has('*') ? ['*'] : Array.from(set).sort();
    types += `<met:types>${members.map(m => `<met:members>${xmlEscape(m)}</met:members>`).join('')}<met:name>${xmlEscape(type)}</met:name></met:types>`;
  }
  const started = await soap(
    org,
    'retrieve',
    `<met:retrieveRequest><met:apiVersion>${v}</met:apiVersion><met:singlePackage>true</met:singlePackage><met:unpackaged>${types}<met:version>${v}</met:version></met:unpackaged></met:retrieveRequest>`,
    { mutating: false }
  );
  const id = tag(started, 'id');
  if (!id) throw new SfApiError('Retrieve did not return a job id.');
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const status = await soap(
      org,
      'checkRetrieveStatus',
      `<met:asyncProcessId>${xmlEscape(id)}</met:asyncProcessId><met:includeZip>true</met:includeZip>`,
      { mutating: false }
    );
    const state = tag(status, 'status');
    onStatus?.(state);
    if (tag(status, 'done') === 'true') {
      if (state !== 'Succeeded')
        throw new SfApiError(tag(status, 'errorMessage') || `Retrieve ${state}`);
      const problems = blocks(status, 'messages').map(
        b => `${tag(b, 'fileName')}: ${tag(b, 'problem')}`
      );
      return { id, zipBase64: tag(status, 'zipFile'), problems };
    }
    if (Date.now() > deadline) throw new SfApiError('Retrieve timed out.');
    await sleep(pollMs);
  }
}

/**
 * Deploy a base64 zip produced by retrieve().
 * @param {{checkOnly?: boolean, testLevel?: 'NoTestRun'|'RunLocalTests'|'RunAllTestsInOrg'}} opts
 */
export async function deploy(
  org,
  zipBase64,
  { checkOnly = true, testLevel, onStatus, pollMs = 3000, timeoutMs = 30 * 60000, audit } = {}
) {
  const level = testLevel || (org.env === 'production' ? 'RunLocalTests' : 'NoTestRun');
  const started = await soap(
    org,
    'deploy',
    `<met:ZipFile>${zipBase64}</met:ZipFile><met:DeployOptions><met:checkOnly>${checkOnly}</met:checkOnly><met:rollbackOnError>true</met:rollbackOnError><met:singlePackage>true</met:singlePackage><met:testLevel>${level}</met:testLevel></met:DeployOptions>`,
    { mutating: !checkOnly, audit: { kind: 'deploy', checkOnly, testLevel: level, ...audit } }
  );
  const id = tag(started, 'id');
  if (!id) throw new SfApiError('Deploy did not return a job id.');
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const status = await soap(
      org,
      'checkDeployStatus',
      `<met:asyncProcessId>${xmlEscape(id)}</met:asyncProcessId><met:includeDetails>true</met:includeDetails>`,
      { mutating: false }
    );
    const result = {
      id,
      done: tag(status, 'done') === 'true',
      status: tag(status, 'status'),
      success: tag(status, 'success') === 'true',
      checkOnly,
      componentsDeployed: Number(tag(status, 'numberComponentsDeployed') || 0),
      componentsTotal: Number(tag(status, 'numberComponentsTotal') || 0),
      componentErrors: Number(tag(status, 'numberComponentErrors') || 0),
      testsCompleted: Number(tag(status, 'numberTestsCompleted') || 0),
      testErrors: Number(tag(status, 'numberTestErrors') || 0),
      errorMessage: tag(status, 'errorMessage'),
      failures: blocks(status, 'componentFailures').map(b => ({
        type: tag(b, 'componentType'),
        name: tag(b, 'fullName'),
        file: tag(b, 'fileName'),
        line: tag(b, 'lineNumber'),
        problem: tag(b, 'problem'),
      })),
      testFailures: blocks(status, 'failures').map(b => ({
        name: `${tag(b, 'name')}.${tag(b, 'methodName')}`,
        message: tag(b, 'message'),
      })),
    };
    onStatus?.(result);
    if (result.done) return result;
    if (Date.now() > deadline)
      throw new SfApiError('Deploy timed out; check Deployment Status in Setup.');
    await sleep(pollMs);
  }
}

/**
 * "Where is this used?" via the Tooling API's MetadataComponentDependency (beta in some
 * editions; may require API 49+ and isn't available for every component type).
 * @returns {Promise<{type: string, name: string, id: string}[]>}
 */
export async function findReferences(org, componentId) {
  const v = await apiVersion(org);
  const q = `SELECT MetadataComponentId, MetadataComponentName, MetadataComponentType FROM MetadataComponentDependency WHERE RefMetadataComponentId = '${String(componentId).replace(/[^a-zA-Z0-9]/g, '')}'`;
  const res = await authedFetch(
    org,
    `/services/data/${v}/tooling/query?q=${encodeURIComponent(q)}`
  );
  return (res.records || []).map(r => ({
    id: r.MetadataComponentId,
    name: r.MetadataComponentName,
    type: r.MetadataComponentType,
  }));
}
