// Retries, cancellation, read-only orgs, audit log, Collections API, IndexedDB storage.
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { installChrome, resp } from './helpers/chromeMock.js';

let storage, sf, handler, calls;
const ORG = {
  id: 'c1',
  label: 'Client Org',
  env: 'sandbox',
  instanceUrl: 'https://c.my.salesforce.com',
  apiVersion: 'v66.0', // already detected: no version lookup call
};
const RO = { ...ORG, id: 'c2', label: 'Prod RO', env: 'production', readOnly: true };

beforeAll(async () => {
  installChrome();
  vi.resetModules();
  storage = await import('../src/lib/storage.js');
  sf = await import('../src/lib/sfClient.js');
  await storage.loadSession();
  await storage.loadUnencryptedTokensIfAny();
  for (const o of [ORG, RO]) {
    await storage.saveOrg(o);
    await storage.setTokens(o.id, {
      accessToken: 'T',
      refreshToken: null,
      instanceUrl: o.instanceUrl,
    });
  }
});

beforeEach(async () => {
  calls = [];
  globalThis.fetch = vi.fn(async (url, opts = {}) => {
    calls.push({ url: String(url), method: opts.method, body: opts.body });
    if (opts.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    return handler(String(url), opts, calls.length);
  });
  await storage.clearAudit();
});

const retryNow = { 'Retry-After': '0' };

describe('retries', () => {
  it('retries GETs on 503 and succeeds', async () => {
    handler = (u, o, n) =>
      n < 3 ? resp(503, [{ message: 'busy' }], retryNow) : resp(200, { ok: 1 });
    expect(await sf.getLimits(ORG)).toEqual({ ok: 1 });
    expect(calls).toHaveLength(3);
  });
  it('retries writes only on 429', async () => {
    handler = (u, o, n) =>
      n === 1
        ? resp(429, [{ message: 'slow down' }], retryNow)
        : new Response(null, { status: 204 });
    await sf.updateRecord(ORG, 'Account', '001', { Name: 'x' });
    expect(calls).toHaveLength(2);
    calls = [];
    handler = () => resp(503, [{ message: 'busy', errorCode: 'SERVER_UNAVAILABLE' }], retryNow);
    await expect(sf.updateRecord(ORG, 'Account', '001', { Name: 'x' })).rejects.toMatchObject({
      status: 503,
      errorCode: 'SERVER_UNAVAILABLE',
    });
    expect(calls).toHaveLength(1);
  });
  it('gives up after 3 retries with a structured error', async () => {
    handler = () => resp(503, [{ message: 'down', errorCode: 'X' }], retryNow);
    await expect(sf.getLimits(ORG)).rejects.toMatchObject({ status: 503, errorCode: 'X' });
    expect(calls).toHaveLength(4);
  });
  it('can be cancelled', async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    handler = () => resp(200, {});
    await expect(
      sf.query(ORG, 'SELECT Id FROM Account', { signal: ctrl.signal })
    ).rejects.toThrow();
  });
});

describe('read-only orgs', () => {
  it('blocks data changes and anonymous Apex, but allows reads and query jobs', async () => {
    handler = () => resp(200, { id: 'J', state: 'UploadComplete', records: [] });
    await expect(sf.updateRecord(RO, 'Account', '001', { Name: 'x' })).rejects.toThrow(/read-only/);
    await expect(sf.deleteRecords(RO, ['001'])).rejects.toThrow(/read-only/);
    await expect(
      sf.authedFetch(RO, '/services/data/v66.0/tooling/executeAnonymous/?anonymousBody=x')
    ).rejects.toThrow(/read-only/);
    await sf.query(RO, 'SELECT Id FROM Account');
    await sf.createBulkQueryJob(RO, 'SELECT Id FROM Account');
    expect(calls.every(c => !c.url.includes('/sobjects/Account/001'))).toBe(true);
  });
  it('classifies requests', () => {
    expect(sf.isMutatingRequest('GET', '/services/data/v66.0/query?q=x')).toBe(false);
    expect(sf.isMutatingRequest('POST', '/services/data/v66.0/jobs/query')).toBe(false);
    expect(sf.isMutatingRequest('POST', '/services/data/v66.0/jobs/ingest/')).toBe(true);
    expect(sf.isMutatingRequest('GET', '/services/data/v66.0/tooling/executeAnonymous/?a=1')).toBe(
      true
    );
  });
});

describe('audit log and Collections API', () => {
  it('updates in chunks of 200 and audits before/after values', async () => {
    handler = (u, o) =>
      resp(
        200,
        JSON.parse(o.body).records.map(r => ({ id: r.id, success: r.Name !== 'bad' }))
      );
    const changes = Array.from({ length: 450 }, (_, i) => ({
      id: `001${i}`,
      fields: { Name: i === 7 ? 'bad' : `n${i}` },
      before: { Name: `o${i}` },
    }));
    const res = await sf.updateRecords(ORG, 'Account', changes);
    expect(calls.map(c => JSON.parse(c.body).records.length)).toEqual([200, 200, 50]);
    expect(res.filter(r => !r.success).map(r => r.id)).toEqual(['0017']);
    const audit = await storage.getAudit();
    expect(audit).toHaveLength(3);
    expect(audit[0]).toMatchObject({
      kind: 'update',
      objectName: 'Account',
      method: 'PATCH',
      ok: true,
    });
    const all = audit.flatMap(a => a.changes);
    expect(all.find(c => c.id === '0010')).toEqual({
      id: '0010',
      before: { Name: 'o0' },
      after: { Name: 'n0' },
    });
  });
  it('deletes in chunks and records failures', async () => {
    handler = () => resp(400, [{ message: 'nope', errorCode: 'INVALID' }]);
    await expect(sf.deleteRecords(ORG, ['a', 'b'])).rejects.toThrow('nope');
    const [entry] = await storage.getAudit();
    expect(entry).toMatchObject({ kind: 'delete', ok: false, error: 'nope', ids: ['a', 'b'] });
  });
  it('does not audit reads', async () => {
    handler = () => resp(200, {});
    await sf.getLimits(ORG);
    expect(await storage.getAudit()).toHaveLength(0);
  });
});

describe('IndexedDB storage', () => {
  it('migrates legacy history from chrome.storage.local and caps it', async () => {
    vi.resetModules();
    await chrome.storage.local.set({
      history: [
        { id: 'b', soql: 'new', ranAt: 2 },
        { id: 'a', soql: 'old', ranAt: 1 },
      ],
    });
    const s = await import('../src/lib/storage.js');
    const h = await s.getHistory();
    expect(h.slice(0, 2).map(x => x.soql)).toEqual(['new', 'old']);
    expect((await chrome.storage.local.get(['history'])).history).toBeUndefined();
    for (let i = 0; i < 205; i++) await s.pushHistory({ soql: `q${i}`, ranAt: 100 + i });
    const capped = await s.getHistory();
    expect(capped).toHaveLength(200);
    expect(capped[0].soql).toBe('q204');
  });
  it('stores describe caches per org and clears them per org', async () => {
    await storage.setGlobalDescribeCache('o1', { sobjects: [{ name: 'Account' }] });
    await storage.setSObjectDescribeCache('o1', 'Account', { name: 'Account' });
    await storage.setSObjectDescribeCache('o2', 'Account', { name: 'Account2' });
    expect((await storage.getMetadataCache('o1')).global.data.sobjects[0].name).toBe('Account');
    expect((await storage.getSObjectDescribeCache('o1', 'Account')).data.name).toBe('Account');
    await storage.clearMetadataCache('o1');
    expect(await storage.getSObjectDescribeCache('o1', 'Account')).toBeNull();
    expect((await storage.getSObjectDescribeCache('o2', 'Account')).data.name).toBe('Account2');
  });
});

describe('mapLimit', () => {
  it('limits concurrency and keeps order', async () => {
    const { mapLimit } = await import('../src/lib/concurrency.js');
    let inFlight = 0;
    let peak = 0;
    const out = await mapLimit([1, 2, 3, 4, 5, 6], 2, async n => {
      peak = Math.max(peak, ++inFlight);
      await new Promise(r => setTimeout(r, 5));
      inFlight--;
      if (n === 4) throw new Error('four');
      return n * 10;
    });
    expect(peak).toBe(2);
    expect(out.map(r => (r.ok ? r.value : r.error.message))).toEqual([10, 20, 30, 'four', 50, 60]);
  });
});

describe('metadata retrieve and deploy', () => {
  let md;
  beforeAll(async () => {
    // Earlier tests reset the module registry; load one consistent set of modules.
    vi.resetModules();
    storage = await import('../src/lib/storage.js');
    await storage.loadSession();
    await storage.loadUnencryptedTokensIfAny();
    md = await import('../src/lib/metadataApi.js');
  });
  const soapHandler = log => (url, opts) => {
    if (url.endsWith('/services/data/')) return resp(200, []);
    const body = String(opts.body || '');
    const op = /<met:(\w+)>/.exec(body.split('<env:Body>')[1] || '')?.[1];
    log.push(op);
    const xml = inner =>
      new Response(
        `<soapenv:Envelope><soapenv:Body><r>${inner}</r></soapenv:Body></soapenv:Envelope>`,
        { status: 200 }
      );
    if (op === 'retrieve') return xml('<result><id>09S1</id><done>false</done></result>');
    if (op === 'checkRetrieveStatus')
      return xml(
        '<result><done>true</done><status>Succeeded</status><zipFile>UEsDBA==</zipFile></result>'
      );
    if (op === 'deploy') {
      expect(body).toContain('<met:ZipFile>UEsDBA==</met:ZipFile>');
      return xml('<result><id>0Af1</id></result>');
    }
    if (op === 'checkDeployStatus')
      return xml(
        '<result><done>true</done><status>Failed</status><success>false</success><numberComponentsDeployed>1</numberComponentsDeployed><numberComponentsTotal>2</numberComponentsTotal><numberComponentErrors>1</numberComponentErrors><details><componentFailures><componentType>ApexClass</componentType><fullName>Foo</fullName><lineNumber>3</lineNumber><problem>Variable does not exist: x</problem></componentFailures></details></result>'
      );
    return resp(500, 'unexpected');
  };

  it('retrieves a zip and deploys it, parsing component failures', async () => {
    const ops = [];
    handler = soapHandler(ops);
    const manifest = new Map([['ApexClass', new Set(['Foo', 'Bar'])]]);
    const pkg = await md.retrieve(ORG, manifest, { pollMs: 1 });
    expect(pkg.zipBase64).toBe('UEsDBA==');
    const res = await md.deploy(ORG, pkg.zipBase64, { checkOnly: true, pollMs: 1 });
    expect(ops).toEqual(['retrieve', 'checkRetrieveStatus', 'deploy', 'checkDeployStatus']);
    expect(res).toMatchObject({
      done: true,
      success: false,
      componentsDeployed: 1,
      componentErrors: 1,
    });
    expect(res.failures[0]).toEqual({
      type: 'ApexClass',
      name: 'Foo',
      file: null,
      line: '3',
      problem: 'Variable does not exist: x',
    });
    const retrieveCall = calls.find(c => String(c.body).includes('<met:retrieve>'));
    expect(String(retrieveCall.body)).toContain(
      '<met:members>Bar</met:members><met:members>Foo</met:members>'
    );
  });

  it('lets read-only orgs retrieve and validate, but not deploy', async () => {
    handler = soapHandler([]);
    const pkg = await md.retrieve(RO, new Map([['ApexClass', new Set(['Foo'])]]), { pollMs: 1 });
    await md.deploy(RO, pkg.zipBase64, { checkOnly: true, pollMs: 1 });
    await expect(md.deploy(RO, pkg.zipBase64, { checkOnly: false, pollMs: 1 })).rejects.toThrow(
      /read-only/
    );
  });

  it('audits real deploys but not retrieves or validations', async () => {
    handler = soapHandler([]);
    await md.retrieve(ORG, new Map([['ApexClass', new Set(['Foo'])]]), { pollMs: 1 });
    await md.deploy(ORG, 'UEsDBA==', { checkOnly: true, pollMs: 1 });
    expect(await storage.getAudit()).toHaveLength(0);
    await md.deploy(ORG, 'UEsDBA==', { checkOnly: false, pollMs: 1 });
    const audit = await storage.getAudit();
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ kind: 'deploy', checkOnly: false });
  });
});
