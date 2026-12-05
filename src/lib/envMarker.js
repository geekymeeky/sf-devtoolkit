// @ts-check
// Environment markers for Salesforce tabs: which saved org a page belongs to, and the
// title prefix and color to show for it ("[PROD] Accounts | Salesforce").
// Pure functions; the content script applies them to the page (src/content/marker.js).

const SF_SUFFIX =
  /\.(salesforce\.com|force\.com|salesforce-setup\.com|site\.com|cloudforce\.com|visualforce\.com|salesforce\.mil)$/i;
const NOT_AN_ORG = new Set(['login', 'test', 'www', 'help', 'trailhead', 'developer', 'status']);

/**
 * The org's My Domain name from any of its hosts, so the Lightning, Setup, Visualforce
 * and API hosts of one org all map to the same key:
 *   acme.my.salesforce.com, acme.lightning.force.com      → "acme"
 *   acme--uat.sandbox.lightning.force.com                 → "acme--uat"
 *   acme--uat--c.sandbox.vf.force.com                     → "acme--uat"
 * @returns {string|null}
 */
export function orgKeyFromHost(host) {
  const h = String(host || '')
    .toLowerCase()
    .replace(/:\d+$/, '');
  if (!SF_SUFFIX.test(h)) return null;
  let first = h.split('.')[0];
  if (!first || NOT_AN_ORG.has(first)) return null;
  first = first.replace(/--c$/, ''); // Visualforce hosts
  return first || null;
}

/** Key for a saved org, from its instance URL. */
export function orgKeyFromUrl(url) {
  try {
    return orgKeyFromHost(new URL(url).host);
  } catch {
    return null;
  }
}

/** Find the saved org a host belongs to. */
export function findOrgForHost(orgs, host) {
  const key = orgKeyFromHost(host);
  if (!key) return null;
  return Object.values(orgs || {}).find(o => orgKeyFromUrl(o.instanceUrl) === key) || null;
}

export const ENV_COLORS = {
  production: '#c23934',
  sandbox: '#b86e00',
  scratch: '#7f56d9',
  custom: '#0b6bcb',
};

/**
 * What to show for an org: { prefix: "PROD", color: "#c23934" }, or null when the org
 * has markers turned off. Production orgs are marked by default; others only when the
 * org has a color or label set, or markers are turned on for it.
 */
export function markerFor(org) {
  if (!org || org.marker === false) return null;
  const env = org.env || 'custom';
  const explicit = org.marker === true || !!org.color || !!org.markerLabel;
  if (env !== 'production' && !explicit) return null;
  let prefix = (org.markerLabel || '').trim();
  if (!prefix) {
    if (env === 'production') prefix = 'PROD';
    else if (env === 'scratch') prefix = 'SCRATCH';
    else {
      // Sandbox name from the My Domain ("acme--uat" → "UAT").
      const key = orgKeyFromUrl(org.instanceUrl) || '';
      const sbx = key.includes('--') ? key.split('--').pop() : '';
      prefix = (sbx || (env === 'sandbox' ? 'SANDBOX' : org.label || 'ORG')).toUpperCase();
    }
  }
  prefix = prefix.slice(0, 16);
  const color = /^#[0-9a-f]{6}$/i.test(org.color || '')
    ? org.color
    : ENV_COLORS[env] || ENV_COLORS.custom;
  return { prefix, color };
}

/** "Accounts | Salesforce" → "[PROD] Accounts | Salesforce" (idempotent). */
export function prefixTitle(title, prefix) {
  const t = String(title || '').replace(/^\[[^\]]{1,16}\]\s*/, '');
  return prefix ? `[${prefix}] ${t}` : t;
}

/** A 32×32 SVG favicon: a rounded square in the org's color with up to 2 letters. */
export function faviconSvg({ prefix, color }) {
  const letters = String(prefix || '?')
    .replace(/[^A-Za-z0-9]/g, '')
    .slice(0, 2)
    .toUpperCase()
    .replace(/[<&>]/g, '');
  const size = letters.length > 1 ? 15 : 20;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="${color}"/><text x="16" y="21.5" font-family="Arial,Helvetica,sans-serif" font-size="${size}" font-weight="700" text-anchor="middle" fill="#fff">${letters}</text></svg>`;
}
