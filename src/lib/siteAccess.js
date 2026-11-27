// Site access for Salesforce domains. Chrome grants host permissions at install; Firefox
// (Manifest V3) asks the user to allow them, so DevToolkit checks and offers a button.

/** Origins DevToolkit needs, from the manifest. */
export function salesforceOrigins() {
  try {
    return chrome.runtime.getManifest().host_permissions || [];
  } catch {
    return [];
  }
}

export function isFirefox() {
  return typeof navigator !== 'undefined' && /firefox/i.test(navigator.userAgent || '');
}

/** True if every Salesforce origin is granted (always true where the API is missing). */
export async function hasSiteAccess() {
  const origins = salesforceOrigins();
  if (!origins.length || !chrome.permissions?.contains) return true;
  try {
    return await chrome.permissions.contains({ origins });
  } catch {
    return true;
  }
}

/** Ask for access (must run from a click). Resolves true if granted. */
export async function requestSiteAccess() {
  try {
    return await chrome.permissions.request({ origins: salesforceOrigins() });
  } catch {
    return false;
  }
}
