// Test shim: fakes chrome.* and the Salesforce REST/SOAP APIs so the built extension pages
// can run in a normal browser. Used by the Playwright smoke tests (e2e/*.spec.js).
(function () {
  // No native save dialogs in tests: exports fall back to a normal download.
  delete window.showSaveFilePicker;
  // Test-only: open shadow roots on the fake Salesforce page so Playwright can see inside
  // the content script's UI (it uses a closed root in real use).
  if (/sfpage|\/lightning\//.test(location.pathname)) {
    const attach = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (init) {
      return attach.call(this, { ...init, mode: 'open' });
    };
  }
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
  // ?empty=1: first run, nothing saved yet.
  if (new URLSearchParams(location.search).get('empty') === '1') {
    seed.orgs = {};
    seed.tokenVault = {};
    seed.activeOrgId = null;
    delete seed.drafts;
  }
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
        else if (msg.action === 'paletteInit') setTimeout(() => cb && cb({ success: true, objects: [{ name: 'Account', label: 'Account' }, { name: 'Invoice__c', label: 'Invoice', custom: true }], recent: [{ type: 'Contact', id: '003000000000001AAA', name: 'Ada Lovelace' }], fields: [{ name: 'Customer_Tier__c', label: 'Customer Tier', type: 'picklist' }, { name: 'Industry', label: 'Industry', type: 'picklist' }] }), 80);
        else if (msg.action === 'paletteSearch') setTimeout(() => cb && cb({ success: true, apex: /acc/i.test(msg.query) ? [{ id: '01p000000000001', name: 'AccountService' }] : [], flows: [], users: /ada/i.test(msg.query) ? [{ id: '0050', name: 'Ada Lovelace', username: 'ada@acme.com' }] : [] }), 80);
        else if (msg.action === 'updateRecordField') setTimeout(() => cb && cb({ success: true, value: msg.value }), 200);
        else cb && cb({ success: true });
      },
      onMessage: { addListener() {} },
    },
    identity: { getRedirectURL: () => 'https://previewext.chromiumapp.org/' },
    // ?capture=1: a logged-in Salesforce tab whose session can be picked up.
    cookies: {
      getAll: async ({ name } = {}) =>
        name === 'sid' &&
        (new URLSearchParams(location.search).get('capture') === '1' ||
          (new URLSearchParams(location.search).get('capture') === 'later' && window.__sfLoggedIn))
          ? [{ name: 'sid', domain: 'newco.my.salesforce.com', value: '00D000000000001!session' }]
          : [],
      get: async () => null,
    },
    tabs: { query: async () => [], create: () => {} },
    scripting: { executeScript: async () => [] },
    windows: { create: () => {} },
  };
  // ?noaccess=1 simulates Firefox before the user allows Salesforce sites.
  if (new URLSearchParams(location.search).get('noaccess') === '1') {
    let granted = false;
    window.chrome.permissions = {
      contains: async () => granted,
      request: async () => (granted = true),
    };
    window.chrome.runtime.getManifest = () => ({ version: '1.5.0', host_permissions: ['https://*.salesforce.com/*'] });
  }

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
    { name: 'Name', label: 'Name', type: 'string', length: 255, updateable: true, createable: true, nillable: false, permissionable: false },
    { name: 'Industry', label: 'Industry', type: 'picklist', length: 255, updateable: true, createable: true, nillable: true, permissionable: true, picklistValues: industries.filter(Boolean).map(v => ({ value: v, label: v, active: true })) },
    { name: 'AnnualRevenue', label: 'Annual Revenue', type: 'currency', updateable: true, createable: true, nillable: true },
    { name: 'OwnerId', label: 'Owner ID', type: 'reference', referenceTo: ['User'], relationshipName: 'Owner', updateable: true, createable: true, defaultedOnCreate: true, nillable: false },
    { name: 'CreatedDate', label: 'Created Date', type: 'datetime', updateable: false, nillable: false },
    { name: 'Customer_Tier__c', label: 'Customer Tier', type: 'picklist', custom: true, updateable: true, createable: true, nillable: true, picklistValues: [] },
  ];
  const sobjects = ['Account', 'Contact', 'Opportunity', 'Lead', 'Case', 'User', 'Invoice__c', 'Customer_Tier__mdt', 'Order_Shipped__e', 'AccountChangeEvent'].map(n => ({ name: n, label: n.replace(/__c|__mdt/, ''), custom: /__/.test(n), queryable: true, keyPrefix: { Account: '001', Contact: '003', Opportunity: '006', Lead: '00Q', Case: '500', User: '005', Invoice__c: 'a01' }[n] }));
  const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
  const realFetch = window.fetch.bind(window);
  window.fetch = async (input, opts = {}) => {
    const url = String(input);
    // Fake Anthropic Messages API (streaming) for the opt-in AI assistant.
    if (/api\.anthropic\.com\/v1\/messages/.test(url)) {
      const req = JSON.parse(String(opts.body || (input.body ?? '{}')));
      const headers = new Headers(opts.headers || (input instanceof Request ? input.headers : {}));
      window.__aiRequest = { body: req, auth: headers.get('authorization') || headers.get('x-api-key'), beta: headers.get('anthropic-beta') };
      const sys = Array.isArray(req.system) ? req.system.map(b => b.text).join(' ') : String(req.system || '');
      const reply = /You write Salesforce SOQL/.test(sys)
        ? JSON.stringify({ soql: "SELECT Id, Name FROM Account WHERE Industry = 'Technology' LIMIT 50", explanation: 'Technology accounts.' })
        : /unit tests/.test(sys)
          ? "```apex\n@isTest\nprivate class AccountServiceTest2 {\n  @isTest static void one() { System.assertEquals(1, AccountService.one()); }\n}\n```\nCovers one()."
          : '## What happened\nTwo queries ran inside a loop (line 5). Move the query out of the loop.';
      const ev = (type, data) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
      const body =
        ev('message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', model: req.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 0 } } }) +
        ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }) +
        ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: reply } }) +
        ev('content_block_stop', { index: 0 }) +
        ev('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 20 } }) +
        ev('message_stop', {});
      await new Promise(r => setTimeout(r, 150));
      return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream', 'request-id': 'req_1' } });
    }
    if (!/salesforce\.com|force\.com/.test(url)) return realFetch(input, opts);
    await new Promise(r => setTimeout(r, 120));
    const u = new URL(url);
    const p = u.pathname;
    if (p.endsWith('/limits/recordCount')) return json({ sObjects: [{ name: 'Account', count: 1200 }, { name: 'Contact', count: 5400 }] });
    if (/\/composite\/sobjects\/?$/.test(p) && opts.method === 'POST') { const b = JSON.parse(opts.body); window.__compositeRecords = b.records; return json(b.records.map((_, i) => ({ id: '01k00000000000' + i, success: true, errors: [] }))); }
    if (/\/tooling\/sobjects\/CustomField\/?$/.test(p) && opts.method === 'POST') { window.__createdField = JSON.parse(opts.body); return json({ id: '00N000000000001', success: true, errors: [] }, 201); }
    if (p.endsWith('/limits/') || p.endsWith('/limits')) return json({ DailyApiRequests: { Max: 15000, Remaining: 11240 }, DataStorageMB: { Max: 1024, Remaining: 700 }, FileStorageMB: { Max: 2048, Remaining: 1900 }, DailyBulkV2QueryJobs: { Max: 10000, Remaining: 9990 } });
    if (p.endsWith('/oauth2/userinfo')) return json({ user_id: '0055g000001XyZaAAK', preferred_username: 'dev@acme.com.uat' });
    // SOSL: name search across a few objects.
    if (/\/search\/?$/.test(p)) {
      const q = u.searchParams.get('q') || '';
      const term = (q.match(/FIND\s*\{([^}]*)\}/i)?.[1] || '').replace(/\\(.)/g, '$1').toLowerCase();
      window.__lastSosl = q;
      const all = [
        { attributes: { type: 'Account', url: '' }, Id: '0015g00000AAAAAAA0', Name: 'Globex' },
        { attributes: { type: 'Contact', url: '' }, Id: '0035g00000AAAAAAA1', Name: 'Hank Globex', Email: 'hank@globex.com' },
        { attributes: { type: 'Account', url: '' }, Id: '0015g00000AAAAAAA1', Name: 'Initech' },
      ];
      return json({ searchRecords: all.filter(r => r.Name.toLowerCase().includes(term)) });
    }
    if (/\/query\/?$/.test(p)) {
      const q = u.searchParams.get('q') || '';
      if (u.searchParams.get('explain')) return json({ plans: [
        { cardinality: 50, fields: [], leadingOperationType: 'TableScan', relativeCost: 2.3, sobjectCardinality: 5000, sobjectType: 'Account', notes: [] },
        { cardinality: 5, fields: ['Industry'], leadingOperationType: 'Index', relativeCost: 0.4, sobjectCardinality: 5000, sobjectType: 'Account', notes: [] },
      ] });
      // 2.1: code search, limits, flow scan, PushTopics, access matrix, field wizard
      if (/SELECT Id, Metadata FROM Flow WHERE Id/i.test(q)) return json({ totalSize: 1, done: true, records: [{ Id: '301A3', Metadata: {
        start: { connector: { targetReference: 'Each_Lead' } },
        loops: [{ name: 'Each_Lead', nextValueConnector: { targetReference: 'Update_Lead' } }],
        recordUpdates: [{ name: 'Update_Lead', connector: { targetReference: 'Each_Lead' } }],
      } }] });
      if (/FROM\s+(ApexTrigger|ApexPage|ApexComponent|AuraDefinition|LightningComponentResource)\b/i.test(q)) return json({ totalSize: 0, done: true, records: [] });
      if (/FROM\s+Certificate\b/i.test(q)) return json({ totalSize: 2, done: true, records: [
        { Id: '0P1', DeveloperName: 'SSO_Cert', MasterLabel: 'SSO Cert', ExpirationDate: new Date(now + 10 * 86400000).toISOString() },
        { Id: '0P2', DeveloperName: 'Api_Cert', MasterLabel: 'API Cert', ExpirationDate: new Date(now + 400 * 86400000).toISOString() },
      ] });
      if (/FROM\s+PushTopic\b/i.test(q)) return json({ totalSize: 1, done: true, records: [{ Id: '0IF1', Name: 'AccountUpdates', Query: 'SELECT Id, Name FROM Account', ApiVersion: 66 }] });
      if (/FROM\s+PermissionSetAssignment/i.test(q) && /Assignee\.IsActive/i.test(q)) return json({ totalSize: 3, done: true, records: [
        { AssigneeId: '0050', Assignee: { Name: 'Ada Lovelace', Username: 'ada@acme.com', Profile: { Name: 'System Administrator' } }, PermissionSet: { Name: 'X00e1', Label: 'X00e1', IsOwnedByProfile: true, PermissionsModifyAllData: true, PermissionsApiEnabled: true } },
        { AssigneeId: '0050', Assignee: { Name: 'Ada Lovelace', Username: 'ada@acme.com', Profile: { Name: 'System Administrator' } }, PermissionSet: { Name: 'Sales_Ops', Label: 'Sales Ops', IsOwnedByProfile: false, PermissionsExportReport: true } },
        { AssigneeId: '0051', Assignee: { Name: 'Grace Hopper', Username: 'grace@acme.com', Profile: { Name: 'Standard User' } }, PermissionSet: { Name: 'X00e2', Label: 'X00e2', IsOwnedByProfile: true, PermissionsApiEnabled: true } },
      ] });
      if (/FROM\s+PermissionSet\s+WHERE\s+IsOwnedByProfile/i.test(q)) return json({ totalSize: 1, done: true, records: [{ Id: '0PS2', Label: 'Sales Ops', Name: 'Sales_Ops' }] });
      // Flows
      if (/FROM\s+FlowDefinition/i.test(q)) return json({ totalSize: 2, done: true, records: [
        { Id: '300A', DeveloperName: 'Lead_Router', MasterLabel: 'Lead Router', ActiveVersionId: '301A3', LatestVersionId: '301A4' },
        { Id: '300B', DeveloperName: 'Case_Escalation', MasterLabel: 'Case Escalation', ActiveVersionId: '301B1', LatestVersionId: '301B1' },
      ] });
      if (/FROM\s+Flow\b/i.test(q)) {
        const gone = window.__deletedFlows || [];
        const v = (id, def, n, status) => ({ Id: id, DefinitionId: def, VersionNumber: n, Status: status, MasterLabel: def === '300A' ? 'Lead Router' : 'Case Escalation', ProcessType: 'AutoLaunchedFlow', LastModifiedDate: new Date(now - (10 - n) * 86400000).toISOString(), LastModifiedBy: { Name: 'Ada Lovelace' } });
        return json({ totalSize: 5, done: true, records: [v('301A1', '300A', 1, 'Obsolete'), v('301A2', '300A', 2, 'Obsolete'), v('301A3', '300A', 3, 'Active'), v('301A4', '300A', 4, 'Draft'), v('301B1', '300B', 1, 'Active')].filter(r => !gone.includes(r.Id)) });
      }
      if (/FROM\s+FlowInterview/i.test(q)) return json({ totalSize: 2, done: true, records: [
        { Id: '0Fo1', InterviewLabel: 'Lead Router 11/26/2026 9:00 AM', CurrentElement: 'Wait_For_Approval', PauseLabel: 'Waiting for manager', InterviewStatus: 'Paused', CreatedDate: new Date(now - 3600000).toISOString(), CreatedBy: { Name: 'Grace Hopper' } },
        { Id: '0Fo2', InterviewLabel: 'Case Escalation 11/26/2026 8:00 AM', CurrentElement: 'Update_Case', InterviewStatus: 'Error', CreatedDate: new Date(now - 7200000).toISOString(), CreatedBy: { Name: 'Linus T' } },
      ] });
      // Apex tests
      if (/FROM\s+ApexClass\s+WHERE\s+NamespacePrefix\s*=\s*null/i.test(q)) return json({ totalSize: 3, done: true, records: [
        { Id: '01p000000000T01', Name: 'AccountServiceTest', Body: '@isTest\nprivate class AccountServiceTest { @isTest static void loads() {} @isTest static void saves() {} }' },
        { Id: '01p000000000T02', Name: 'InvoiceTest', Body: '@IsTest public class InvoiceTest { static testMethod void totals() {} }' },
        { Id: '01p000000000S01', Name: 'AccountService', Body: 'public class AccountService {\n  // not a test: @isTest in a comment\n  public static Integer one() {\n    return 1;\n  }\n}' },
      ] });
      if (/FROM\s+ApexTestSuite/i.test(q)) return json({ totalSize: 1, done: true, records: [{ Id: '05F000000000001', TestSuiteName: 'Smoke' }] });
      if (/FROM\s+TestSuiteMembership/i.test(q)) return json({ totalSize: 1, done: true, records: [{ ApexTestSuiteId: '05F000000000001', ApexClassId: '01p000000000T01' }] });
      if (/FROM\s+ApexTestQueueItem/i.test(q)) return json({ totalSize: 2, done: true, records: [
        { Id: '709A', ApexClassId: '01p000000000T01', ApexClass: { Name: 'AccountServiceTest' }, Status: 'Completed' },
        { Id: '709B', ApexClassId: '01p000000000T02', ApexClass: { Name: 'InvoiceTest' }, Status: 'Completed' },
      ] });
      if (/FROM\s+ApexTestResult/i.test(q)) {
        const all = [
          { Id: '07M1', ApexClassId: '01p000000000T01', ApexClass: { Name: 'AccountServiceTest' }, MethodName: 'loads', Outcome: 'Pass', RunTime: 41 },
          { Id: '07M2', ApexClassId: '01p000000000T01', ApexClass: { Name: 'AccountServiceTest' }, MethodName: 'saves', Outcome: 'Fail', Message: 'System.AssertException: Assertion Failed: Expected: 2, Actual: 1', StackTrace: 'Class.AccountServiceTest.saves: line 12, column 1', RunTime: 77 },
          { Id: '07M3', ApexClassId: '01p000000000T02', ApexClass: { Name: 'InvoiceTest' }, MethodName: 'totals', Outcome: 'Pass', RunTime: 12 },
        ];
        const reran = window.__lastTestRun && window.__lastTestRun.tests;
        return json({ totalSize: 3, done: true, records: reran ? all.filter(r => r.Outcome === 'Fail').map(r => ({ ...r, Outcome: 'Pass', Message: null })) : all });
      }
      if (/FROM\s+ApexCodeCoverageAggregate/i.test(q)) return json({ totalSize: 2, done: true, records: [
        { ApexClassOrTriggerId: '01p000000000S01', ApexClassOrTrigger: { Name: 'AccountService' }, NumLinesCovered: 1, NumLinesUncovered: 1, Coverage: { coveredLines: [3], uncoveredLines: [4] } },
        { ApexClassOrTriggerId: '01q000000000001', ApexClassOrTrigger: { Name: 'AccountTrigger' }, NumLinesCovered: 9, NumLinesUncovered: 1, Coverage: { coveredLines: [1, 2], uncoveredLines: [3] } },
      ] });
      if (/FROM\s+ApexClass\s+WHERE\s+Id\s*=/i.test(q)) return json({ totalSize: 1, done: true, records: [{ Id: '01p000000000S01', Name: 'AccountService', Body: 'public class AccountService {\n  // not a test: @isTest in a comment\n  public static Integer one() {\n    return 1;\n  }\n}' }] });
      if (/SELECT COUNT\(\) FROM/i.test(q)) { const f = (q.match(/WHERE (\w+) != null/) || [])[1]; return json({ totalSize: !f ? 200 : f === 'Name' ? 200 : f === 'Industry' ? 150 : 10, done: true, records: [] }); }
      if (/Nmae/.test(q)) return json([{ errorCode: 'INVALID_FIELD', message: "\nSELECT Id, Nmae FROM Account\n           ^\nERROR at Row:1:Column:12\nNo such column 'Nmae' on entity 'Account'." }], 400);
      if (/FROM\s+Organization/i.test(q)) return json({ totalSize: 1, done: true, records: [{ Id: '00D', Name: 'Acme', IsSandbox: true }] });
      // Security analyzer
      if (/FROM\s+PermissionSetAssignment/i.test(q)) {
        const ps = (id, label, extra = {}) => ({ PermissionSetId: id, PermissionSet: { Name: label.replace(/\W/g, '_'), Label: label, ...extra } });
        const byUser = {
          '0050': [ps('0PS1', 'X00e1', { IsOwnedByProfile: true, Profile: { Name: 'System Administrator' } }), ps('0PS2', 'Sales Ops')],
          '0051': [ps('0PS3', 'X00e2', { IsOwnedByProfile: true, Profile: { Name: 'Standard User' } })],
        };
        return json({ totalSize: 1, done: true, records: byUser[(q.match(/AssigneeId = '(\w+)'/) || [])[1]] || [] });
      }
      if (/FROM\s+ObjectPermissions/i.test(q) && /ParentId IN/i.test(q)) return json({ totalSize: 3, done: true, records: [
        { ParentId: '0PS1', SobjectType: 'Account', PermissionsRead: true, PermissionsCreate: true, PermissionsEdit: true, PermissionsDelete: true },
        { ParentId: '0PS2', SobjectType: 'Account', PermissionsRead: true, PermissionsViewAllRecords: true },
        { ParentId: '0PS3', SobjectType: 'Account', PermissionsRead: true },
      ] });
      if (/FROM\s+FieldPermissions/i.test(q) && /ParentId IN/i.test(q)) return json({ totalSize: 2, done: true, records: [
        { ParentId: '0PS1', Field: 'Account.Industry', PermissionsRead: true, PermissionsEdit: true },
        { ParentId: '0PS3', Field: 'Account.Industry', PermissionsRead: true, PermissionsEdit: false },
      ] });
      if (/FROM\s+UserRecordAccess/i.test(q)) return json({ totalSize: 1, done: true, records: [{ HasReadAccess: true, HasEditAccess: false, HasDeleteAccess: false, HasTransferAccess: false, HasAllAccess: false, MaxAccessLevel: 'Read' }] });
      if (/FROM\s+EntityDefinition/i.test(q)) return json({ totalSize: 1, done: true, records: [{ QualifiedApiName: 'Account', InternalSharingModel: 'Private', ExternalSharingModel: 'Private' }] });
      if (/SELECT OwnerId, Owner.Name FROM Account/i.test(q)) return json({ totalSize: 1, done: true, records: [{ OwnerId: '0050', Owner: { Name: 'Ada Lovelace' } }] });
      if (/FROM\s+AccountShare/i.test(q)) return json({ totalSize: 2, done: true, records: [
        { UserOrGroupId: '0050', RowCause: 'Owner', AccountAccessLevel: 'All' },
        { UserOrGroupId: '00G000000000001', RowCause: 'Rule', AccountAccessLevel: 'Read' },
      ] });
      if (/FROM\s+Group\s+WHERE/i.test(q)) return json({ totalSize: 1, done: true, records: [{ Id: '00G000000000001', Name: 'West Sales', DeveloperName: 'West_Sales', Type: 'Regular' }] });
      if (/FROM\s+GroupMember/i.test(q)) return json({ totalSize: 1, done: true, records: [{ GroupId: '00G000000000001' }] });
      if (/FROM\s+UserRole/i.test(q)) return json({ totalSize: 1, done: true, records: [{ Id: '00E1', Name: 'CEO', ParentRoleId: null }] });
      if (/FROM\s+User/i.test(q)) return json({ totalSize: 3, done: true, records: ['Ada Lovelace', 'Grace Hopper', 'Linus T'].map((n, i) => ({ attributes: { type: 'User' }, Id: '005' + i, Name: n, Username: n.split(' ')[0].toLowerCase() + '@acme.com', IsActive: true, UserRoleId: i ? '00E2' : '00E1', UserRole: { Name: i ? 'Sales Rep' : 'CEO' }, Profile: { Name: i ? 'Standard User' : 'System Administrator' }, LastLoginDate: new Date(now - i * 3600000).toISOString() })) });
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
    if (/\/tooling\/sobjects\/Flow\/(\w+)/.test(p) && opts.method === 'DELETE') { (window.__deletedFlows ||= []).push(p.split('/').pop()); return new Response(null, { status: 204 }); }
    if (/\/sobjects\/Order_Shipped__e\/?$/.test(p) && opts.method === 'POST') { window.__published = JSON.parse(opts.body); return json({ id: 'e00000000000001', success: true, errors: [] }, 201); }
    if (/\/cometd\//.test(p)) {
      const [m] = JSON.parse(opts.body);
      if (m.channel === '/meta/handshake') return json([{ channel: m.channel, successful: true, clientId: 'cid1', version: '1.0' }]);
      if (m.channel === '/meta/subscribe') { window.__subscribed = m; return json([{ channel: m.channel, successful: true, subscription: m.subscription }]); }
      if (m.channel === '/meta/disconnect') return json([{ channel: m.channel, successful: true }]);
      if (m.channel === '/meta/connect') {
        window.__connects = (window.__connects || 0) + 1;
        if (window.__connects === 1) return json([{ channel: '/meta/connect', successful: true, advice: { reconnect: 'retry', interval: 0 } }, { channel: window.__subscribed.subscription, data: { event: { replayId: 41 }, payload: { Order_Number__c: 'A-1001', Status__c: 'Shipped' } } }]);
        await new Promise(r => setTimeout(r, 400));
        return json([{ channel: '/meta/connect', successful: true }]);
      }
    }
    if (/\/tooling\/runTestsAsynchronous/.test(p)) { window.__lastTestRun = JSON.parse(opts.body); return json('707000000000001'); }
    if (/\/jobs\/ingest\/?$/.test(p) && opts.method === 'POST') return json({ id: '750INGEST1', state: 'Open' });
    if (/\/jobs\/ingest\/[^/]+\/batches/.test(p)) { window.__lastIngestCsv = String(opts.body); return new Response('', { status: 201 }); }
    if (/\/jobs\/ingest\/[^/]+\/?$/.test(p) && opts.method === 'PATCH') return json({ id: '750INGEST1', state: 'UploadComplete' });
    if (/\/jobs\/ingest\/[^/]+\/?$/.test(p)) return json({ id: '750INGEST1', state: 'JobComplete', numberRecordsProcessed: (window.__lastIngestCsv || '').trim().split('\n').length - 1, numberRecordsFailed: 0 });
    if (/\/composite\/sobjects/.test(p)) {
      if ((opts.method || 'GET') === 'PATCH') return json(JSON.parse(opts.body).records.map(r => ({ id: r.id, success: true, errors: [] })));
      if (opts.method === 'DELETE') return json((u.searchParams.get('ids') || '').split(',').map(id => ({ id, success: true, errors: [] })));
    }
    if (/\/sobjects\/?$/.test(p)) return json({ sobjects });
    const d = p.match(/\/sobjects\/([^/]+)\/describe/);
    if (d) {
      const rel = {
        Account: { refs: [], children: [['Contact', 'AccountId', 'Contacts'], ['Opportunity', 'AccountId', 'Opportunities'], ['Case', 'AccountId', 'Cases'], ['Invoice__c', 'Account__c', 'Invoices__r', true], ['AccountHistory', 'AccountId', 'Histories']] },
        Contact: { refs: [['AccountId', 'Account'], ['ReportsToId', 'Contact']], children: [['Case', 'ContactId', 'Cases']] },
        Opportunity: { refs: [['AccountId', 'Account']], children: [] },
        Case: { refs: [['AccountId', 'Account'], ['ContactId', 'Contact']], children: [] },
        Invoice__c: { refs: [['Account__c', 'Account', true]], children: [] },
      }[d[1]] || { refs: [], children: [] };
      if (d[1] === 'Order_Shipped__e') return json({ name: d[1], label: 'Order Shipped', fields: [{ name: 'ReplayId', type: 'string', createable: false }, { name: 'Order_Number__c', type: 'string', createable: true }, { name: 'Shipped__c', type: 'boolean', createable: true }], childRelationships: [] });
      const fields = fieldsFor(d[1]).concat(rel.refs.map(([f, t, md]) => ({ name: f, label: f, type: 'reference', referenceTo: [t], relationshipName: f.replace(/Id$|__c$/, ''), cascadeDelete: !!md, relationshipOrder: md ? 0 : null, updateable: true, filterable: true })));
      return json({ name: d[1], label: d[1], fields, childRelationships: rel.children.map(([c, f, r, md]) => ({ childSObject: c, field: f, relationshipName: r, cascadeDelete: !!md })), recordTypeInfos: [], keyPrefix: '001', queryable: true, createable: true, updateable: true });
    }
    if (/\/services\/data\/?$/.test(p)) return json([{ version: '66.0', url: '/services/data/v66.0' }]);
    if (/\/services\/data\/v[\d.]+\/?$/.test(p)) return json({ identity: 'https://login.salesforce.com/id/00D000000000001/005000000000001AAA' });
    if (/\/ApexLog\/[^/]+\/Body/.test(p)) return new Response("62.0 APEX_CODE,FINEST;APEX_PROFILING,INFO;CALLOUT,INFO;DB,INFO\n12:00:00.000 (1000000)|EXECUTION_STARTED\n12:00:00.000 (1100000)|CODE_UNIT_STARTED|[EXTERNAL]|execute_anonymous_apex\n12:00:00.001 (2000000)|METHOD_ENTRY|[3]|01p000000000001|AccountService.loadAll()\n12:00:00.002 (3000000)|SOQL_EXECUTE_BEGIN|[5]|Aggregations:0|SELECT Id FROM Contact WHERE AccountId = '001A'\n12:00:00.004 (5000000)|SOQL_EXECUTE_END|[5]|Rows:3\n12:00:00.005 (6000000)|SOQL_EXECUTE_BEGIN|[5]|Aggregations:0|SELECT Id FROM Contact WHERE AccountId = '001B'\n12:00:00.008 (9000000)|SOQL_EXECUTE_END|[5]|Rows:7\n12:00:00.009 (10000000)|USER_DEBUG|[8]|DEBUG|loaded 10 contacts\nsecond line of the debug message\n12:00:00.010 (11000000)|DML_BEGIN|[9]|Op:Update|Type:Contact|Rows:10\n12:00:00.020 (21000000)|DML_END|[9]\n12:00:00.021 (22000000)|METHOD_EXIT|[3]|01p000000000001|AccountService.loadAll()\n12:00:00.022 (23000000)|EXCEPTION_THROWN|[12]|System.NullPointerException: Attempt to de-reference a null object\n12:00:00.023 (24000000)|FATAL_ERROR|System.NullPointerException: Attempt to de-reference a null object\n12:00:00.024 (25000000)|LIMIT_USAGE_FOR_NS|(default)|\n  Number of SOQL queries: 2 out of 100\n  Number of DML statements: 1 out of 150\n  Maximum CPU time: 18 out of 10000\n12:00:00.030 (31000000)|CODE_UNIT_FINISHED|execute_anonymous_apex\n12:00:00.031 (32000000)|EXECUTION_FINISHED\n", { status: 200 });
    if (/\/tooling\/query/.test(p) && /TraceFlag|DebugLevel/.test(u.searchParams.get('q') || '')) return json({ totalSize: 0, done: true, records: [] });
    if (/\/tooling\/sobjects\/(TraceFlag|DebugLevel)/.test(p)) return json({ id: '7tf000000000001', success: true });
    return json({});
  };
})();
