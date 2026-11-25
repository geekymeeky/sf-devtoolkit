// Test shim: fakes chrome.* and the Salesforce REST/SOAP APIs so the built extension pages
// can run in a normal browser. Used by the Playwright smoke tests (e2e/*.spec.js).
(function () {
  const now = Date.now();
  const seed = {
    orgs: {
      prod1: { id: 'prod1', label: 'Acme Production', username: 'dev@acme.com', env: 'production', group: 'Acme', tags: ['core'], instanceUrl: 'https://acme.my.salesforce.com', createdAt: now },
      uat1: { id: 'uat1', label: 'Acme UAT', username: 'dev@acme.com.uat', env: 'sandbox', group: 'Acme', tags: [], instanceUrl: 'https://acme--uat.sandbox.my.salesforce.com', createdAt: now },
      dev1: { id: 'dev1', label: 'Scratch Dev', username: 'me@dev.org', env: 'sandbox', group: null, tags: ['session'], instanceUrl: 'https://dev.my.salesforce.com', createdAt: now },
    },
    activeOrgId: new URLSearchParams(location.search).get('org') || 'uat1',
    showApiNames: new URLSearchParams(location.search).get('apinames') === '1',
    tokenVault: {
      prod1: { accessToken: 'x', refreshToken: 'r', instanceUrl: 'https://acme.my.salesforce.com' },
      uat1: { accessToken: 'x', refreshToken: 'r', instanceUrl: 'https://acme--uat.sandbox.my.salesforce.com' },
      dev1: { accessToken: 'x', refreshToken: 'r', instanceUrl: 'https://dev.my.salesforce.com' },
    },
    settings: { apiVersion: 'v66.0', theme: new URLSearchParams(location.search).get('theme') || 'dark' },
    savedQueries: {
      a: { id: 'a', name: 'Recent Accounts', soql: 'SELECT Id, Name FROM Account ORDER BY CreatedDate DESC LIMIT 20', tags: ['admin'], createdAt: now },
      b: { id: 'b', name: 'Active Users', soql: 'SELECT Id, Name, Username, Profile.Name FROM User WHERE IsActive = true', tags: [], createdAt: now },
    },
    history: [
      { id: 'h1', orgId: 'uat1', soql: 'SELECT Id, Name, Industry FROM Account LIMIT 50', rowCount: 50, ranAt: now - 60000, durationMs: 182, success: true },
      { id: 'h2', orgId: 'uat1', soql: 'SELECT Id FROM Contact WHERE Email = null', rowCount: 0, ranAt: now - 3600000, durationMs: 95, success: true },
    ],
    drafts: { uat1: 'SELECT Id, Name, Industry, AnnualRevenue, Owner.Name, CreatedDate\nFROM Account\nORDER BY CreatedDate DESC\nLIMIT 50' },
  };
  if (new URLSearchParams(location.search).get('ro') === '1') seed.orgs.prod1.readOnly = true;
  function area(init) {
    let data = JSON.parse(JSON.stringify(init || {}));
    const api = {
      get(keys, cb) {
        let out = {};
        if (keys == null) out = JSON.parse(JSON.stringify(data));
        else for (const k of [].concat(keys)) if (k in data) out[k] = JSON.parse(JSON.stringify(data[k]));
        cb && setTimeout(() => cb(out));
        return Promise.resolve(out);
      },
      set(o, cb) { Object.assign(data, JSON.parse(JSON.stringify(o))); cb && setTimeout(cb); return Promise.resolve(); },
      remove(k, cb) { for (const x of [].concat(k)) delete data[x]; cb && setTimeout(cb); return Promise.resolve(); },
      clear(cb) { data = {}; cb && setTimeout(cb); },
      setAccessLevel() {},
      onChanged: { addListener() {} },
    };
    return api;
  }
  window.chrome = {
    storage: { local: area(seed), session: area({}), onChanged: { addListener() {} } },
    runtime: {
      id: 'previewext', lastError: null,
      getURL: p => '/' + p.replace(/^\//, ''),
      getManifest: () => ({ version: '1.5.0', name: 'SF DevToolkit' }),
      sendMessage: (msg, cb) => {
        if (msg.action === 'fetchOrgHealth') setTimeout(() => cb && cb({ success: true, org: { id: '00D5g000000AbCdEAK', name: 'Acme UAT', env: 'sandbox' }, limits: { DailyApiRequests: { Max: 15000, Remaining: 12000 } }, isDebugMode: false, userId: '0055g000001XyZaAAK' }), 300);
        else if (msg.action === 'getRecordData') setTimeout(() => cb && cb({ success: true, objectLabel: 'Account', org: { name: 'Acme UAT', env: 'sandbox' }, fields: [
          { name: 'Id', label: 'Account ID', type: 'id', editable: false, value: '0015g00000AbCdEAAV' },
          { name: 'Name', label: 'Account Name', type: 'string', editable: true, value: 'Globex' },
          { name: 'Industry', label: 'Industry', type: 'picklist', editable: true, value: 'Technology' },
          { name: 'AnnualRevenue', label: 'Annual Revenue', type: 'currency', editable: true, value: 250000 },
          { name: 'Description', label: 'Description', type: 'textarea', editable: true, value: null },
          { name: 'CreatedDate', label: 'Created Date', type: 'datetime', editable: false, value: '2026-11-25T17:48:11.000+0000' },
          { name: 'Customer_Tier__c', label: 'Customer Tier', type: 'picklist', editable: true, value: 'Gold' },
        ] }), 200);
        else if (msg.action === 'updateRecordField') setTimeout(() => cb && cb({ success: true, value: msg.value }), 200);
        else cb && cb({ success: true });
      },
      onMessage: { addListener() {} },
    },
    identity: { getRedirectURL: () => 'https://previewext.chromiumapp.org/' },
    cookies: { getAll: async () => [], get: async () => null },
    tabs: { query: async () => [], create: () => {} },
    scripting: { executeScript: async () => [] },
    windows: { create: () => {} },
  };

  const industries = ['Technology', 'Finance', 'Healthcare', 'Retail', 'Energy', null];
  const makeAccounts = n => Array.from({ length: n }, (_, i) => ({
    attributes: { type: 'Account', url: '/services/data/v66.0/sobjects/Account/001' + String(i).padStart(15, '0') },
    Id: '0015g00000' + String(i).padStart(8, 'A').slice(0, 8),
    Name: ['Globex', 'Initech', 'Umbrella', 'Hooli', 'Stark Industries', 'Wayne Enterprises', 'Acme Corp', 'Soylent'][i % 8] + (i > 7 ? ' ' + i : ''),
    Industry: industries[i % industries.length],
    AnnualRevenue: i % 4 === 0 ? null : (i + 1) * 125000,
    Owner: { attributes: { type: 'User' }, Name: ['Ada Lovelace', 'Grace Hopper', 'Linus T'][i % 3] },
    CreatedDate: new Date(now - i * 86400000 * 3).toISOString().replace('Z', '+0000'),
  }));
  const accounts = makeAccounts(50);
  const fieldsFor = obj => [
    { name: 'Id', label: `${obj} ID`, type: 'id', length: 18, updateable: false, nillable: false },
    { name: 'Name', label: 'Name', type: 'string', length: 255, updateable: true, nillable: false },
    { name: 'Industry', label: 'Industry', type: 'picklist', length: 255, updateable: true, nillable: true, picklistValues: industries.filter(Boolean).map(v => ({ value: v, label: v, active: true })) },
    { name: 'AnnualRevenue', label: 'Annual Revenue', type: 'currency', updateable: true, nillable: true },
    { name: 'OwnerId', label: 'Owner ID', type: 'reference', referenceTo: ['User'], relationshipName: 'Owner', updateable: true, nillable: false },
    { name: 'CreatedDate', label: 'Created Date', type: 'datetime', updateable: false, nillable: false },
    { name: 'Customer_Tier__c', label: 'Customer Tier', type: 'picklist', custom: true, updateable: true, nillable: true, picklistValues: [] },
  ];
  const sobjects = ['Account', 'Contact', 'Opportunity', 'Lead', 'Case', 'User', 'Invoice__c', 'Customer_Tier__mdt'].map(n => ({ name: n, label: n.replace(/__c|__mdt/, ''), custom: /__/.test(n), queryable: true, keyPrefix: '001' }));
  const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
  const realFetch = window.fetch.bind(window);
  window.fetch = async (input, opts = {}) => {
    const url = String(input);
    if (!/salesforce\.com|force\.com/.test(url)) return realFetch(input, opts);
    await new Promise(r => setTimeout(r, 120));
    const u = new URL(url);
    const p = u.pathname;
    if (p.endsWith('/limits/') || p.endsWith('/limits')) return json({ DailyApiRequests: { Max: 15000, Remaining: 11240 }, DataStorageMB: { Max: 1024, Remaining: 700 }, FileStorageMB: { Max: 2048, Remaining: 1900 }, DailyBulkV2QueryJobs: { Max: 10000, Remaining: 9990 } });
    if (p.endsWith('/oauth2/userinfo')) return json({ user_id: '0055g000001XyZaAAK', preferred_username: 'dev@acme.com.uat' });
    if (/\/query\/?$/.test(p)) {
      const q = u.searchParams.get('q') || '';
      if (/FROM\s+Organization/i.test(q)) return json({ totalSize: 1, done: true, records: [{ Id: '00D', Name: 'Acme', IsSandbox: true }] });
      if (/FROM\s+User/i.test(q)) return json({ totalSize: 3, done: true, records: ['Ada Lovelace', 'Grace Hopper', 'Linus T'].map((n, i) => ({ attributes: { type: 'User' }, Id: '005' + i, Name: n, Username: n.split(' ')[0].toLowerCase() + '@acme.com', IsActive: true, Profile: { Name: 'System Administrator' }, LastLoginDate: new Date(now - i * 3600000).toISOString() })) });
      if (/FROM\s+ApexLog/i.test(q)) return json({ totalSize: 3, done: true, records: [0, 1, 2].map(i => ({ Id: '07L' + i, Operation: ['/apex/Page', 'Execute Anonymous', 'API'][i], Status: 'Success', LogLength: 12034 * (i + 1), DurationMilliseconds: 120 + i * 40, StartTime: new Date(now - i * 600000).toISOString(), LogUser: { Name: 'Ada Lovelace' }, Request: 'Api', Application: 'Unknown', Location: 'Monitoring' })) });
      const lim = Math.min(Number((q.match(/LIMIT\s+(\d+)/i) || [])[1] || 50), 50000);
      const recs = makeAccounts(lim);
      return json({ totalSize: recs.length, done: true, records: recs });
    }
    if (/\/services\/Soap\/m\//.test(p)) {
      const op = (/<met:(\w+)>/.exec(String(opts.body).split('<env:Body>')[1] || '') || [])[1];
      const xml = inner => new Response(`<soapenv:Envelope><soapenv:Body><r>${inner}</r></soapenv:Body></soapenv:Envelope>`, { status: 200 });
      if (op === 'retrieve') return xml('<result><id>09S1</id></result>');
      if (op === 'checkRetrieveStatus') return xml('<result><done>true</done><status>Succeeded</status><zipFile>UEsDBA==</zipFile></result>');
      if (op === 'deploy') return xml('<result><id>0Af1</id></result>');
      if (op === 'checkDeployStatus') return xml('<result><done>true</done><status>Succeeded</status><success>true</success><numberComponentsDeployed>1</numberComponentsDeployed><numberComponentsTotal>1</numberComponentsTotal></result>');
    }
    if (/\/composite\/sobjects/.test(p)) {
      if ((opts.method || 'GET') === 'PATCH') return json(JSON.parse(opts.body).records.map(r => ({ id: r.id, success: true, errors: [] })));
      if (opts.method === 'DELETE') return json((u.searchParams.get('ids') || '').split(',').map(id => ({ id, success: true, errors: [] })));
    }
    if (/\/sobjects\/?$/.test(p)) return json({ sobjects });
    const d = p.match(/\/sobjects\/([^/]+)\/describe/);
    if (d) return json({ name: d[1], label: d[1], fields: fieldsFor(d[1]), childRelationships: [{ childSObject: 'Contact', field: 'AccountId', relationshipName: 'Contacts' }], recordTypeInfos: [], keyPrefix: '001', queryable: true, createable: true, updateable: true });
    if (/\/services\/data\/?$/.test(p)) return json([{ version: '66.0', url: '/services/data/v66.0' }]);
    if (/\/services\/data\/v[\d.]+\/?$/.test(p)) return json({ identity: 'https://login.salesforce.com/id/00D000000000001/005000000000001AAA' });
    if (/\/ApexLog\/[^/]+\/Body/.test(p)) return new Response("62.0 APEX_CODE,FINEST;APEX_PROFILING,INFO;CALLOUT,INFO;DB,INFO\n12:00:00.000 (1000000)|EXECUTION_STARTED\n12:00:00.000 (1100000)|CODE_UNIT_STARTED|[EXTERNAL]|execute_anonymous_apex\n12:00:00.001 (2000000)|METHOD_ENTRY|[3]|01p000000000001|AccountService.loadAll()\n12:00:00.002 (3000000)|SOQL_EXECUTE_BEGIN|[5]|Aggregations:0|SELECT Id FROM Contact WHERE AccountId = '001A'\n12:00:00.004 (5000000)|SOQL_EXECUTE_END|[5]|Rows:3\n12:00:00.005 (6000000)|SOQL_EXECUTE_BEGIN|[5]|Aggregations:0|SELECT Id FROM Contact WHERE AccountId = '001B'\n12:00:00.008 (9000000)|SOQL_EXECUTE_END|[5]|Rows:7\n12:00:00.009 (10000000)|USER_DEBUG|[8]|DEBUG|loaded 10 contacts\nsecond line of the debug message\n12:00:00.010 (11000000)|DML_BEGIN|[9]|Op:Update|Type:Contact|Rows:10\n12:00:00.020 (21000000)|DML_END|[9]\n12:00:00.021 (22000000)|METHOD_EXIT|[3]|01p000000000001|AccountService.loadAll()\n12:00:00.022 (23000000)|EXCEPTION_THROWN|[12]|System.NullPointerException: Attempt to de-reference a null object\n12:00:00.023 (24000000)|FATAL_ERROR|System.NullPointerException: Attempt to de-reference a null object\n12:00:00.024 (25000000)|LIMIT_USAGE_FOR_NS|(default)|\n  Number of SOQL queries: 2 out of 100\n  Number of DML statements: 1 out of 150\n  Maximum CPU time: 18 out of 10000\n12:00:00.030 (31000000)|CODE_UNIT_FINISHED|execute_anonymous_apex\n12:00:00.031 (32000000)|EXECUTION_FINISHED\n", { status: 200 });
    if (/\/tooling\/query/.test(p) && /TraceFlag|DebugLevel/.test(u.searchParams.get('q') || '')) return json({ totalSize: 0, done: true, records: [] });
    if (/\/tooling\/sobjects\/(TraceFlag|DebugLevel)/.test(p)) return json({ id: '7tf000000000001', success: true });
    return json({});
  };
})();
