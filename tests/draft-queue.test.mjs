import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeFirebase, fakeIndexedDB, installBrowser } from "./storage-fixtures.cjs";
import * as session from "../scripts/app/session.js";
import { LibraryStore } from "../scripts/data/library-store.js";
import { makeNovel } from "../scripts/data/models.js";
import {
  cancelPendingSaves, detachWorkspaceSaves, flushLocalWorkspaceChanges, flushPendingWorkspaceSave,
  queueCloudWorkspaceSave, save, savePendingDraft
} from "../scripts/data/save.js";

installBrowser();
const disk = new Map();
globalThis.indexedDB = window.indexedDB = fakeIndexedDB(disk);

function fixture(t) {
  const { api, records } = fakeFirebase();
  const user = { uid: crypto.randomUUID() };
  session.setDatabase(api, {});
  session.setAuthenticatedUser(user);
  session.setCloudWorkspaceLoaded(true);
  const statuses = [];
  const store = new LibraryStore(user, { setStatus: status => statuses.push(status), onApply() {} });
  store.tabKey = "test";
  session.setLibraryStore(store);
  const project = makeNovel("Draft", "fiction");
  session.workspace.projects = [project];
  session.workspace.assistantChats = {};
  session.setActiveProject(project);
  records.set(store.index, structuredClone(store.base));
  const journal = () => disk.get(user.uid + ":v3-draft:test");
  const local = () => {
    const { records: entries, next } = journal().value;
    return JSON.parse(entries[next.projects[0].parts.overview]).tagline;
  };
  const cloud = () => {
    const key = records.get(store.index).projects[0].parts.overview;
    return JSON.parse(records.get(store.root + "/records/" + key).join("")).tagline;
  };
  t.after(cancelPendingSaves);
  return { api, project, store, statuses, journal, local, cloud };
}

test("autosave writes B during a stalled upload of A, then rebases B until its own acknowledgement", {
  timeout: 5000
}, async t => {
  const { api, project, store, statuses, journal, local, cloud } = fixture(t);
  const started = Promise.withResolvers();
  const resume = Promise.withResolvers();
  const update = api.update;
  api.update = async (...args) => {
    started.resolve();
    await resume.promise;
    return update(...args);
  };
  project.tagline = "A";
  const upload = queueCloudWorkspaceSave();
  await started.promise;
  try {
    assert.equal(local(), "A");
    const revision = journal().revision;
    project.tagline = "AB";
    save(0);
    await new Promise(resolve => setTimeout(resolve, 5));
    await store.draftQueue;
    assert(journal().revision > revision);
    assert.equal(local(), "AB");
  } finally {
    resume.resolve();
    await upload;
  }
  assert.equal(cloud(), "A");
  assert.equal(local(), "AB");
  assert.deepEqual(journal().value.base, store.base);
  assert.deepEqual(statuses, []);
  await flushPendingWorkspaceSave();
  assert.equal(cloud(), "AB");
  assert.equal(journal().value, null);
  assert.equal(statuses.at(-1), "บันทึกบนคลาวด์แล้ว");
});

test("continuous typing triggers a local checkpoint before the cloud debounce", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  window.setTimeout = globalThis.setTimeout;
  t.after(() => { t.mock.timers.reset(); window.setTimeout = globalThis.setTimeout; });
  const { project, store, journal, local } = fixture(t);
  for (let i = 1; i <= 20; i++) {
    project.tagline = "draft " + i;
    save();
    t.mock.timers.tick(100);
  }
  await store.draftQueue;
  assert.equal(local(), "draft 20");
  assert.equal(store.base.projects.length, 0);
  assert.equal(journal().revision, 1);
});

test("outgoing writes keep their captured owner, content and tab until the slot is released", async t => {
  const { project, store, local } = fixture(t);
  const paused = Promise.withResolvers();
  store.draftQueue = paused.promise;
  let released = false;
  store.releaseSlot = () => { released = true; };
  project.tagline = "owned by A";
  save();
  detachWorkspaceSaves();
  const other = fixture(t);
  other.project.tagline = "owned by B";
  await flushLocalWorkspaceChanges();
  assert.equal(released, false);
  project.tagline = "stale edit";
  paused.resolve();
  await store.draftQueue;
  assert.equal(released, true);
  assert.equal(local(), "owned by A");
  assert.equal(other.local(), "owned by B");
});

test("hiding the page starts one immediate write even before the typing delay", async t => {
  const { project, store, local, journal } = fixture(t);
  project.tagline = "last keystroke";
  save();
  savePendingDraft();
  savePendingDraft();
  await store.draftQueue;
  assert.equal(local(), "last keystroke");
  assert.equal(journal().revision, 1);
});

test("a stale chat cannot create a new draft payload under an account without its novel", async t => {
  const { store } = fixture(t);
  session.workspace.projects = [];
  session.setActiveProject(null);
  session.workspace.assistantChats = { previous: [{ role: "assistant", content: "late answer" }] };
  assert.deepEqual(store.pack().assistantChats, {});
  assert.equal(store.pending.size, 0);
});

test("a failed upload leaves the latest edit recoverable and does not block retry", async t => {
  const { project, store, api, local, cloud, journal } = fixture(t);
  project.tagline = "committed";
  await queueCloudWorkspaceSave();
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  const update = api.update;
  api.update = async () => {
    started.resolve();
    await release.promise;
    throw Error("offline");
  };
  project.tagline = "A";
  const upload = queueCloudWorkspaceSave();
  await started.promise;
  project.tagline = "AB";
  await flushLocalWorkspaceChanges();
  release.resolve();
  await assert.rejects(upload, /offline/);
  assert.equal(cloud(), "committed");
  assert.equal(local(), "AB");
  assert.deepEqual(journal().value.base, store.base);
  api.update = update;
  await queueCloudWorkspaceSave();
  assert.equal(cloud(), "AB");
  assert.equal(journal().value, null);
});
