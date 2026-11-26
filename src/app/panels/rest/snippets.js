// Code snippets for the current REST request (pure, unit-tested).

/** "1.5 KB" style size. */
export function formatBytes(bytes) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

const isApexPath = path => (path || '').toLowerCase().includes('/executeanonymous');

/** The path actually requested: anonymous Apex goes in the anonymousBody parameter. */
export function requestPath(path, reqBody) {
  if (isApexPath(path) && reqBody.trim()) {
    try {
      const urlObj = new URL('https://dummy.com' + path);
      urlObj.searchParams.set('anonymousBody', reqBody.trim());
      return urlObj.pathname + urlObj.search;
    } catch {
      /* fall through */
    }
  }
  return path;
}

const sendsBody = (path, method, reqBody) =>
  !isApexPath(path) && method !== 'GET' && method !== 'DELETE' && !!reqBody.trim();

/**
 * @param {'curl'|'fetch'|'apex'} lang
 * @param {{instanceUrl:string}} org
 * @param {{method:string, path:string, reqBody:string, headers:{key:string,value:string}[]}} req
 */
export function buildSnippet(lang, org, { method, path, reqBody, headers }) {
  if (!org) return '';
  const fetchPath = requestPath(path, reqBody);
  const active = headers.filter(h => h.key.trim() !== '');
  const withBody = sendsBody(path, method, reqBody);

  if (lang === 'curl') {
    let snippet = `curl -X ${method} "${org.instanceUrl}${fetchPath}" \\\n`;
    snippet += `  -H "Authorization: Bearer <sessionId>" \\\n`;
    active.forEach(h => {
      snippet += `  -H "${h.key.trim()}: ${h.value}" \\\n`;
    });
    if (withBody) snippet += `  -d '${reqBody.replace(/'/g, "'\\''")}'`;
    else snippet = snippet.slice(0, -3); // trailing " \" and newline
    return snippet;
  }

  if (lang === 'fetch') {
    const fetchHeaders = { Authorization: 'Bearer <sessionId>' };
    active.forEach(h => {
      fetchHeaders[h.key.trim()] = h.value;
    });
    const options = { method, headers: fetchHeaders };
    if (withBody) {
      try {
        options.body = JSON.parse(reqBody);
      } catch {
        options.body = reqBody;
      }
    }
    return `fetch("${org.instanceUrl}${fetchPath}", ${JSON.stringify(options, null, 2)})\n  .then(res => res.json())\n  .then(console.log)\n  .catch(console.error);`;
  }

  let snippet = `HttpRequest req = new HttpRequest();\n`;
  snippet += `req.setEndpoint('${org.instanceUrl}${fetchPath}');\n`;
  snippet += `req.setMethod('${method}');\n`;
  snippet += `req.setHeader('Authorization', 'Bearer ' + UserInfo.getSessionId());\n`;
  active.forEach(h => {
    snippet += `req.setHeader('${h.key.trim()}', '${h.value}');\n`;
  });
  if (withBody) snippet += `req.setBody('${reqBody.replace(/'/g, "\\'")}');\n`;
  snippet += `Http http = new Http();\n`;
  snippet += `HTTPResponse res = http.send(req);\n`;
  snippet += `System.debug(res.getBody());`;
  return snippet;
}

/** Keep only USER_DEBUG entries (including their continuation lines). */
export function userDebugLines(log) {
  const out = [];
  let keep = false;
  for (const line of log.split('\n')) {
    if (/^\d{2}:\d{2}:\d{2}\.\d+ \(\d+\)\|/.test(line)) keep = line.includes('|USER_DEBUG|');
    if (keep) out.push(line);
  }
  return out.join('\n') || '(No System.debug output in this log.)';
}
