function snapshot(value) {
  return {
    val: () => structuredClone(value ?? null),
    exists: () => value != null,
    child: key => snapshot(value?.[key])
  };
}

// Keep database data separate from the objects edited by the app.
function fakeFirebase() {
  const records = new Map();
  const reads = [];
  const uploads = new Set();
  const api = {
    ref: (_, path) => path,
    child: (parent, path) => parent + '/' + path,
    async get(path) {
      reads.push(path);
      return snapshot(records.get(path));
    },
    async update(root, patch) {
      for (const [key, value] of Object.entries(patch)) {
        const path = root + '/' + key;
        if (value === null) {
          records.delete(path);
          continue;
        }
        const parent = path.slice(0, path.lastIndexOf('/'));
        const index = Number(path.slice(parent.length + 1));
        if (!records.has(parent)) records.set(parent, []);
        records.get(parent)[index] = value;
        uploads.add(parent);
      }
    },
    async runTransaction(path, change) {
      const row = path.match(/^(.*\/catalog)\/projects\/(\d+)$/);
      const projects = row && records.get(row[1]).projects;
      const current = row ? projects[Number(row[2])] : records.get(path);
      const next = change(structuredClone(current ?? null));
      if (next === undefined) return { committed: false, snapshot: snapshot(current) };
      if (row) projects[Number(row[2])] = structuredClone(next);
      else records.set(path, structuredClone(next));
      return { committed: true, snapshot: snapshot(next) };
    },
    onValue: () => () => {}
  };
  return { records, reads, uploads, api };
}

// Implement just the asynchronous requests used by the real IndexedDB adapter.
function fakeIndexedDB(records) {
  function request(result) {
    const req = { result };
    queueMicrotask(() => req.onsuccess());
    return req;
  }
  const db = {
    transaction() {
      const tx = {
        objectStore: () => ({
          get: key => request(structuredClone(records.get(key))),
          put(record) {
            records.set(record.key, structuredClone(record));
            queueMicrotask(() => tx.oncomplete());
          }
        })
      };
      return tx;
    }
  };
  return { open: () => request(db) };
}

function installBrowser() {
  if (!globalThis.crypto) globalThis.crypto = require('node:crypto').webcrypto;
  globalThis.window = { setTimeout };
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} });
  for (const name of ['sessionStorage', 'localStorage']) {
    const values = new Map();
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) }
    });
  }
}

module.exports = { fakeFirebase, fakeIndexedDB, installBrowser };
