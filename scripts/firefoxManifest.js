// Firefox build of the manifest (npm run build:firefox). Same extension, with the
// differences Firefox's Manifest V3 needs:
// - an event-page background script instead of a service worker
// - a stable add-on id and minimum version, and the data-collection declaration AMO requires
// - no Chrome-only keys
export const FIREFOX_ID = 'sf-devtoolkit@geekymeeky.github.io';

export function toFirefoxManifest(manifest) {
  const { minimum_chrome_version, background, ...rest } = manifest;
  void minimum_chrome_version;
  return {
    ...rest,
    background: { scripts: [background.service_worker], type: background.type || 'module' },
    browser_specific_settings: {
      gecko: {
        id: FIREFOX_ID,
        strict_min_version: '128.0',
        data_collection_permissions: { required: ['none'] },
      },
    },
  };
}
