// Built-in REST request templates and method colors.

export const getMethodColor = m => {
  switch (m) {
    case 'GET':
      return 'var(--method-get)';
    case 'POST':
      return 'var(--method-post)';
    case 'PUT':
      return 'var(--method-put)';
    case 'PATCH':
      return 'var(--method-patch)';
    case 'DELETE':
      return 'var(--method-delete)';
    default:
      return 'var(--accent)';
  }
};

// Template paths are written against TEMPLATE_API_VERSION and rewritten to the
// configured API version when a template is selected.
export const TEMPLATE_API_VERSION = 'v66.0';

export const STANDARD_TEMPLATES = [
  {
    id: 'limits',
    name: 'Limits Explorer',
    method: 'GET',
    path: '/services/data/v66.0/limits',
    desc: 'Check API limits and usage',
  },
  {
    id: 'resources',
    name: 'REST Resources',
    method: 'GET',
    path: '/services/data/v66.0/',
    desc: 'List available REST resources',
  },
  {
    id: 'query',
    name: 'Query Template',
    method: 'GET',
    path: '/services/data/v66.0/query?q=SELECT+Id,Name,Type+FROM+Account+LIMIT+10',
    desc: 'Execute SOQL via REST',
  },
  {
    id: 'sobjects',
    name: 'SObjects List',
    method: 'GET',
    path: '/services/data/v66.0/sobjects/',
    desc: 'List all objects metadata',
  },
  {
    id: 'describe',
    name: 'Account Describe',
    method: 'GET',
    path: '/services/data/v66.0/sobjects/Account/describe',
    desc: 'View Account fields metadata',
  },
  {
    id: 'create',
    name: 'Create Account',
    method: 'POST',
    path: '/services/data/v66.0/sobjects/Account/',
    body: '{\n  "Name": "New Account",\n  "Phone": "555-555-5555"\n}',
    desc: 'Create Account record',
  },
  {
    id: 'userinfo',
    name: 'User Info',
    method: 'GET',
    path: '/services/oauth2/userinfo',
    desc: 'Get logged in user details',
  },
  {
    id: 'apexExec',
    name: 'Execute Anonymous Apex',
    method: 'GET',
    path: '/services/data/v66.0/tooling/executeAnonymous/',
    body: "System.debug('Hello World');\n",
    desc: 'Run Apex script via Tooling API',
  },
  {
    id: 'composite',
    name: 'Composite Batch Request',
    method: 'POST',
    path: '/services/data/v66.0/composite/batch',
    body: '{\n  "batchRequests": [\n    { "method": "GET", "url": "v66.0/sobjects/Account/limit/5" },\n    { "method": "GET", "url": "v66.0/limits" }\n  ]\n}',
    desc: 'Execute multiple REST requests in one roundtrip',
  },
];
