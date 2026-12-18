const assert = require('node:assert/strict');
const { test } = require('node:test');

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

test('catalog reads, scoped writes, migration and offline recovery', async t => {
  installBrowser();
  const session = await import('../scripts/app/session.js');
  const { LibraryStore } = await import('../scripts/data/library-store.js');
  const { loadSignedInWorkspace, stopWorkspaceSync } = await import('../scripts/data/cloud-sync.js');
  const { flushPendingWorkspaceSave, cancelPendingSaves } = await import('../scripts/data/save.js');
  const { makeNovel } = await import('../scripts/data/models.js');
  t.after(cancelPendingSaves);
  t.after(stopWorkspaceSync);

  const { workspace } = session;
  const { records, reads, uploads, api } = fakeFirebase();
  const user = { uid: 'test' };
  const view = { setStatus() {}, onApply() {}, setLoading() {}, onReady() {} };
  session.setDatabase(api, {});
  session.setAuthenticatedUser(user);
  const generation = session.nextAuthGeneration();
  const store = new LibraryStore(user, view);
  session.setLibraryStore(store);

  const novels = Array.from({ length: 100 }, (_, i) => ({
    ...makeNovel('novel ' + i, 'fantasy'),
    id: 'n' + i,
    cartographer: {
      version: 1, active: 'w1',
      worlds: [
        { id: 'w1', title: 'first', strokes: ['world A'.repeat(800)] },
        { id: 'w2', title: 'second', strokes: ['world B'.repeat(800)] }
      ]
    },
    chapters: [{ id: 'c1', title: 'chapter', content: 'abc'.repeat(10000) }],
    custom: 'extra'
  }));
  workspace.projects = novels;
  const initial = structuredClone(store.pack());
  // Match enough text to avoid a chance match inside a random record UUID.
  assert.doesNotMatch(JSON.stringify(initial), /world A|abcabcabcabcabcabc/);
  await store.uploadAll(store.pending);
  records.set(store.index, structuredClone(initial));
  store.base = initial;
  store.values.clear();
  store.pending.clear();
  workspace.projects = [];
  store.apply(initial);
  assert.equal(reads.length, 0);
  assert.equal(workspace.projects.length, 100);

  const [a, b] = workspace.projects;
  await store.hydrate(a, ['overview']);
  assert.equal(reads.length, 1);
  assert.equal(a.custom, 'extra');
  assert.equal(b.custom, undefined);
  await store.hydrate(a, ['maps']);
  assert.equal(reads.length, 2);
  const ref = a.cartographer.worlds[0].fableWorldRef;
  const world = await store.read(ref);
  const recordPath = key => store.root + '/records/' + key;
  const first = initial.projects[0];
  assert.deepEqual(reads, [first.parts.overview, first.parts.maps, ref].map(recordPath));
  assert(!reads.includes(recordPath(first.worlds[1].ref)));

  world.strokes.push('change');
  a.cartographer.worlds[0] = world;
  uploads.clear();
  await store.commit();
  const [edited, unchanged] = records.get(store.index).projects;
  assert.equal(edited.worlds[1].ref, first.worlds[1].ref);
  assert.deepEqual(unchanged, initial.projects[1]);
  assert.notEqual(edited.worlds[0].ref, ref);
  assert.deepEqual([...uploads], [recordPath(edited.worlds[0].ref)]);
  const full = await store.full(a);
  assert.deepEqual(full.chapters, novels[0].chapters);
  assert.equal(full.cartographer.worlds[0].strokes.at(-1), 'change');
  assert.equal(full.custom, 'extra');
  assert.deepEqual(await store.full(b), novels[1]);

  const base = structuredClone(store.base);
  const local = structuredClone(base);
  const remote = structuredClone(base);
  local.projects[0].title = 'edit1';
  remote.projects[1].title = 'edit2';
  const merged = store.merge(base, local, remote);
  assert.equal(merged.projects[0].title, 'edit1');
  assert.equal(merged.projects[1].title, 'edit2');
  remote.projects[0].title = 'conflict';
  assert.throws(() => store.merge(base, local, remote));

  // A dropped payload upload must never publish a pointer to missing content.
  const held = structuredClone(records.get(store.index));
  const update = api.update;
  a.custom = 'next draft';
  api.update = async () => { throw Error('offline'); };
  await assert.rejects(store.commit(), /offline/);
  assert.deepEqual(records.get(store.index), held);
  api.update = update;
  await store.commit();
  assert.equal((await store.full(a)).custom, 'next draft');

  // Migrate once and check that the next login reads only the catalog.
  const sourceRoot = 'users/test/workspace';
  const source = { projects: [novels[0]], activeProjectId: novels[0].id, assistantChats: {} };
  records.set(sourceRoot, structuredClone(source));
  records.delete(store.index);
  const signIn = () => loadSignedInWorkspace(user, generation, view);
  await signIn();
  assert.deepEqual(records.get(sourceRoot), source);
  assert.equal(records.get(store.index).version, 3);
  reads.length = 0;
  await signIn();
  assert.deepEqual(reads, [store.index]);

  // Save an offline edit through IndexedDB and reopen it in a fresh store.
  const disk = new Map();
  globalThis.indexedDB = window.indexedDB = fakeIndexedDB(disk);
  const current = session.libraryStore;
  const edit = workspace.projects[0];
  await current.hydrate(edit, ['overview']);
  edit.custom = 'offline draft';
  await current.draft();
  const draftKey = 'test:v3-draft:' + sessionStorage.getItem('fable-library-tab');
  assert(Object.keys(disk.get(draftKey).value.records).length > 0);

  await signIn();
  const recovered = session.libraryStore;
  assert.notEqual(recovered, current);
  const restored = workspace.projects[0];
  await recovered.hydrate(restored, ['overview']);
  assert.equal(restored.custom, 'offline draft');
  await flushPendingWorkspaceSave();
  assert.equal(disk.get(draftKey).value, null);
  const saved = records.get(store.index).projects[0].parts.overview;
  assert.equal(JSON.parse(records.get(recordPath(saved)).join('')).custom, 'offline draft');
});
