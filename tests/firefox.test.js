import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { toFirefoxManifest, FIREFOX_ID } from '../scripts/firefoxManifest.js';

const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));

describe('Firefox manifest', () => {
  const ff = toFirefoxManifest(manifest);
  it('uses an event-page background script', () => {
    expect(ff.background).toEqual({ scripts: ['src/background.js'], type: 'module' });
  });
  it('declares the add-on id, minimum version and no data collection', () => {
    expect(ff.browser_specific_settings.gecko).toEqual({
      id: FIREFOX_ID,
      strict_min_version: '128.0',
      data_collection_permissions: { required: ['none'] },
    });
  });
  it('drops Chrome-only keys and keeps everything else', () => {
    expect(ff.minimum_chrome_version).toBeUndefined();
    expect(ff.permissions).toEqual(manifest.permissions);
    expect(ff.host_permissions).toEqual(manifest.host_permissions);
    expect(ff.content_scripts).toEqual(manifest.content_scripts);
    expect(manifest.background.service_worker).toBe('src/background.js');
  });
});
