import { describe, it, expect } from 'vitest';
import { buildSnippet, requestPath, formatBytes, userDebugLines } from '../src/app/panels/rest/snippets.js';

const org = { instanceUrl: 'https://acme.my.salesforce.com' };
const headers = [{ key: 'Content-Type', value: 'application/json' }, { key: '', value: '' }];

describe('REST snippets', () => {
  it('puts anonymous Apex in anonymousBody', () => {
    expect(requestPath('/services/data/v66.0/tooling/executeAnonymous', "System.debug('x');")).toBe(
      "/services/data/v66.0/tooling/executeAnonymous?anonymousBody=System.debug%28%27x%27%29%3B"
    );
  });
  it('builds curl with a body for POST and without for GET', () => {
    const post = buildSnippet('curl', org, { method: 'POST', path: '/x', reqBody: '{"a":1}', headers });
    expect(post).toContain(`-d '{"a":1}'`);
    const get = buildSnippet('curl', org, { method: 'GET', path: '/x', reqBody: '{"a":1}', headers });
    expect(get).not.toContain('-d');
    expect(get.endsWith('"Content-Type: application/json"')).toBe(true);
  });
  it('builds fetch and Apex callouts', () => {
    const f = buildSnippet('fetch', org, { method: 'PATCH', path: '/x', reqBody: '{"a":1}', headers });
    expect(f).toContain('"body": {');
    const a = buildSnippet('apex', org, { method: 'GET', path: '/x', reqBody: '', headers });
    expect(a).toContain("req.setMethod('GET');");
  });
  it('formats sizes and filters USER_DEBUG lines', () => {
    expect(formatBytes(1536)).toBe('1.5 KB');
    const log = '12:00:00.000 (1)|USER_DEBUG|[1]|DEBUG|hi\nmore\n12:00:00.001 (2)|SOQL_EXECUTE_BEGIN|x';
    expect(userDebugLines(log)).toBe('12:00:00.000 (1)|USER_DEBUG|[1]|DEBUG|hi\nmore');
  });
});
