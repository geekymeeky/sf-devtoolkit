import { describe, it, expect, beforeAll, vi } from 'vitest';
import { installChrome, resp } from './helpers/chromeMock.js';

let storage, dc;
const ORG = { id: 'd1', label: 'D', env: 'sandbox', instanceUrl: 'https://d.my.salesforce.com', apiVersion: 'v66.0' };

beforeAll(async () => {
  installChrome();
  vi.resetModules();
  storage = await import('../src/lib/storage.js');
  dc = await import('../src/lib/describeCache.js');
  await storage.loadSession();
  await storage.loadUnencryptedTokensIfAny();
  await storage.saveOrg(ORG);
  await storage.setTokens(ORG.id, { accessToken: 'T', instanceUrl: ORG.instanceUrl });
});

describe('describe cache', () => {
  it('fetches once, then serves from cache until the TTL, and force refreshes', async () => {
    let n = 0;
    globalThis.fetch = vi.fn(async () => resp(200, { name: 'Account', fields: [{ name: `F${++n}` }] }));
    const a = await dc.getDescribe(ORG, 'Account', { now: 1000 });
    expect(a.fromCache).toBe(false);
    const b = await dc.getDescribe(ORG, 'Account');
    expect(b.fromCache).toBe(true);
    expect(b.data.fields[0].name).toBe('F1');
    const c = await dc.getDescribe(ORG, 'Account', { force: true });
    expect(c.fromCache).toBe(false);
    expect(c.data.fields[0].name).toBe('F2');
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it('treats an old entry as expired', async () => {
    await storage.setSObjectDescribeCache(ORG.id, 'Old', { name: 'Old', fields: [] });
    globalThis.fetch = vi.fn(async () => resp(200, { name: 'Old', fields: [{ name: 'New' }] }));
    const r = await dc.getDescribe(ORG, 'Old', { now: Date.now() + dc.DESCRIBE_TTL_MS + 1 });
    expect(r.fromCache).toBe(false);
  });
  it('formats ages and expiry', () => {
    expect(dc.formatAge(30_000)).toBe('just now');
    expect(dc.formatAge(5 * 60_000)).toBe('5 min ago');
    expect(dc.formatAge(3 * 3_600_000)).toBe('3 h ago');
    const now = 10_000_000;
    expect(dc.formatExpiry(now - dc.DESCRIBE_TTL_MS - 1, now)).toBe('expired');
    expect(dc.formatExpiry(now, now)).toBe('in 24 h');
  });
});
