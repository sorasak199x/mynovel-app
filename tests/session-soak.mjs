// Accelerated local regression check for retained projects. No external services.
import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { installBrowser, fakeFirebase, fakeIndexedDB } from "./storage-fixtures.cjs";
import * as session from "../scripts/app/session.js";
import { LibraryStore } from "../scripts/data/library-store.js";
import { makeNovel } from "../scripts/data/models.js";
import { sectionSaver, cancelPendingSaves } from "../scripts/data/save.js";

test("four simulated hours of edits, syncs and project changes release closed projects and histories", async t => {
  installBrowser();
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.now() });
  window.setTimeout = globalThis.setTimeout;
  const disk = new Map();
  window.indexedDB = globalThis.indexedDB = fakeIndexedDB(disk);
  const { api, records, reads, uploads } = fakeFirebase();
  const user = { uid: "soak" };
  session.setDatabase(api, {});
  session.setAuthenticatedUser(user);
  session.setCloudWorkspaceLoaded(true);
  const store = new LibraryStore(user, { setStatus() {}, onApply() {} });
  session.setLibraryStore(store);
  store.tabKey = "soak";
  records.set(store.index, structuredClone(store.base));
  t.after(cancelPendingSaves);
  const { workspace } = session;
  workspace.projects = Array.from({ length: 12 }, (_, i) => makeNovel("book " + i));
  for (const p of workspace.projects) {
    const messages = Array.from({ length: 40 }, () => ({ role: "user", content: "ก".repeat(1000) }));
    workspace.assistantChats[p.id] = { activeChatId: "a", chats: [{ id: "a", title: p.id, messages }] };
  }
  await store.commit();
  workspace.assistantChats = {};
  workspace.projects = store.base.projects.map(row => store.project(row));
  store.values.clear();
  const saveOverview = sectionSaver("overview");
  const retired = [];
  const editSession = async step => {
    const p = workspace.projects[step % workspace.projects.length];
    session.setActiveProject(p);
    await store.hydrate(p, ["overview"]);
    await store.loadChat(p.id);
    const history = workspace.assistantChats[p.id];
    assert.equal(history.chats[0].messages.length, 40);
    if (step % 17 === 0) retired.push(new WeakRef(p), new WeakRef(history));
    for (let i = 0; i < 20; i++) {
      p.tagline = step + "-" + i;
      saveOverview();
      t.mock.timers.tick(100);
    }
    await store.draftQueue;
    assert.equal(store.pending.size, 1);
    t.mock.timers.tick(18000);
    await store.queue;
    assert.equal(store.pending.size, 0);
    assert.equal(disk.get("soak:v3-draft:soak").value, null);
    store.release(p);
    session.setActiveProject(null);
    assert.equal(store.values.size, 0);
    assert.equal(store.reading.size, 0);
    assert.equal(Object.keys(workspace.assistantChats).length, 0);
    reads.length = 0;
    uploads.clear();
  };
  for (let i = 0; i < 720; i++) await editSession(i);
  for (let i = 0; i < workspace.projects.length; i++) {
    await store.hydrate(workspace.projects[i], ["overview"]);
    assert.equal(workspace.projects[i].tagline, (708+i) + "-19");
  }
  if (globalThis.gc) {
    await setImmediate();
    globalThis.gc();
    const live = retired.filter(ref => ref.deref()).length;
    t.diagnostic("Retained sampled objects after GC: " + live + "/" + retired.length);
    assert.equal(live, 0);
  }
});
