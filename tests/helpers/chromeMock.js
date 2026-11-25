// Minimal in-memory chrome.* for unit tests.
function area() {
  let data = {};
  const listeners = [];
  return {
    _data: () => data,
    _reset: () => (data = {}),
    get(keys, cb) {
      let out = {};
      if (keys === null || keys === undefined) out = structuredClone(data);
      else for (const k of [].concat(keys)) if (k in data) out[k] = structuredClone(data[k]);
      if (cb) cb(out);
      return Promise.resolve(out);
    },
    set(obj, cb) {
      for (const [k, v] of Object.entries(obj)) data[k] = structuredClone(v ?? null);
      if (cb) cb();
      return Promise.resolve();
    },
    remove(keys, cb) {
      for (const k of [].concat(keys)) delete data[k];
      if (cb) cb();
      return Promise.resolve();
    },
    clear(cb) {
      data = {};
      if (cb) cb();
    },
    setAccessLevel() {},
    _listeners: listeners,
  };
}

export function installChrome() {
  const opened = [];
  const chrome = {
    storage: {
      local: area(),
      session: area(),
      onChanged: { addListener() {}, removeListener() {} },
    },
    runtime: {
      lastError: null,
      id: 'testextid',
      getURL: p => `chrome-extension://testextid/${p}`,
      onMessage: { addListener() {} },
      onInstalled: { addListener() {} },
    },
    tabs: { create: (o, cb) => (opened.push(o.url), cb && cb()), query: async () => [] },
    windows: { create: (o, cb) => (opened.push('incognito:' + o.url), cb && cb()) },
    cookies: { getAll: async () => [], get: async () => null },
    scripting: { executeScript: async () => [] },
  };
  globalThis.chrome = chrome;
  return { chrome, opened, local: chrome.storage.local, session: chrome.storage.session };
}

export const resp = (status, body, headers = {}) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
