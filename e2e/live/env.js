// Live-test configuration from environment variables (never committed).
//
//   SF_LIVE_INSTANCE_URL    https://<my-domain>.my.salesforce.com      (required)
//   SF_LIVE_ACCESS_TOKEN    access token for that org                 (required)
//   SF_LIVE_TARGET_URL      second org for the deploy test            (optional)
//   SF_LIVE_TARGET_TOKEN    access token for the second org           (optional)
//   SF_LIVE_OAUTH=1         also run the interactive OAuth test (needs SF_LIVE_HEADED=1)
//   SF_LIVE_HEADED=1        show the browser
//   SF_LIVE_ALLOW_ANY_ORG=1 skip the Developer Edition / sandbox safety check
//
// Get a token with the Salesforce CLI:  sf org display --target-org <alias> --json
export const API = process.env.SF_LIVE_API_VERSION || 'v66.0';

export function liveEnv() {
  const e = process.env;
  return {
    instanceUrl: (e.SF_LIVE_INSTANCE_URL || '').replace(/\/$/, ''),
    accessToken: e.SF_LIVE_ACCESS_TOKEN || '',
    target: e.SF_LIVE_TARGET_URL
      ? { instanceUrl: e.SF_LIVE_TARGET_URL.replace(/\/$/, ''), accessToken: e.SF_LIVE_TARGET_TOKEN || '' }
      : null,
    oauth: e.SF_LIVE_OAUTH === '1',
    headed: e.SF_LIVE_HEADED === '1',
    allowAnyOrg: e.SF_LIVE_ALLOW_ANY_ORG === '1',
  };
}

export function hasLiveEnv() {
  const { instanceUrl, accessToken } = liveEnv();
  return !!(instanceUrl && accessToken);
}

/** REST call from Node straight to the org (test setup/teardown and assertions). */
export async function sf(org, path, { method = 'GET', body } = {}) {
  const res = await fetch(`${org.instanceUrl}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${org.accessToken}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status}: ${text.slice(0, 300)}`);
  return data;
}

export const soql = (org, q) => sf(org, `/services/data/${API}/query?q=${encodeURIComponent(q)}`);
