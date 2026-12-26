import { authenticatedUser, authGeneration, cloudWorkspaceLoaded, firebaseDatabaseApi, libraryStore, workspace } from "../app/session.js";
import { createDocument, mergeDocument, selection, validateDocument } from "./ai-document.js";
import { sections } from "./ai-schema.js";
import { readLocalProjectSection, writeLocalProjectSection } from "./indexed-db.js";
import { LibraryStore } from "./library-store.js";
import { sameWorkspaceValue } from "./merge.js";
import { flushPendingWorkspaceSave } from "./save.js";
import { ACCOUNT_CACHE_PREFIX } from "./schema.js";
import { localDateKey } from "../ui/dom.js";

export { sections };
const stale = "นิยายเปลี่ยนไปแล้ว โปรดเปิดไฟล์เพื่อตรวจสอบใหม่";
const noBackup = "ไม่พบสำเนาล่าสุดของเรื่องนี้ในเบราว์เซอร์นี้";
const maxBytes = 32 * 1024 * 1024;
const plans = new WeakMap();

export function books() {
  return workspace.projects.map(({ id, title }) => ({ id, title }));
}

export function activeBookId() {
  if (workspace.activeProjectId) return workspace.activeProjectId;
  try {
    return localStorage.getItem(ACCOUNT_CACHE_PREFIX + authenticatedUser.uid + ":last-open");
  } catch { return null; }
}

function owner() {
  const store = libraryStore, generation = authGeneration;
  const guard = () => {
    if (!cloudWorkspaceLoaded || generation !== authGeneration || !store?.current())
      throw new Error("บัญชีเปลี่ยนหรือยังโหลดไม่ครบ กรุณาเปิดหน้าต่างใหม่");
  };
  guard();
  return { store, guard };
}

async function snapshot(context, id) {
  const { store, guard } = context;
  guard();
  if (navigator.onLine === false) throw new Error("กรุณาเชื่อมต่ออินเทอร์เน็ตเพื่อซิงก์นิยายก่อน");
  await flushPendingWorkspaceSave();
  guard();
  const matches = store.base.projects.filter(p => p.id === id);
  if (matches.length !== 1) throw new Error("ไม่พบนิยายเรื่องนี้ในคลัง");
  return { ...context, row: matches[0] };
}

// Load only requested records, into an object that no editor can see.
async function detached({ row, store, guard }, selected) {
  const project = store.project(row);
  const storage = [...new Set(selected.map(s => s.storage))];
  await store.hydrate(project, storage);
  guard();
  if (project.cartographer) {
    project.cartographer.worlds = await Promise.all(project.cartographer.worlds.map(w => store.readWorld(w.fableWorldRef)));
    guard();
  }
  return project;
}

function checkSize(file) {
  if (file.size > maxBytes) throw new Error("ไฟล์เกิน 32 MB กรุณาแบ่งส่งออกทีละหมวด");
}

export async function exportFile(id, keys) {
  const selected = selection(keys);
  const context = await snapshot(owner(), id);
  const project = await detached(context, selected);
  const doc = await createDocument(project, selected);
  context.guard();
  const blob = new Blob([JSON.stringify(doc, null, 2)], { type: "application/json" });
  checkSize(blob);
  const name = project.title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").trim().slice(0, 64) || "นิยาย";
  return { blob, filename: name + "-" + localDateKey(new Date(doc.exportedAt)) + ".json" };
}

function partsOf(row, storage) {
  const parts = Object.fromEntries(storage.map(key => [key, row.parts[key]]));
  const subset = { parts };
  if (storage.includes("overview")) Object.assign(subset, { title: row.title, genre: row.genre || "" });
  if (storage.includes("characters")) subset.characterCount = row.characterCount || 0;
  if (storage.includes("maps")) subset.worlds = row.worlds || [];
  return subset;
}

// Reuse the library's native section packing without publishing pending edits,
// releasing the open book, or reserializing its other sections.
function stage({ row, store }, project, storage) {
  const writer = new LibraryStore({ uid: store.uid }, store.view);
  writer.rows.set(project, { ...store.rows.get(project), loaded: new Set(storage), dirty: new Set(storage), forceWorlds: true });
  for (const ref of store.references({ projects: [partsOf(row, storage)] })) {
    if (store.values.has(ref)) writer.values.set(ref, store.values.get(ref));
  }
  const next = writer.packProject(project);
  return { next, uploads: writer.pending };
}

function makePreview(plan, changes) {
  const preview = { changes };
  plans.set(preview, plan);
  return preview;
}

export async function previewFile(id, file) {
  const account = owner();
  checkSize(file);
  let doc;
  try {
    doc = JSON.parse((await file.text()).replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("อ่านไฟล์ไม่ได้ กรุณาเลือกไฟล์ JSON ที่สมบูรณ์");
  }
  const selected = await validateDocument(doc, id);
  const context = await snapshot(account, id);
  const project = await detached(context, selected);
  const changes = await mergeDocument(project, doc, selected);
  context.guard();
  const accepted = changes.filter(c => !c.conflict);
  if (!accepted.length) return { changes };
  const changed = new Set(accepted.map(c => c.section));
  const storage = [...new Set(selected.filter(s => changed.has(s.key)).map(s => s.storage))];
  const { next, uploads } = stage(context, project, storage);
  next.aiUndoId = crypto.randomUUID();
  const backup = {
    before: partsOf(context.row, storage), after: partsOf(next, storage),
    changes: accepted.map(c => ({ ...c, before: c.after, after: c.before, label: c.label.replace(/^เพิ่ม/, "นำออก") })),
  };
  return makePreview({ ...context, next, uploads, backup }, changes);
}

const undoKey = id => "ai-undo-" + id;
export async function previewUndo(id) {
  const context = await snapshot(owner(), id);
  const { store, row, guard } = context;
  if (!row.aiUndoId) throw new Error(noBackup);
  const saved = (await readLocalProjectSection(id, undoKey(row.aiUndoId), store.uid))?.value;
  guard();
  if (!saved) throw new Error(noBackup);
  const storage = Object.keys(saved.after.parts);
  if (!sameWorkspaceValue(saved.after, partsOf(row, storage))) {
    throw new Error("หมวดที่นำเข้ามีการแก้ไขหลังจากนั้น จึงหยุดการย้อนกลับเพื่อรักษางานล่าสุด");
  }
  // The old immutable records can be garbage-collected. Publish fresh copies
  // from the local snapshot and retain all unrelated references from today.
  const uploads = new Map();
  const restore = ref => {
    if (typeof saved.records[ref] !== "string") throw new Error(noBackup);
    const key = crypto.randomUUID();
    uploads.set(key, saved.records[ref]);
    return key;
  };
  const next = { ...row, ...saved.before, parts: { ...row.parts } };
  for (const key of storage) next.parts[key] = restore(saved.before.parts[key]);
  if (saved.before.worlds) next.worlds = saved.before.worlds.map(w => ({ ...w, ref: restore(w.ref) }));
  delete next.aiUndoId;
  return makePreview({ ...context, next, uploads }, saved.changes);
}

async function saveBackup({ store, guard, row, next, backup }) {
  const records = {};
  for (const ref of store.references({ projects: [backup.before] })) {
    records[ref] = store.values.get(ref) ?? JSON.stringify(await store.read(ref));
  }
  guard();
  try {
    await writeLocalProjectSection(row.id, undoKey(next.aiUndoId), { ...backup, records }, store.uid);
  } catch {
    throw new Error("เก็บสำเนาก่อนนำเข้าไม่ได้ กรุณาตรวจพื้นที่จัดเก็บในเบราว์เซอร์");
  }
}

async function discardBackup(store, id, key) {
  if (key) await writeLocalProjectSection(id, undoKey(key), null, store.uid).catch(() => {});
}

// Match the library's normal cleanup policy. Never discard a record after
// an ambiguous transaction result, or while another row still refers to it.
async function releaseRecords(store, refs) {
  if (!store.current()) return;
  const keep = store.references(store.base);
  const remove = {};
  for (const ref of refs) {
    if (keep.has(ref) || store.pending.has(ref)) continue;
    store.values.delete(ref);
    remove["records/" + ref] = null;
  }
  if (Object.keys(remove).length) await firebaseDatabaseApi.update(store.root, remove).catch(() => {});
}

export async function applyPreview(preview) {
  const plan = plans.get(preview);
  if (!plan) throw new Error(stale);
  plans.delete(preview);
  const { guard, store, row, next, uploads, backup } = plan;
  guard();
  if (navigator.onLine === false) throw new Error("กรุณาเชื่อมต่ออินเทอร์เน็ตแล้วตรวจข้อมูลใหม่");
  await flushPendingWorkspaceSave();
  guard();
  await store.enqueue(async () => {
    const base = store.base;
    const index = base.projects.findIndex(p => p.id === row.id);
    const live = workspace.projects.find(p => p.id === row.id);
    const unchanged = () => live && workspace.projects.includes(live) && sameWorkspaceValue(store.packProject(live), row);
    if (!sameWorkspaceValue(base.projects[index], row) || !unchanged()) throw new Error(stale);
    if (backup) await saveBackup(plan);
    guard();
    try {
      await store.uploadAll(uploads);
    } catch (error) {
      if (backup) await discardBackup(store, row.id, next.aiUndoId);
      await releaseRecords(store, uploads.keys());
      throw error;
    }
    guard();
    // Only swap this one catalog row if it is still precisely the reviewed
    // version. Concurrent writes, deletion or reordering abort the import.
    const ref = firebaseDatabaseApi.child(store.index, "projects/" + index);
    const result = await firebaseDatabaseApi.runTransaction(ref, current => {
      if (!store.current() || !unchanged()) return;
      if (current === null) return null;
      if (sameWorkspaceValue(current, row)) return next;
    }, { applyLocally: false });
    guard();
    if (!result.committed || !result.snapshot.exists()) {
      if (backup) await discardBackup(store, row.id, next.aiUndoId);
      await releaseRecords(store, uploads.keys());
      throw new Error(stale);
    }
    const accepted = { ...base, projects: base.projects.slice() };
    accepted.projects[index] = result.snapshot.val();
    const merged = store.merge(base, store.pack(), accepted);
    store.base = accepted;
    store.apply(merged);
    store.view.setStatus("บันทึกบนคลาวด์แล้ว");
    // An earlier restore point is obsolete only after successful publication.
    await discardBackup(store, row.id, row.aiUndoId);
    await releaseRecords(store, store.references({ projects: [row] }));
  });
  guard();
}
