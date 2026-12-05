// @vitest-environment jsdom
// The content-script environment marker on a (fake) Salesforce page.
import { describe, it, expect, beforeEach } from 'vitest';
import { startEnvMarker } from '../src/content/marker.js';

function fakeStorage(orgs) {
  const listeners = [];
  return {
    local: { get: (keys, cb) => cb({ orgs }) },
    onChanged: { addListener: fn => listeners.push(fn) },
    change: next => listeners.forEach(fn => fn({ orgs: { newValue: next } }, 'local')),
  };
}

const PROD = { p: { id: 'p', env: 'production', instanceUrl: 'https://acme.my.salesforce.com' } };

describe('startEnvMarker', () => {
  beforeEach(() => {
    document.head.innerHTML = '<link rel="icon" href="/favicon.ico">';
    document.title = 'Home | Salesforce';
    delete document.documentElement.dataset.sfdtEnv;
  });

  it('prefixes the title and swaps the favicon on a production org', () => {
    startEnvMarker({ host: 'acme.lightning.force.com', storage: fakeStorage(PROD) });
    expect(document.title).toBe('[PROD] Home | Salesforce');
    expect(document.documentElement.dataset.sfdtEnv).toBe('PROD');
    const icons = document.head.querySelectorAll('link[rel~="icon"]');
    expect(icons).toHaveLength(1);
    expect(icons[0].dataset.sfdt).toBe('env');
    expect(icons[0].href).toMatch(/^data:image\/svg\+xml,/);
  });

  it('leaves other orgs and unknown hosts alone', () => {
    startEnvMarker({ host: 'other.lightning.force.com', storage: fakeStorage(PROD) });
    expect(document.title).toBe('Home | Salesforce');
    expect(document.head.querySelector('link[data-sfdt]')).toBeNull();
  });

  it('restores the page when the marker is turned off', () => {
    const storage = fakeStorage(PROD);
    startEnvMarker({ host: 'acme.lightning.force.com', storage });
    storage.change({ p: { ...PROD.p, marker: false } });
    expect(document.title).toBe('Home | Salesforce');
    expect(document.head.querySelector('link[data-sfdt]')).toBeNull();
    expect(document.head.querySelector('link[href$="favicon.ico"]')).not.toBeNull();
    expect(document.documentElement.dataset.sfdtEnv).toBeUndefined();
  });
});
