// Marks Salesforce tabs with the org's environment: a "[PROD]" title prefix and a
// colored favicon, from the org's settings in DevToolkit (Orgs → Edit). Reads only the
// org list (no secrets) from extension storage; changes nothing else on the page.
import { findOrgForHost, markerFor, prefixTitle, faviconSvg } from '../lib/envMarker.js';

/**
 * @param {{host?: string, storage?: object}} [opts]  injectable for tests; defaults to the
 *   page's host and chrome.storage
 */
export function startEnvMarker({
  host = location.host,
  storage = globalThis.chrome?.storage,
} = {}) {
  let marker = null;
  let ownIcon = null;
  let observer = null;
  let originalIcons = null;

  const applyTitle = () => {
    if (!marker) return;
    const want = prefixTitle(document.title, marker.prefix);
    if (document.title !== want) document.title = want;
  };

  const applyIcon = () => {
    if (!marker) return;
    const head = document.head || document.documentElement;
    if (!originalIcons) {
      originalIcons = [...head.querySelectorAll('link[rel~="icon"]')].map(l => ({
        el: l,
        href: l.href,
      }));
    }
    const href = 'data:image/svg+xml,' + encodeURIComponent(faviconSvg(marker));
    head.querySelectorAll('link[rel~="icon"]').forEach(l => {
      if (l !== ownIcon) l.remove();
    });
    if (!ownIcon) {
      ownIcon = document.createElement('link');
      ownIcon.rel = 'icon';
      ownIcon.type = 'image/svg+xml';
      ownIcon.dataset.sfdt = 'env';
    }
    if (ownIcon.href !== href) ownIcon.href = href;
    if (!ownIcon.isConnected) head.appendChild(ownIcon);
  };

  const clear = () => {
    observer?.disconnect();
    observer = null;
    document.title = prefixTitle(document.title, '');
    ownIcon?.remove();
    ownIcon = null;
    const head = document.head || document.documentElement;
    (originalIcons || []).forEach(({ el }) => !el.isConnected && head.appendChild(el));
    originalIcons = null;
    delete document.documentElement.dataset.sfdtEnv;
  };

  const apply = orgs => {
    const org = findOrgForHost(orgs, host);
    const next = markerFor(org);
    if (!next) {
      if (marker) clear();
      marker = null;
      return;
    }
    marker = next;
    // For automated tests and user styles: <html data-sfdt-env="PROD">.
    document.documentElement.dataset.sfdtEnv = marker.prefix;
    applyTitle();
    applyIcon();
    if (!observer) {
      // Lightning rewrites the title and icon as you navigate; put ours back.
      let queued = false;
      observer = new MutationObserver(() => {
        if (queued) return;
        queued = true;
        requestAnimationFrame(() => {
          queued = false;
          applyTitle();
          applyIcon();
        });
      });
      observer.observe(document.head || document.documentElement, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    }
  };

  try {
    storage.local.get(['orgs'], r => apply(r.orgs));
    storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.orgs) apply(changes.orgs.newValue);
    });
  } catch {
    /* extension context invalidated (e.g. after an update) */
  }
}
