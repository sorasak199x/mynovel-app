import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { fakeFirebase, fakeIndexedDB, installBrowser } from "./storage-fixtures.cjs";
import * as session from "../scripts/app/session.js";
import { LibraryStore } from "../scripts/data/library-store.js";
import { makeNovel } from "../scripts/data/models.js";
import {
  cancelPendingSaves, flushLocalWorkspaceChanges, flushPendingWorkspaceSave,
} from "../scripts/data/save.js";

installBrowser();
const local = new Map();
window.indexedDB = globalThis.indexedDB = fakeIndexedDB(local);
const controls = new Map();
function control(id) {
  if (!controls.has(id)) {
    const handlers = {};
    controls.set(id, {
      addEventListener(name, handler) { handlers[name] = handler; },
      emit(name, target = this) { handlers[name]({ target }); },
      querySelector() { return null; },
      showModal() {},
      close() {},
    });
  }
  return controls.get(id);
}
globalThis.document = { querySelector: selector => control(selector.slice(1)) };
const { renderCheckins } = await import("../scripts/features/checkins.js");
const { workspace } = session;
const notes = control("checkin-notes");
const status = control("checkin-save-status");
const date = "2026-12-18";
const other = "2026-12-19";

function selectDate(calendarDate) {
  control("calendar-grid").emit("click", { closest: () => ({ dataset: { calendarDate } }) });
}

async function fixture(t) {
  t.after(cancelPendingSaves);
  local.clear();
  const { api, records } = fakeFirebase();
  const user = { uid: "writer" };
  session.setDatabase(api, {});
  session.setAuthenticatedUser(user);
  session.setCloudWorkspaceLoaded(true);
  const store = new LibraryStore(user, { setStatus() {}, onApply: renderCheckins });
  store.tabKey = "tab";
  session.setLibraryStore(store);
  workspace.projects = [{
    ...makeNovel("เรื่องแรก"),
    id: "a",
    checkins: { [date]: { notes: "ก่อนแก้" }, [other]: { notes: "วันอื่น" } },
  }];
  store.base = structuredClone(store.pack());
  await store.uploadAll(store.pending);
  records.set(store.index, structuredClone(store.base));
  store.values.clear();
  store.pending.clear();
  workspace.projects = [];
  store.apply(store.base);
  selectDate(date);
  await setImmediate();
  assert.equal(notes.value, "ก่อนแก้");
  return { store, records };
}

test("editing and clearing a check-in after returning to the library survives draft and cloud reload", async t => {
  const { store, records } = await fixture(t);

  async function returnToLibrary() {
    const project = workspace.projects[0];
    await store.hydrate(project, ["overview"]);
    session.setActiveProject(project);
    store.release(project);
    session.setActiveProject(null);
    renderCheckins();
    assert.equal(notes.disabled, true);
    assert.equal(notes.value, "");
    notes.emit("input", { value: "ignored during hydration" });
    assert.equal(workspace.projects[0].checkins, undefined);
    await setImmediate();
    assert.equal(notes.disabled, false);
    assert.ok(store.rows.get(workspace.projects[0]).loaded.has("checkins"));
  }

  async function verifySave(expected) {
    assert.match(status.textContent, /กำลังบันทึก/);
    await flushLocalWorkspaceChanges();
    assert.equal(status.textContent, "บันทึกในเครื่องแล้ว");
    const draft = local.get("writer:v3-draft:tab").value;
    const key = draft.next.projects[0].parts.checkins;
    const { checkins } = JSON.parse(draft.records[key]);
    assert.equal(checkins[date]?.notes, expected);
    assert.equal(checkins[other].notes, "วันอื่น");
    await flushPendingWorkspaceSave();
    const cloud = records.get(store.index);
    assert.equal(cloud.projects[0].parts.checkins, key);
    local.clear();
    store.values.clear();
    workspace.projects = [];
    store.apply(structuredClone(cloud));
    await setImmediate();
    assert.equal(notes.value, expected ?? "");
    assert.deepEqual(workspace.projects[0].checkins, checkins);
  }

  await returnToLibrary();
  notes.emit("input", { value: "แก้แล้ว" });
  await returnToLibrary();
  await verifySave("แก้แล้ว");
  await returnToLibrary();
  control("clear-checkin").emit("click");
  control("accept-delete-confirm").emit("click");
  await verifySave(undefined);
});

test("an earlier read cannot enable or overwrite the new project with the same ID", async t => {
  const { store } = await fixture(t);
  const reads = [];
  const hydrate = store.hydrate.bind(store);
  store.hydrate = async (project, sections) => {
    const gate = Promise.withResolvers();
    reads.push(gate);
    await gate.promise;
    await hydrate(project, sections);
  };
  store.release(workspace.projects[0]);
  renderCheckins();
  renderCheckins();
  assert.equal(reads.length, 1);
  store.release(workspace.projects[0]);
  renderCheckins();
  assert.equal(reads.length, 2);
  reads[0].resolve();
  await setImmediate();
  assert.equal(notes.disabled, true);
  renderCheckins();
  assert.equal(reads.length, 2);
  reads[1].resolve();
  await setImmediate();
  assert.equal(notes.disabled, false);
  assert.equal(notes.value, "ก่อนแก้");
});

test("an older save or delete confirmation cannot affect a newer edit or another date", async t => {
  const { store } = await fixture(t);
  const gate = Promise.withResolvers();
  store.draft = () => gate.promise;
  notes.emit("input", { value: "แก้ครั้งแรก" });
  const first = flushLocalWorkspaceChanges();
  notes.emit("input", { value: "แก้ครั้งที่สอง" });
  gate.resolve(true);
  await first;
  assert.match(status.textContent, /กำลังบันทึก/);
  store.draft = async () => false;
  await flushLocalWorkspaceChanges();
  assert.match(status.textContent, /ไม่สำเร็จ/);
  control("clear-checkin").emit("click");
  selectDate(other);
  control("accept-delete-confirm").emit("click");
  assert.equal(notes.value, "วันอื่น");
  selectDate(date);
  assert.equal(notes.value, "แก้ครั้งที่สอง");
  assert.match(status.textContent, /ไม่สำเร็จ/);
});
