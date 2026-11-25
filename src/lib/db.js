// src/lib/db.js
// IndexedDB for data that's too big or too frequent for chrome.storage.local (10 MB):
// describe caches, query history and the write audit log. Works in extension pages and
// the service worker. Everything stays on this device.

const DB_NAME = 'sfdt';
const DB_VERSION = 1;
let dbPromise = null;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      if (!db.objectStoreNames.contains('history')) {
        db.createObjectStore('history', { keyPath: 'id' }).createIndex('ranAt', 'ranAt');
      }
      if (!db.objectStoreNames.contains('audit')) {
        db.createObjectStore('audit', { keyPath: 'id' }).createIndex('ts', 'ts');
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}

const done = req =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

async function tx(store, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    let result;
    Promise.resolve(fn(t.objectStore(store)))
      .then(r => (result = r))
      .catch(reject);
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

// ---------- key/value ----------
export const kvGet = key => tx('kv', 'readonly', s => done(s.get(key)));
export const kvSet = (key, value) => tx('kv', 'readwrite', s => done(s.put(value, key)));
export const kvDelete = key => tx('kv', 'readwrite', s => done(s.delete(key)));
/** Delete every key starting with prefix. */
export const kvDeletePrefix = prefix =>
  tx('kv', 'readwrite', s => done(s.delete(IDBKeyRange.bound(prefix, prefix + '￿', false, false))));
export const kvClear = () => tx('kv', 'readwrite', s => done(s.clear()));

// ---------- capped, time-ordered logs (history, audit) ----------
export async function logAdd(store, item, cap, timeKey) {
  await tx(store, 'readwrite', async s => {
    await done(s.put(item));
    const count = await done(s.count());
    if (count > cap) {
      // Drop the oldest entries beyond the cap.
      let toDrop = count - cap;
      const cursorReq = s.index(timeKey).openCursor();
      await new Promise((resolve, reject) => {
        cursorReq.onsuccess = () => {
          const c = cursorReq.result;
          if (!c || toDrop <= 0) return resolve();
          c.delete();
          toDrop--;
          c.continue();
        };
        cursorReq.onerror = () => reject(cursorReq.error);
      });
    }
  });
}

/** Newest first. */
export async function logList(store, timeKey, { limit = 500, filter } = {}) {
  return tx(store, 'readonly', s => {
    const out = [];
    const req = s.index(timeKey).openCursor(null, 'prev');
    return new Promise((resolve, reject) => {
      req.onsuccess = () => {
        const c = req.result;
        if (!c || out.length >= limit) return resolve(out);
        if (!filter || filter(c.value)) out.push(c.value);
        c.continue();
      };
      req.onerror = () => reject(req.error);
    });
  });
}

export const logGet = (store, id) => tx(store, 'readonly', s => done(s.get(id)));
export const logPut = (store, item) => tx(store, 'readwrite', s => done(s.put(item)));
export const logClear = store => tx(store, 'readwrite', s => done(s.clear()));

/** Wipe the whole database (panic button). */
export async function wipeDb() {
  try {
    const db = await open();
    db.close();
  } catch {
    /* ignore */
  }
  dbPromise = null;
  await new Promise(resolve => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
}
