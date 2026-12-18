const assert = require('node:assert/strict');
const { test } = require('node:test');

const { fakeFirebase, fakeIndexedDB, installBrowser } = require('./storage-fixtures.cjs');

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
