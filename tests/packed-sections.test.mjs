import assert from "node:assert/strict";
import test from "node:test";
import { fakeFirebase, installBrowser } from "./storage-fixtures.cjs";
import * as session from "../scripts/app/session.js";
import { firebaseSafeKey } from "../scripts/data/keys.js";
import { repairSavedPhraseTags } from "../scripts/data/cloud-sync.js";
import { LibraryStore } from "../scripts/data/library-store.js";
import { makeNovel } from "../scripts/data/models.js";
import { cancelPendingSaves, sectionSaver, save } from "../scripts/data/save.js";
import { PROJECT_SECTIONS } from "../scripts/data/schema.js";

const { workspace, setActiveProject } = session;
installBrowser();

function fixture(t, size = 1) {
  const { api, records, uploads, reads } = fakeFirebase();
  const user = { uid: crypto.randomUUID() };
  session.setDatabase(api, {});
  session.setAuthenticatedUser(user);
  session.setCloudWorkspaceLoaded(true);
  const store = new LibraryStore(user, { setStatus() {}, onApply() {} });
  session.setLibraryStore(store);
  workspace.projects = Array.from({ length: size }, (_, i) => makeNovel("book " + i));
  workspace.assistantChats = {};
  workspace.activeProjectId = null;
  const project = workspace.projects[0];
  setActiveProject(project);
  records.set(store.index, structuredClone(store.base));
  t.after(cancelPendingSaves);
  return { store, project, api, records, reads, uploads };
}

test("vocabulary edits serialize zero worlds among 400,000 route points, and a world edit serializes one", async t => {
  const { store, project } = fixture(t);
  const worlds = Array.from({ length: 4 }, (_, i) => ({
    id: "world-" + i, title: "A" + i, pins: [],
    lines: Array.from({ length: 100 }, (_, j) => ({
      kind: "road", ribbon: "road", width: 100, strokeIndex: 0,
      points: Array.from({ length: 1000 }, (_, k) => [k * 11.125 + 110 / 3, j * 50 + Math.sin(k/13) * 120 + 200])
    }))
  }));
  project.cartographer = { version: 1, worlds, active: worlds[0].id };
  const initial = store.pack().projects[0];
  const token = t.mock.method(store, "token");
  const timings = [];
  for (let i = 0; i < 13; i++) {
    project.spellingDictionary.entries[0] = { correct: "คำ" + i };
    sectionSaver("vocabulary")();
    const start = performance.now();
    const { projects: [edited] } = store.pack();
    timings.push(performance.now() - start);
    assert.deepEqual(edited.worlds, initial.worlds);
    assert.equal(token.mock.callCount(), 1);
    const saved = JSON.parse(store.pending.get(edited.parts.vocabulary));
    assert.equal(saved.spellingDictionary.entries[0].correct, "คำ" + i);
    token.mock.resetCalls();
  }
  const times = timings.slice(3).sort((a,b) => a-b);
  t.diagnostic("400k points, median pack (10 samples): " + ((times[4]+times[5])/2).toFixed(3) + " ms");
  project.cartographer = { ...project.cartographer, active: worlds[1].id };
  sectionSaver("maps")();
  const switched = store.pack().projects[0];
  assert.equal(switched.activeWorld, worlds[1].id);
  assert.deepEqual(switched.worlds, initial.worlds);
  assert.equal(token.mock.callCount(), 1); // Only map metadata, no geometry.
  token.mock.resetCalls();
  const edited = { ...worlds[1], title: "บันทึกโลกใหม่" };
  project.cartographer.worlds = [worlds[0], edited, ...worlds.slice(2)];
  sectionSaver("maps")();
  const row = store.pack().projects[0];
  assert.equal(token.mock.calls.filter(call => call.arguments[0].lines).length, 1);
  for (const [i, world] of row.worlds.entries()) {
    assert.equal(world.ref === initial.worlds[i].ref, i !== 1);
  }
  assert.equal((await store.read(row.worlds[1].ref)).title, edited.title);
  token.mock.resetCalls();
  assert.equal(store.pack().projects[0], row);
  assert.equal(token.mock.callCount(), 0);
});

test("each nested mutation is persisted independently and unknown callers retain the full-save fallback", async t => {
  const { store, project, uploads } = fixture(t);
  project.chapters.push({ id: "c", title: "first", content: "initial" });
  await store.commit();
  const changes = {
    overview: () => project.checklist.items.push({ id: "new", title: "title" }),
    characters: () => project.characters.push({ id: "change" }),
    worldbuilding: () => { project.worldbuilding.extra = "article"; },
    treatment: () => { project.treatment.timelines[0].name = "changed"; },
    chapters: () => { project.chapters[0].content = "edit"; },
    vocabulary: () => { project.spellingDictionary.entries.push({ correct: "word" }); },
    phrases: () => { project.phraseLibrary.extra = "phrase"; },
    checkins: () => { project.checkins.today = { notes: "done" }; },
    maps: () => { project.maps.extra = "new map"; }
  };
  assert.deepEqual(Object.keys(changes).sort(), Object.keys(PROJECT_SECTIONS).sort());
  for (const [section, mutate] of Object.entries(changes)) {
    uploads.clear();
    mutate();
    sectionSaver(section)();
    await store.commit();
    assert.equal(uploads.size, 1, section);
    const restored = await store.full(project);
    for (const prop of PROJECT_SECTIONS[section]) assert.deepEqual(restored[prop], project[prop], prop);
  }
  project.characters[0].name = "anonymous";
  save();
  await store.commit();
  assert.equal((await store.full(project)).characters[0].name, "anonymous");
});

test("repeatedly opening 100 novels releases 4,000 messages and does not repack history on overview edits", async t => {
  const { store, reads } = fixture(t, 100);
  for (const { id } of workspace.projects) {
    const messages = Array.from({ length: 40 }, (_, i) => ({ role: "user", content: String(i) + "x".repeat(1000) }));
    workspace.assistantChats[id] = { activeChatId: "chat", chats: [{ id: "chat", title: id, messages }] };
  }
  await store.commit();
  workspace.assistantChats = {};
  store.values.clear();
  const token = t.mock.method(store, "token");
  for (let i = 0; i < 100; i++) {
    const p = workspace.projects[i];
    setActiveProject(p);
    await store.loadChat(p.id);
    assert.equal(workspace.assistantChats[p.id].chats[0].messages.length, 40);
    store.release(p);
    assert.equal(Object.keys(workspace.assistantChats).length, 0);
    assert.equal(store.values.has(store.chatRefs[firebaseSafeKey(p.id)]), false);
  }
  assert.equal(reads.length, 100);
  const p = workspace.projects[0];
  setActiveProject(p);
  await store.hydrate(p, ["overview"]);
  p.tagline = "edited";
  sectionSaver("overview")();
  const packed = store.pack();
  assert.equal(token.mock.callCount(), 1);
  assert.deepEqual(packed.assistantChats, store.base.assistantChats);
  assert.equal(store.pending.size, 1);
});

test("leaving a chat before sync retains its latest payload locally and deletes only explicitly removed chats", async t => {
  const { store, project, reads } = fixture(t);
  const id = project.id;
  const key = firebaseSafeKey(id);
  workspace.assistantChats[id] = { activeChatId: null, chats: [] };
  assert.equal(store.pack().assistantChats[key], undefined);
  workspace.assistantChats[id] = { activeChatId: "a", chats: [{ id: "a", messages: [] }] };
  save(0, "chat");
  await store.commit();
  workspace.assistantChats[id].chats[0].messages.push({ role: "assistant", content: "progress" });
  store.markChatChanged(id);
  store.release(project);
  setActiveProject(workspace.projects[0]);
  await store.loadChat(id);
  assert.equal(reads.length, 0);
  assert.equal(workspace.assistantChats[id].chats[0].messages[0].content, "progress");
  store.release(session.data);
  setActiveProject(null);
  await store.commit();
  assert(!store.values.has(store.chatRefs[key]));
  store.dropChat(id);
  await store.commit();
  assert.equal(store.base.assistantChats[key], undefined);
});

test("scan unopened V3 phrase sections, save only changed records and reopen from the catalog", async t => {
  const { store, records, reads, uploads } = fixture(t, 3);
  const entry = (id, tags) => ({ id, text: "ข้อความ ต้นฉบับ", custom: 42, tags });
  const library = (...entries) => ({ categories: entries.map(e => ({ id: e.id, entries: [e] })) });
  workspace.projects[0].phraseLibrary = library(
    entry("a", ["เสียใจ เศร้าใจ ไม่มีความสุข", "เสียใจ"]), entry("b", "หมอก ฝน")
  );
  workspace.projects[1].phraseLibrary = library(entry("c", ["แสง", "เงา"]));
  workspace.projects[2].phraseLibrary = library(entry("d", ["ยามเช้า\u00a0ยามเย็น"]));
  await store.commit();
  const before = structuredClone(store.base);
  const path = ref => store.root + "/records/" + ref;
  workspace.projects = [];
  setActiveProject(null);
  store.values.clear();
  store.apply(store.base);
  reads.length = 0;
  uploads.clear();
  await repairSavedPhraseTags(store);
  assert.deepEqual(reads, before.projects.map(row => path(row.parts.phrases)));
  assert.ok(workspace.projects.every(p => !p.phraseLibrary));
  await store.commit();
  const after = records.get(store.index);
  assert.deepEqual([...uploads], [0,2].map(i => path(after.projects[i].parts.phrases)));
  assert.deepEqual(after.projects[1], before.projects[1]);
  for (const i of [0, 2]) {
    const old = before.projects[i], next = after.projects[i];
    assert.deepEqual(next, { ...old, parts: { ...old.parts, phrases: next.parts.phrases } });
  }
  reads.length = 0;
  await repairSavedPhraseTags(store);
  assert.equal(reads.length, 0);
  store.values.clear();
  workspace.projects = [];
  store.apply(after);
  const restored = workspace.projects[0];
  await store.hydrate(restored, ["phrases"]);
  assert.deepEqual(restored.phraseLibrary, library(
    entry("a", ["เสียใจ", "เศร้าใจ", "ไม่มีความสุข"]), entry("b", ["หมอก", "ฝน"])
  ));
  assert.equal(store.pending.size, 0);
});

test("a delayed phrase scan coalesces with an open and preserves newer edits", async t => {
  const { store, project, api, records } = fixture(t);
  project.phraseLibrary = { categories: [{ entries: [{ tags: ["เก่า เดิม"] }] }] };
  await store.commit();
  workspace.projects = [];
  setActiveProject(null);
  store.apply(store.base);
  const p = workspace.projects[0];
  store.values.clear();
  const get = api.get;
  let resume;
  api.get = async path => {
    await new Promise(resolve => { resume = resolve; });
    return get(path);
  };
  const scan = store.readPhraseSection(p);
  const open = store.hydrate(p, ["phrases"]);
  resume();
  await Promise.all([open, scan]);
  assert.equal(store.pending.size, 1);
  const item = p.phraseLibrary.categories[0].entries[0];
  assert.deepEqual(item.tags, ["เก่า", "เดิม"]);
  item.tags = ["ใหม่"];
  store.markSectionChanged(p, "phrases");
  await repairSavedPhraseTags(store);
  assert.deepEqual(item.tags, ["ใหม่"]);
  await store.commit();
  const saved = records.get(store.root + "/records/" + store.base.projects[0].parts.phrases);
  assert.deepEqual(JSON.parse(saved.join("")).phraseLibrary.categories[0].entries[0].tags, ["ใหม่"]);
});

test("switching accounts during a saved tag read cannot publish any repairs", async t => {
  const { store, project, api } = fixture(t);
  project.phraseLibrary = { categories: [{ entries: [{ tags: ["เก่า เดิม"] }] }] };
  await store.commit();
  workspace.projects = [];
  setActiveProject(null);
  store.apply(store.base);
  store.values.clear();
  const get = api.get;
  let resume;
  api.get = async path => {
    await new Promise(resolve => { resume = resolve; });
    return get(path);
  };
  const check = store.readPhraseSection(workspace.projects[0]);
  session.setLibraryStore(null);
  resume();
  await check;
  assert.equal(store.pending.size, 0);
  assert.deepEqual(store.pack(), store.base);
});
