// Salesforce client: launch, refresh, SOAP escaping, bulk pagination, session capture,
// and the background worker's per-tab org resolution.
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { installChrome, resp } from './helpers/chromeMock.js';

let storage, sf, opened, local;
let handler;
let fetchLog = [];
const ORG = {
  id: 'o1',
  label: 'Org',
  env: 'production',
  instanceUrl: 'https://o.my.salesforce.com',
};

beforeAll(async () => {
  ({ opened, local } = installChrome());
  vi.resetModules();
  storage = await import('../src/lib/storage.js');
  sf = await import('../src/lib/sfClient.js');
  await storage.loadSession();
  await storage.loadUnencryptedTokensIfAny();
  await storage.saveOrg(ORG);
});

beforeEach(() => {
  fetchLog = [];
  opened.length = 0;
  globalThis.fetch = vi.fn(async (url, opts = {}) => {
    fetchLog.push({ url: String(url), opts });
    return handler(String(url), opts);
  });
});

describe('smartLaunch', () => {
  it('refreshes an expired OAuth token, then uses the one-time frontdoor', async () => {
    await storage.setTokens('o1', {
      accessToken: 'OLD',
      refreshToken: 'RT',
      clientId: 'CID',
      loginHost: 'https://login.salesforce.com',
      instanceUrl: ORG.instanceUrl,
    });
    handler = (url, opts) => {
      const auth = opts.headers?.Authorization;
      if (url.endsWith('/services/oauth2/token'))
        return resp(200, { access_token: 'NEW', instance_url: ORG.instanceUrl });
      if (url.endsWith('/services/oauth2/singleaccess'))
        return auth === 'Bearer NEW'
          ? resp(200, { frontdoor_uri: 'https://o.my.salesforce.com/secur/frontdoor.jsp?otp=XYZ' })
          : resp(401, {});
      if (url.includes('/services/data/'))
        return auth === 'Bearer NEW' ? resp(200, {}) : resp(401, []);
      return resp(404, {});
    };
    expect(await sf.smartLaunch('o1')).toBe('frontdoor');
    expect(opened).toEqual(['https://o.my.salesforce.com/secur/frontdoor.jsp?otp=XYZ']);
    const t = await storage.getTokens('o1');
    expect(t.accessToken).toBe('NEW');
    expect(t.refreshToken).toBe('RT');
    const tokenCalls = fetchLog.filter(f => f.url.endsWith('/oauth2/token'));
    expect(tokenCalls).toHaveLength(1);
    expect(String(tokenCalls[0].opts.body)).toMatch(/grant_type=refresh_token/);
  });

  it('falls back to sid= when singleaccess is unavailable', async () => {
    handler = url =>
      url.endsWith('/singleaccess') ? resp(403, [{ message: 'no' }]) : resp(200, {});
    await sf.smartLaunch('o1');
    expect(opened[0]).toBe('https://o.my.salesforce.com/secur/frontdoor.jsp?sid=NEW');
  });

  it('opens the login page when nothing works, with no secrets in the URL', async () => {
    await storage.setTokens('o1', {
      accessToken: 'DEAD',
      refreshToken: null,
      instanceUrl: ORG.instanceUrl,
    });
    handler = () => resp(401, []);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await sf.smartLaunch('o1')).toBe('login-page');
    expect(opened[0]).toBe('https://o.my.salesforce.com/');
  });
});

describe('authedFetch', () => {
  it('shares one refresh across concurrent 401s and stores rotated tokens', async () => {
    await storage.setTokens('o1', {
      accessToken: 'STALE',
      refreshToken: 'RT',
      clientId: 'CID',
      loginHost: 'https://login.salesforce.com',
      instanceUrl: ORG.instanceUrl,
    });
    let refreshes = 0;
    handler = async (url, opts) => {
      if (url.endsWith('/oauth2/token')) {
        refreshes++;
        await new Promise(r => setTimeout(r, 20));
        return resp(200, {
          access_token: 'FRESH',
          instance_url: ORG.instanceUrl,
          refresh_token: 'RT2',
        });
      }
      return opts.headers.Authorization === 'Bearer FRESH' ? resp(200, { ok: 1 }) : resp(401, []);
    };
    await Promise.all([sf.getLimits(ORG), sf.getLimits(ORG), sf.describeGlobal(ORG)]);
    expect(refreshes).toBe(1);
    expect((await storage.getTokens('o1')).refreshToken).toBe('RT2');
  });
});

describe('loginWithSoap', () => {
  it('XML-escapes username and password', async () => {
    let body = '';
    handler = (url, opts) => {
      body = opts.body;
      return resp(
        200,
        '<x><sessionId>SID</sessionId><serverUrl>https://o.my.salesforce.com/services/Soap/u/66.0/00D</serverUrl></x>',
        { 'Content-Type': 'text/xml' }
      );
    };
    const r = await sf.loginWithSoap('o1', 'a&b@x.com', 'p<w>&"\'', 'TOK]]>');
    expect(r.accessToken).toBe('SID');
    expect(body).toContain('<n1:username>a&amp;b@x.com</n1:username>');
    expect(body).toContain('<n1:password>p&lt;w&gt;&amp;&quot;&apos;TOK]]&gt;</n1:password>');
  });
});

describe('bulk results', () => {
  it('follows Sforce-Locator and drops repeated headers', async () => {
    await storage.setTokens('o1', {
      accessToken: 'OK',
      refreshToken: null,
      instanceUrl: ORG.instanceUrl,
    });
    const pages = {
      '': ['"Id","Name"\n"1","a"\n"2","b"\n', 'L1'],
      L1: ['"Id","Name"\n"3","c"\n', 'L2'],
      L2: ['"Id","Name"\n"4","d"', 'null'],
    };
    const seen = [];
    handler = url => {
      const loc = new URL(url).searchParams.get('locator') || '';
      seen.push(loc);
      const [csv, next] = pages[loc];
      return new Response(csv, { status: 200, headers: { 'Sforce-Locator': next } });
    };
    const csv = await sf.getBulkQueryJobResults(ORG, 'JOB');
    expect(seen).toEqual(['', 'L1', 'L2']);
    expect(csv).toBe('"Id","Name"\n"1","a"\n"2","b"\n"3","c"\n"4","d"');
  });
});

describe('dataPath', () => {
  it('follows the API version setting', async () => {
    await storage.setSettings({ apiVersion: 'v64.0' });
    expect(await sf.dataPath('/limits/')).toBe('/services/data/v64.0/limits/');
    await storage.setSettings({ apiVersion: 'v66.0' });
  });
});

describe('session capture', () => {
  const acsme = url => {
    if (url.includes('/limits/'))
      return resp(200, { DailyApiRequests: { Max: 100, Remaining: 90 } });
    if (url.includes('FROM%20Organization'))
      return resp(200, { records: [{ Id: '00D000000000001', Name: 'Acsme', IsSandbox: false }] });
    if (url.endsWith('/services/oauth2/userinfo'))
      return resp(200, { preferred_username: 'me@acsme.com', user_id: '005000000000001AAA' });
    return resp(404, {});
  };

  it('labels envs from IsSandbox, keeps the active org, and never writes the sid to disk', async () => {
    await storage.setActiveOrgId('o1');
    chrome.cookies = {
      getAll: async ({ name }) =>
        name === 'sid' ? [{ domain: '.acsme.my.salesforce.com', value: 'SIDX' }] : [],
      get: async ({ url }) =>
        url.startsWith('https://acsme.my.salesforce.com') ? { value: 'SIDX' } : null,
    };
    handler = acsme;
    const { scanAndCaptureActiveSession } = await import('../src/lib/sessionScanner.js');
    const newId = await scanAndCaptureActiveSession(true);
    const org = (await storage.getOrgs())[newId];
    expect(org.env).toBe('production');
    expect(org.label).toBe('Acsme');
    expect(await storage.getActiveOrgId()).toBe('o1');
    expect((await storage.getTokens(newId)).accessToken).toBe('SIDX');
    expect(JSON.stringify(local._data().tokenVault)).not.toContain('SIDX');
    await scanAndCaptureActiveSession(false, () => {});
    expect(await storage.getActiveOrgId()).toBe(newId);
  });

  it('never replaces an OAuth connection for the same org', async () => {
    const acs = await storage.findOrgByInstanceUrl('https://acsme.my.salesforce.com');
    await storage.setTokens(acs.id, {
      accessToken: 'OAUTH',
      refreshToken: 'R',
      instanceUrl: acs.instanceUrl,
    });
    handler = acsme;
    const { scanAndCaptureActiveSession } = await import('../src/lib/sessionScanner.js');
    await scanAndCaptureActiveSession(true);
    expect((await storage.getTokens(acs.id)).accessToken).toBe('OAUTH');
  });

  it('captures several orgs without hanging on a frozen tab or an unresponsive org', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const savedCookies = chrome.cookies;
    const savedTabs = chrome.tabs;
    const savedScripting = chrome.scripting;
    try {
      chrome.cookies = {
        getAll: async ({ name }) =>
          name === 'sid'
            ? [
                { domain: '.alpha.my.salesforce.com', value: 'SID_A' },
                { domain: 'alpha.lightning.force.com', value: 'SID_A_LEX' },
                { domain: 'alpha--c.vf.force.com', value: 'SID_A_VF' },
                { domain: '.beta--dev.sandbox.my.salesforce.com', value: 'SID_B' },
                { domain: '.stuck.my.salesforce.com', value: 'SID_S' },
              ]
            : [],
        get: async () => null,
      };
      chrome.tabs = {
        ...savedTabs,
        query: async () => [
          { id: 1, url: 'https://alpha.lightning.force.com/lightning/page/home' },
          { id: 2, url: 'https://beta--dev.sandbox.lightning.force.com/', discarded: true },
          { id: 3, url: 'https://stuck.lightning.force.com/' },
        ],
      };
      // Tab 3 never answers, like a frozen or still-loading page.
      chrome.scripting = {
        executeScript: ({ target }) =>
          target.tabId === 3 ? new Promise(() => {}) : Promise.resolve([{ result: null }]),
      };
      handler = (url, opts) => {
        const { host } = new URL(url);
        const token = opts.headers?.Authorization;
        if (host === 'stuck.my.salesforce.com') {
          return new Promise((_, reject) =>
            opts.signal.addEventListener('abort', () => reject(new Error('aborted')))
          );
        }
        const good =
          (host === 'alpha.my.salesforce.com' && token === 'Bearer SID_A') ||
          (host === 'beta--dev.sandbox.my.salesforce.com' && token === 'Bearer SID_B');
        if (!good) return resp(401, [{ errorCode: 'INVALID_SESSION_ID' }]);
        if (url.includes('/limits/')) return resp(200, {});
        if (url.includes('FROM%20Organization'))
          return resp(200, {
            records: [
              {
                Name: host.startsWith('alpha') ? 'Alpha' : 'Beta',
                IsSandbox: !host.startsWith('alpha'),
              },
            ],
          });
        if (url.endsWith('/services/oauth2/userinfo'))
          return resp(200, { preferred_username: `me@${host.split('.')[0]}` });
        return resp(404, {});
      };

      const { scanAndCaptureActiveSession } = await import('../src/lib/sessionScanner.js');
      const done = scanAndCaptureActiveSession(true);
      await vi.advanceTimersByTimeAsync(20000);
      await done;

      const alpha = await storage.findOrgByInstanceUrl('https://alpha.my.salesforce.com');
      const beta = await storage.findOrgByInstanceUrl(
        'https://beta--dev.sandbox.my.salesforce.com'
      );
      expect(alpha).toMatchObject({ label: 'Alpha', env: 'production', username: 'me@alpha' });
      expect(beta).toMatchObject({ label: 'Beta', env: 'sandbox' });
      expect(await storage.findOrgByInstanceUrl('https://stuck.my.salesforce.com')).toBeNull();
      expect((await storage.getTokens(alpha.id)).accessToken).toBe('SID_A');
      // Visualforce hosts can't serve the REST API, so they are never probed.
      expect(fetchLog.some(f => f.url.includes('vf.force.com'))).toBe(false);
    } finally {
      vi.useRealTimers();
      chrome.cookies = savedCookies;
      chrome.tabs = savedTabs;
      chrome.scripting = savedScripting;
    }
  });
});

describe('background worker', () => {
  it("reports the tab's org, not the app's active org", async () => {
    let listener;
    chrome.runtime.onMessage = { addListener: fn => (listener = fn) };
    await import('../src/background.js');
    await storage.setActiveOrgId('o1');
    const calls = [];
    handler = (url, opts) => {
      calls.push(url);
      if (url.endsWith('/services/oauth2/userinfo'))
        return resp(200, { user_id: '005000000000001AAA' });
      if (url.includes('/limits/'))
        return resp(200, { DailyApiRequests: { Max: 100, Remaining: 40 } });
      if (url.includes('FROM%20Organization'))
        return resp(200, { records: [{ Id: '00D000000000001', Name: 'Acsme', IsSandbox: true }] });
      if (url.includes('/sobjects/User/'))
        return opts.method === 'PATCH'
          ? new Response(null, { status: 204 })
          : resp(200, { UserPreferencesUserDebugModePref: true });
      return resp(404, {});
    };
    const tab = {
      url: 'https://acsme.lightning.force.com/lightning/r/Account/001000000000001/view',
    };
    const res = await new Promise(r => listener({ action: 'fetchOrgHealth' }, { tab }, r));
    expect(res.success).toBe(true);
    expect(res.org).toMatchObject({ name: 'Acsme', env: 'sandbox' });
    expect(res.isDebugMode).toBe(true);
    expect(calls.every(u => u.startsWith('https://acsme.my.salesforce.com'))).toBe(true);
    const t = await new Promise(r =>
      listener({ action: 'toggleLwcDebugMode', enabled: false }, { tab }, r)
    );
    expect(t.success).toBe(true);
  });

  it('returns record fields for the record panel and saves typed edits with an audit entry', async () => {
    let listener;
    chrome.runtime.onMessage = { addListener: fn => (listener = fn) };
    vi.resetModules();
    storage = await import('../src/lib/storage.js');
    await storage.loadSession();
    await storage.loadUnencryptedTokensIfAny();
    await import('../src/background.js');
    let patched = null;
    handler = (url, opts) => {
      if (url.endsWith('/services/oauth2/userinfo'))
        return resp(200, { user_id: '005000000000001AAA' });
      if (url.includes('/sobjects/Account/describe'))
        return resp(200, {
          label: 'Account',
          fields: [
            { name: 'Name', label: 'Account Name', type: 'string', updateable: true },
            { name: 'NumberOfEmployees', label: 'Employees', type: 'int', updateable: true },
            { name: 'CreatedDate', label: 'Created Date', type: 'datetime', updateable: false },
          ],
        });
      if (url.includes('/sobjects/Account/001000000000001AAA')) {
        if (opts.method === 'PATCH') {
          patched = JSON.parse(opts.body);
          return new Response(null, { status: 204 });
        }
        return resp(200, {
          Name: 'Globex',
          NumberOfEmployees: 5,
          CreatedDate: '2026-01-01T00:00:00.000+0000',
        });
      }
      return resp(404, {});
    };
    const tab = {
      url: 'https://acsme.lightning.force.com/lightning/r/Account/001000000000001AAA/view',
    };
    const send = msg => new Promise(r => listener(msg, { tab }, r));
    const data = await send({
      action: 'getRecordData',
      sObjectType: 'Account',
      id: '001000000000001AAA',
    });
    expect(data.success).toBe(true);
    expect(data.fields.map(f => [f.name, f.editable])).toEqual([
      ['Name', true],
      ['CreatedDate', false],
      ['NumberOfEmployees', true],
    ]);
    const bad = await send({
      action: 'updateRecordField',
      sObjectType: 'Account',
      id: '001000000000001AAA',
      field: 'NumberOfEmployees',
      value: '4.5',
    });
    expect(bad).toMatchObject({ success: false });
    expect(bad.error).toMatch(/whole number/);
    const locked = await send({
      action: 'updateRecordField',
      sObjectType: 'Account',
      id: '001000000000001AAA',
      field: 'CreatedDate',
      value: 'x',
    });
    expect(locked.error).toMatch(/can't be edited/);
    const ok = await send({
      action: 'updateRecordField',
      sObjectType: 'Account',
      id: '001000000000001AAA',
      field: 'NumberOfEmployees',
      value: '42',
      before: 5,
    });
    expect(ok).toMatchObject({ success: true, value: 42 });
    expect(patched).toEqual({ NumberOfEmployees: 42 });
    await new Promise(r => setTimeout(r, 20));
    const [entry] = await storage.getAudit();
    expect(entry).toMatchObject({ kind: 'update', source: 'record-panel', objectName: 'Account' });
    expect(entry.changes[0]).toEqual({
      id: '001000000000001AAA',
      before: { NumberOfEmployees: 5 },
      after: { NumberOfEmployees: 42 },
    });
  });
});
