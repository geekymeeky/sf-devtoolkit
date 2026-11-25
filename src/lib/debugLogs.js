// src/lib/debugLogs.js
// Debug log helpers: make sure the current user is being traced, and list recent logs.
// Trace flags are logging configuration, not org data, so they're allowed even when an
// org is read-only in DevToolkit.

import { authedFetch, dataPath } from './sfClient.js';

const LEVEL_NAME = 'SFDevToolkit';
const tooling = async (org, sub, opts = {}) =>
  authedFetch(org, await dataPath(`/tooling${sub}`), { mutating: false, ...opts });
const q = (org, soql) => tooling(org, `/query?q=${encodeURIComponent(soql)}`);

export async function currentUserId(org) {
  const info = await authedFetch(org, await dataPath('/'));
  const id = info?.identity?.split('/').pop();
  if (!id) throw new Error('Could not resolve the current user.');
  return id;
}

async function debugLevelId(org) {
  const res = await q(
    org,
    `SELECT Id FROM DebugLevel WHERE DeveloperName = '${LEVEL_NAME}' LIMIT 1`
  );
  if (res.records?.length) return res.records[0].Id;
  const created = await tooling(org, '/sobjects/DebugLevel/', {
    method: 'POST',
    body: {
      DeveloperName: LEVEL_NAME,
      MasterLabel: 'SF DevToolkit',
      ApexCode: 'FINEST',
      ApexProfiling: 'INFO',
      Callout: 'INFO',
      Database: 'INFO',
      System: 'DEBUG',
      Validation: 'INFO',
      Visualforce: 'INFO',
      Workflow: 'INFO',
    },
  });
  return created.id;
}

/**
 * Turn on (or extend) debug logging for the current user.
 * Reuses an existing USER_DEBUG trace flag instead of failing on a duplicate.
 * @returns {Promise<{expires: Date, extended: boolean}>}
 */
export async function ensureTraceFlag(org, minutes = 30) {
  const userId = await currentUserId(org);
  const now = new Date();
  const expires = new Date(now.getTime() + Math.min(minutes, 24 * 60) * 60000);
  const existing = await q(
    org,
    `SELECT Id, ExpirationDate FROM TraceFlag WHERE TracedEntityId = '${userId}' AND LogType = 'USER_DEBUG' ORDER BY ExpirationDate DESC LIMIT 1`
  );
  const flag = existing.records?.[0];
  if (flag) {
    await tooling(org, `/sobjects/TraceFlag/${flag.Id}`, {
      method: 'PATCH',
      body: { StartDate: now.toISOString(), ExpirationDate: expires.toISOString() },
    });
    return { expires, extended: true };
  }
  await tooling(org, '/sobjects/TraceFlag/', {
    method: 'POST',
    body: {
      TracedEntityId: userId,
      DebugLevelId: await debugLevelId(org),
      LogType: 'USER_DEBUG',
      StartDate: now.toISOString(),
      ExpirationDate: expires.toISOString(),
    },
  });
  return { expires, extended: false };
}

/** When the current user's trace flag expires, or null if logging is off. */
export async function traceFlagExpiry(org) {
  const userId = await currentUserId(org);
  const res = await q(
    org,
    `SELECT ExpirationDate FROM TraceFlag WHERE TracedEntityId = '${userId}' AND LogType = 'USER_DEBUG' ORDER BY ExpirationDate DESC LIMIT 1`
  );
  const exp = res.records?.[0]?.ExpirationDate;
  return exp && new Date(exp) > new Date() ? new Date(exp) : null;
}

export async function getLogBody(org, id) {
  const res = await tooling(org, `/sobjects/ApexLog/${id}/Body`, { raw: true });
  if (!res.ok) throw new Error(`Couldn't download the log (HTTP ${res.status}).`);
  return res.text();
}
