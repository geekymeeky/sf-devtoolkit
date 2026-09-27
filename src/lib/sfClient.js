// src/lib/sfClient.js
// Thin wrapper around the Salesforce REST + Tooling APIs. Every call goes straight
// from this browser tab to your org's instance URL — there is no intermediary server.

import * as storage from './storage.js';
import { refreshAccessToken } from './oauth.js';

class SfApiError extends Error {
  constructor(message, details) {
    super(message);
    this.name = 'SfApiError';
    this.details = details;
  }
}

async function authedFetch(
  org,
  path,
  { method = 'GET', body, headers = {}, raw = false, rawBody = false } = {}
) {
  let tokens = await storage.getTokens(org.id);
  if (!tokens) throw new SfApiError('Not connected. Please log in to this org again.');

  const doFetch = async accessToken =>
    fetch(`${tokens.instanceUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...(body && !rawBody ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: body ? (rawBody ? body : JSON.stringify(body)) : undefined,
    });

  let res = await doFetch(tokens.accessToken);

  if (res.status === 401) {
    if (!tokens.refreshToken) {
      throw new SfApiError(
        'Session expired. If this is a captured browser session, please recapture it from the Orgs tab.'
      );
    }
    // Access token expired — refresh once and retry transparently.
    const refreshed = await refreshAccessToken({
      loginHost: tokens.loginHost,
      clientId: tokens.clientId,
      refreshToken: tokens.refreshToken,
    });
    tokens = { ...tokens, ...refreshed };
    await storage.setTokens(org.id, tokens);
    res = await doFetch(tokens.accessToken);
  }

  if (raw) return res;

  if (!res.ok) {
    let details = null;
    let rawText = null;
    try {
      rawText = await res.text();
      details = JSON.parse(rawText);
    } catch {
      /* non-JSON error body */
    }
    const msg =
      (Array.isArray(details) && details[0]?.message) ||
      details?.[0]?.message ||
      details?.message ||
      (rawText
        ? `Request failed (${res.status}): ${rawText.substring(0, 100)}...`
        : `Request failed (${res.status})`);
    throw new SfApiError(msg, details);
  }

  if (res.status === 204) return null;
  return res.json();
}

async function settings() {
  return storage.getSettings();
}

// ---------- SOQL / SOSL ----------
export async function query(org, soql, { tooling = false, includeDeleted = false } = {}) {
  const v = (await settings()).apiVersion;
  const isSosl = /^\s*FIND\b/i.test(soql);
  if (isSosl) {
    const res = await authedFetch(org, `/services/data/${v}/search/?q=${encodeURIComponent(soql)}`);
    return {
      totalSize: res.searchRecords ? res.searchRecords.length : 0,
      done: true,
      records: res.searchRecords || [],
    };
  }
  const endpoint = includeDeleted ? 'queryAll' : 'query';
  const base = tooling
    ? `/services/data/${v}/tooling/${endpoint}`
    : `/services/data/${v}/${endpoint}`;
  return authedFetch(org, `${base}?q=${encodeURIComponent(soql)}`);
}

export async function queryMore(org, nextRecordsUrl) {
  return authedFetch(org, nextRecordsUrl);
}

export async function queryAll(org, soql, { tooling = false, onPage, maxRecords = 50000 } = {}) {
  let page = await query(org, soql, { tooling });
  let records = page.records.slice();
  if (onPage) onPage(records.length, page.totalSize);
  while (page.nextRecordsUrl && records.length < maxRecords) {
    page = await queryMore(org, page.nextRecordsUrl);
    records = records.concat(page.records);
    if (onPage) onPage(records.length, page.totalSize);
  }
  return { records, totalSize: page.totalSize };
}

// ---------- Explain Plan ----------
export async function explainQuery(org, soql) {
  const v = (await settings()).apiVersion;
  return authedFetch(org, `/services/data/${v}/query/?explain=${encodeURIComponent(soql)}`);
}

// ---------- Bulk API v2 ----------
export async function createBulkQueryJob(org, soql) {
  const v = (await settings()).apiVersion;
  return authedFetch(org, `/services/data/${v}/jobs/query`, {
    method: 'POST',
    body: {
      operation: 'query',
      query: soql,
    },
  });
}

export async function getBulkQueryJobStatus(org, jobId) {
  const v = (await settings()).apiVersion;
  return authedFetch(org, `/services/data/${v}/jobs/query/${jobId}`);
}

export async function getBulkQueryJobResults(org, jobId) {
  const v = (await settings()).apiVersion;
  const res = await authedFetch(org, `/services/data/${v}/jobs/query/${jobId}/results`, {
    raw: true,
    headers: { Accept: 'text/csv' },
  });
  if (!res.ok) throw new Error('Failed to fetch bulk results');
  return res.text();
}

export async function createBulkIngestJob(org, object, operation, externalIdFieldName = null) {
  const v = (await settings()).apiVersion;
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
  });
}

export async function uploadBulkIngestData(org, jobId, csvData) {
  const v = (await settings()).apiVersion;
  const res = await authedFetch(org, `/services/data/${v}/jobs/ingest/${jobId}/batches`, {
    method: 'PUT',
    raw: true,
    rawBody: true,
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
  const v = (await settings()).apiVersion;
  return authedFetch(org, `/services/data/${v}/jobs/ingest/${jobId}/`, {
    method: 'PATCH',
    body: { state: 'UploadComplete' },
  });
}

export async function getBulkIngestJobStatus(org, jobId) {
  const v = (await settings()).apiVersion;
  return authedFetch(org, `/services/data/${v}/jobs/ingest/${jobId}/`);
}

export async function getBulkIngestJobSuccessfulResults(org, jobId) {
  const v = (await settings()).apiVersion;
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
  const v = (await settings()).apiVersion;
  const res = await authedFetch(org, `/services/data/${v}/jobs/ingest/${jobId}/failedResults/`, {
    raw: true,
    headers: { Accept: 'text/csv' },
  });
  if (!res.ok) throw new Error('Failed to fetch failed results');
  return res.text();
}

export async function getBulkIngestJobUnprocessedRecords(org, jobId) {
  const v = (await settings()).apiVersion;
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

// ---------- Metadata / describe ----------
export async function describeGlobal(org) {
  const v = (await settings()).apiVersion;
  return authedFetch(org, `/services/data/${v}/sobjects/`);
}

export async function describeSObject(org, sobjectName) {
  const v = (await settings()).apiVersion;
  return authedFetch(org, `/services/data/${v}/sobjects/${sobjectName}/describe/`);
}

// ---------- Data Editing ----------
export async function updateRecord(org, objectName, id, data) {
  const v = (await settings()).apiVersion;
  return authedFetch(org, `/services/data/${v}/sobjects/${objectName}/${id}`, {
    method: 'PATCH',
    body: data,
  });
}

export async function deleteRecord(org, objectName, id) {
  const v = (await settings()).apiVersion;
  return authedFetch(org, `/services/data/${v}/sobjects/${objectName}/${id}`, {
    method: 'DELETE',
  });
}

// ---------- Org housekeeping ----------
export async function getLimits(org) {
  const v = (await settings()).apiVersion;
  return authedFetch(org, `/services/data/${v}/limits/`);
}

export async function getApiVersions(org) {
  return authedFetch(org, `/services/data/`);
}

export async function whoAmI(org) {
  const tokens = await storage.getTokens(org.id);
  if (!tokens?.identityUrl) return null;
  return authedFetch(org, tokens.identityUrl.replace(tokens.instanceUrl, ''));
}

export { SfApiError, authedFetch };

export async function loginWithSoap(orgId, username, password, securityToken) {
  const orgs = await storage.getOrgs();
  const org = orgs[orgId];
  if (!org) throw new Error('Org not found');

  const v = (await settings()).apiVersion || 'v58.0';
  const vNum = v.replace('v', '');
  const endpoint = `${org.instanceUrl}/services/Soap/u/${vNum}`;
  const body = `<?xml version="1.0" encoding="utf-8" ?>
<env:Envelope xmlns:xsd="http://www.w3.org/2001/XMLSchema"
    xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
    xmlns:env="http://schemas.xmlsoap.org/soap/envelope/">
  <env:Body>
    <n1:login xmlns:n1="urn:partner.soap.sforce.com">
      <n1:username>${username}</n1:username>
      <n1:password>${password}${securityToken || ''}</n1:password>
    </n1:login>
  </env:Body>
</env:Envelope>`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/xml',
      SOAPAction: 'login',
    },
    body,
  });

  const text = await response.text();

  if (!response.ok || text.includes('<faultcode>')) {
    const faultstringMatch = text.match(/<faultstring>(.*?)<\/faultstring>/);
    const faultstring = faultstringMatch ? faultstringMatch[1] : 'SOAP Login failed';
    throw new Error(faultstring);
  }

  const sessionIdMatch = text.match(/<sessionId>(.*?)<\/sessionId>/);
  const serverUrlMatch = text.match(/<serverUrl>(.*?)<\/serverUrl>/);

  if (!sessionIdMatch || !serverUrlMatch) {
    throw new Error('Failed to parse SOAP login response');
  }

  const accessToken = sessionIdMatch[1];
  const serverUrl = serverUrlMatch[1];
  const newInstanceUrl = new URL(serverUrl).origin;

  // Update tokens
  const existingTokens = (await storage.getTokens(orgId)) || {};
  await storage.setTokens(orgId, {
    ...existingTokens,
    accessToken,
    instanceUrl: newInstanceUrl,
    issuedAt: Date.now(),
  });

  // Also update org instanceUrl just in case
  if (org.instanceUrl !== newInstanceUrl) {
    await storage.saveOrg({ ...org, instanceUrl: newInstanceUrl });
  }

  return accessToken;
}

export async function smartLaunch(orgId, incognito = false) {
  const orgs = await storage.getOrgs();
  const org = orgs[orgId];
  if (!org) throw new Error('Org not found');

  let tokens = await storage.getTokens(orgId);
  let accessToken = tokens?.accessToken;

  // Attempt to use existing token or refresh
  try {
    if (!accessToken) throw new Error('No tokens');
    // Verify token works
    const res = await fetch(`${org.instanceUrl}/services/data/v66.0/`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (res.status === 401 && tokens.refreshToken) {
      const refreshed = await refreshAccessToken(orgId);
      accessToken = refreshed.access_token;
      org.instanceUrl = refreshed.instance_url || org.instanceUrl;
    } else if (res.status === 401) {
      throw new Error('Token expired and no refresh token available');
    }
  } catch (err) {
    // Magic login failed. Try vault fallback!
    try {
      const creds = await storage.getCredentials(orgId);
      if (!creds || !creds.username || !creds.password) {
        throw new Error('Session expired and no vault credentials saved.');
      }

      try {
        accessToken = await loginWithSoap(
          orgId,
          creds.username,
          creds.password,
          creds.securityToken
        );
      } catch (soapErr) {
        console.warn('SOAP login failed, falling back to UI form login:', soapErr.message);
        // Fallback to UI HTML Form Login (bypasses security token via BrowserId cookie, but may prompt MFA)
        const loginUrl = org.instanceUrl.includes('sandbox')
          ? 'https://test.salesforce.com/'
          : org.instanceUrl + '/';

        await new Promise((resolve, reject) => {
          const createOpts = incognito
            ? { url: 'about:blank', incognito: true }
            : { url: 'about:blank' };
          const createAction = incognito ? chrome.windows.create : chrome.tabs.create;

          createAction(createOpts, target => {
            if (chrome.runtime.lastError)
              return reject(new Error(chrome.runtime.lastError.message));

            const tabId = incognito ? target.tabs[0].id : target.id;

            chrome.scripting.executeScript(
              {
                target: { tabId },
                func: (url, u, p) => {
                  const f = document.createElement('form');
                  f.method = 'POST';
                  f.action = url;
                  const i1 = document.createElement('input');
                  i1.type = 'hidden';
                  i1.name = 'un';
                  i1.value = u;
                  const i2 = document.createElement('input');
                  i2.type = 'hidden';
                  i2.name = 'pw';
                  i2.value = p;
                  f.appendChild(i1);
                  f.appendChild(i2);
                  document.body.appendChild(f);
                  f.submit();
                  document.body.innerHTML = `
                  <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100vh; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background: #0f172a; color: #f8fafc; text-align: center;">
                    <div style="width: 40px; height: 40px; border: 3px solid rgba(56, 189, 248, 0.2); border-top-color: #38bdf8; border-radius: 50%; animation: spin 1s linear infinite; margin-bottom: 20px;"></div>
                    <h2 style="margin: 0 0 8px 0; font-weight: 600; font-size: 18px;">Authenticating...</h2>
                    <p style="margin: 0; color: #94a3b8; font-size: 14px;">Please complete MFA on your device if prompted.</p>
                    <style>@keyframes spin { to { transform: rotate(360deg); } }</style>
                  </div>
                `;
                },
                args: [loginUrl, creds.username, creds.password],
              },
              () => resolve()
            );
          });
        });
        return; // Exit here, HTML form handles the rest!
      }
    } catch (vaultErr) {
      if (vaultErr.message === 'Vault is locked') {
        throw new Error(
          'Session expired. Vault is locked. Please unlock it in Settings or recapture session.'
        );
      }
      throw new Error(`Session expired. Vault login failed: ${vaultErr.message}`);
    }
  }

  const frontdoorUrl = `${org.instanceUrl}/secur/frontdoor.jsp?sid=${accessToken}`;

  if (incognito) {
    await new Promise((resolve, reject) => {
      chrome.windows.create({ url: frontdoorUrl, incognito: true }, win => {
        if (chrome.runtime.lastError) {
          reject(
            new Error(
              "Failed to open incognito. Ensure 'Allow in incognito' is enabled for this extension."
            )
          );
        } else {
          resolve();
        }
      });
    });
  } else {
    chrome.tabs.create({ url: frontdoorUrl });
  }
}

// ---------- Tooling / Metadata API ----------
export async function executeToolingQuery(org, soql) {
  const v = (await settings()).apiVersion;
  const q = encodeURIComponent(soql);
  return authedFetch(org, `/services/data/${v}/tooling/query/?q=${q}`);
}

export const METADATA_TYPES = [
  // Objects & Data
  { type: 'CustomObject', label: 'Objects', group: 'Data Model', query: null },
  {
    type: 'CustomField',
    label: 'Custom Fields',
    group: 'Data Model',
    query: 'SELECT Id, DeveloperName, NamespacePrefix, TableEnumOrId FROM CustomField',
  },
  {
    type: 'CustomMetadata',
    label: 'Custom Metadata',
    group: 'Data Model',
    query: null /* handled via sobjects describe */,
  },

  // Code
  {
    type: 'ApexClass',
    label: 'Apex Classes',
    group: 'Code',
    query:
      "SELECT Id, Name, NamespacePrefix, CreatedDate, LastModifiedDate FROM ApexClass WHERE ManageableState = 'unmanaged'",
  },
  {
    type: 'ApexTrigger',
    label: 'Apex Triggers',
    group: 'Code',
    query:
      "SELECT Id, Name, NamespacePrefix, CreatedDate FROM ApexTrigger WHERE ManageableState = 'unmanaged'",
  },
  {
    type: 'ApexPage',
    label: 'Visualforce Pages',
    group: 'Code',
    query: "SELECT Id, Name, NamespacePrefix FROM ApexPage WHERE ManageableState = 'unmanaged'",
  },
  {
    type: 'ApexComponent',
    label: 'Visualforce Components',
    group: 'Code',
    query:
      "SELECT Id, Name, NamespacePrefix FROM ApexComponent WHERE ManageableState = 'unmanaged'",
  },
  {
    type: 'LightningComponentBundle',
    label: 'LWC (Lightning Web Components)',
    group: 'Code',
    query:
      "SELECT Id, DeveloperName, NamespacePrefix FROM LightningComponentBundle WHERE ManageableState = 'unmanaged'",
  },
  {
    type: 'AuraDefinitionBundle',
    label: 'Aura Components',
    group: 'Code',
    query:
      "SELECT Id, DeveloperName, NamespacePrefix FROM AuraDefinitionBundle WHERE ManageableState = 'unmanaged'",
  },

  // Automation
  {
    type: 'Flow',
    label: 'Flows',
    group: 'Automation',
    query: 'SELECT Id, DeveloperName, NamespacePrefix FROM FlowDefinition',
  },
  {
    type: 'ValidationRule',
    label: 'Validation Rules',
    group: 'Automation',
    query: 'SELECT Id, ValidationName, EntityDefinitionId FROM ValidationRule',
  },

  // UI
  {
    type: 'FlexiPage',
    label: 'Lightning Pages',
    group: 'UI',
    query:
      "SELECT Id, DeveloperName, NamespacePrefix FROM FlexiPage WHERE ManageableState = 'unmanaged'",
  },
  {
    type: 'Layout',
    label: 'Page Layouts',
    group: 'UI',
    query:
      "SELECT Id, Name, NamespacePrefix, TableEnumOrId FROM Layout WHERE ManageableState = 'unmanaged'",
  },
  { type: 'CustomTab', label: 'Custom Tabs', group: 'UI', query: null }, // Handled via global describe or custom query
  { type: 'CustomApplication', label: 'Apps', group: 'UI', query: null },

  // Config
  { type: 'Profile', label: 'Profiles', group: 'Security', query: 'SELECT Id, Name FROM Profile' },
  {
    type: 'PermissionSet',
    label: 'Permission Sets',
    group: 'Security',
    query: 'SELECT Id, Name, NamespacePrefix FROM PermissionSet WHERE IsOwnedByProfile = false',
  },
  {
    type: 'CustomLabel',
    label: 'Custom Labels',
    group: 'Config',
    query:
      "SELECT Id, Name, NamespacePrefix FROM ExternalString WHERE ManageableState = 'unmanaged'",
  },
  {
    type: 'StaticResource',
    label: 'Static Resources',
    group: 'Config',
    query:
      "SELECT Id, Name, NamespacePrefix FROM StaticResource WHERE ManageableState = 'unmanaged'",
  },
  {
    type: 'EmailTemplate',
    label: 'Email Templates',
    group: 'Config',
    query: 'SELECT Id, Name, NamespacePrefix FROM EmailTemplate',
  },
];

export async function listMetadataItems(org, typeDef) {
  if (typeDef.query) {
    const res = await executeToolingQuery(org, typeDef.query);
    return res.records.map(r => ({
      id: r.Id,
      name: r.DeveloperName || r.Name || r.ValidationName,
      namespace: r.NamespacePrefix || null,
      parent: r.TableEnumOrId || r.EntityDefinitionId || null,
      createdDate: r.CreatedDate,
      lastModifiedDate: r.LastModifiedDate,
    }));
  } else if (typeDef.type === 'CustomObject' || typeDef.type === 'CustomMetadata') {
    // Handled by global describe in the UI level usually, but we can do it here:
    const data = await describeGlobal(org);
    const items = [];
    for (const obj of data.sobjects) {
      if (typeDef.type === 'CustomObject' && obj.custom && !obj.name.endsWith('__mdt')) {
        items.push({ id: obj.name, name: obj.name, label: obj.label });
      } else if (typeDef.type === 'CustomMetadata' && obj.name.endsWith('__mdt')) {
        items.push({ id: obj.name, name: obj.name, label: obj.label });
      } else if (typeDef.type === 'CustomObject' && !obj.custom) {
        // Standard objects
        items.push({ id: obj.name, name: obj.name, label: obj.label, isStandard: true });
      }
    }
    return items;
  }
  return [];
}
