import assert from "node:assert/strict";
import test from "node:test";
import { fakeFirebase, fakeIndexedDB, installBrowser } from "./storage-fixtures.cjs";
import * as session from "../scripts/app/session.js";
import { LibraryStore } from "../scripts/data/library-store.js";
import { makeNovel } from "../scripts/data/models.js";
import { sections, exportFile, previewFile, previewUndo, applyPreview } from "../scripts/data/ai-exchange.js";

installBrowser();
const local = new Map();
window.indexedDB = globalThis.indexedDB = fakeIndexedDB(local);
const file = doc => new Blob([JSON.stringify(doc)]);
const { workspace } = session;

async function fixture() {
  const { api, records, uploads } = fakeFirebase();
  const user = { uid: crypto.randomUUID() };
  session.setDatabase(api, {});
  session.setAuthenticatedUser(user);
  session.setCloudWorkspaceLoaded(true);
  session.setActiveProject(null);
  const store = new LibraryStore(user, { setStatus() {}, onApply() {} });
  session.setLibraryStore(store);
  const book = makeNovel("ฝน");
  const { id } = book;
  book.treatment.episodes.push({ id: "e1", title: "เช้า", details: "ฝนตก", notes: "ก่อน" });
  book.treatment.timelines[0].events.push({ id: "v1", title: "ลม", treatmentEpisodeIds: ["e1"] });
  book.chapters.push({ id: "1", title: "chapter-private", content: "private" });
  book.characters.push({ id: "1", name: "ตูน", portrait: "private" });
  book.cartographer = { version: 1, active: "world", worlds: [
    { id: "world", title: "เมือง", pins: [{ id: "pin", x: 1, y: 2, name: "ประตู", image: "private" }] },
  ] };
  workspace.projects = [book, makeNovel("private-sibling")];
  workspace.activeProjectId = null;
  workspace.assistantChats = {};
  records.set(store.index, structuredClone(store.base));
  await store.commit();
  store.release(book);
  uploads.clear();
  const catalog = () => records.get(store.index);
  const read = () => store.full(workspace.projects[0]);
  const download = async keys => JSON.parse(await (await exportFile(id, keys)).blob.text());
  const preview = doc => previewFile(id, file(doc));
  return { store, api, id, uploads, read, download, preview, catalog, user };
}

test("downloads use the novel title and date, with no special tool name", async () => {
  const { id } = await fixture();
  const { filename, blob } = await exportFile(id, ["overview"]);
  assert.match(filename, /^ฝน-\d{4}-\d\d-\d\d\.json$/);
  assert.equal(JSON.parse(await blob.text()).format, "fable-novel-exchange");
});

test("one-book AI exchange does not export other sections or assets and accepts partial updates", async () => {
  const { store, download, preview, read, catalog, uploads } = await fixture();
  const doc = await download(["treatment"]);
  assert.deepEqual(Object.keys(doc.data), ["plot", "episode"]);
  assert(!JSON.stringify(doc).includes("private"));
  assert.match(doc.guide.types.episode.fields.details, /รายละเอียด/);
  const before = structuredClone(catalog());
  doc.data = { episode: [{ id: "e1", fields: { notes: "แก้ไข 🪷" } }] };
  const plan = await preview(doc);
  assert.equal(plan.changes.length, 1);
  assert.equal(plan.changes[0].before, "ก่อน");
  assert.deepEqual(catalog(), before);
  assert.equal(uploads.size, 0);
  await applyPreview(plan);
  await assert.rejects(applyPreview(plan), /เปลี่ยนไปแล้ว/);
  assert.equal(uploads.size, 1);
  assert.equal((await read()).treatment.episodes[0].notes, "แก้ไข 🪷");
  assert.deepEqual(catalog().projects[1], before.projects[1]);
  assert.equal(store.pending.size, 0);
});

test("three-way merge skips only conflicting text and does not revive deleted entries", async () => {
  const { store, download, preview, read } = await fixture();
  const doc = await download(["treatment", "timeline"]);
  const current = workspace.projects[0];
  await store.hydrate(current, ["treatment"]);
  Object.assign(current.treatment.episodes[0], { title: "ค่ำ", details: "แก้เอง" });
  current.treatment.timelines[0].events.splice(0);
  store.markSectionChanged(current, "treatment");
  Object.assign(doc.data.episode[0].fields, { details: "จาก AI", notes: "ใหม่" });
  doc.data.event[0].fields.title = "ลมหนาว";
  const plan = await preview(doc);
  assert.equal(plan.changes.filter(c => c.conflict).length, 2);
  assert.equal(plan.changes.length, 3);
  await applyPreview(plan);
  const result = await read();
  assert.deepEqual(result.treatment.episodes[0], { id: "e1", title: "ค่ำ", details: "แก้เอง", notes: "ใหม่" });
  assert.deepEqual(result.treatment.timelines[0].events, []);
});

test("the AI guide can add parent/child items, canonicalize tags and replay without duplicates", async () => {
  const { download, preview, read } = await fixture();
  const doc = await download(["phrases", "worldbuilding", "characters"]);
  doc.data.category.push({ id: "new-1", fields: { title: "เมือง" } });
  doc.data.article.push({ id: "new-2", parentId: "new-1", fields: { title: "นคร", content: "ข้อความ" } });
  doc.data.phraseCategory.push({ id: "new-1", fields: { name: "อารมณ์" } });
  doc.data.phrase.push({ id: "new-2", parentId: "new-1", fields: { text: "หนาว", tags: "ฝน, ลม ฝน" } });
  doc.data.character.push({ id: "new-1", fields: { name: "ข้าว" } });
  const plan = await preview(doc);
  assert(plan.changes.some(c => c.after === "ฝน ลม"));
  await applyPreview(plan);
  const result = await read();
  assert.equal(result.worldbuilding.customSections[0].details[0].content, "ข้อความ");
  assert.equal(result.characters[0].portrait, "private");
  assert.equal(result.characters.length, 2);
  assert.deepEqual(result.phraseLibrary.categories[0].entries[0].tags, ["ฝน", "ลม"]);
  assert.deepEqual((await preview(doc)).changes, []);
});

test("all sections round-trip with map graphics intact, unrelated edits survive rollback", async () => {
  const { store, id, download, preview, read, catalog } = await fixture();
  const doc = await download(sections.map(s => s.key));
  assert(!JSON.stringify(doc).includes("private"));
  assert.deepEqual((await preview(doc)).changes, []);
  const first = await read();
  doc.data.novel[0].fields.title = "แดด";
  doc.data.pin[0].fields.notes = "ประตูใหม่";
  await applyPreview(await preview(doc));
  assert.equal((await read()).cartographer.worlds[0].pins[0].image, "private");
  const changedMap = catalog().projects[0].worlds[0].ref;
  const book = workspace.projects[0];
  await store.hydrate(book, ["treatment"]);
  book.treatment.episodes[0].notes = "เปลี่ยนแยก";
  store.markSectionChanged(book, "treatment");
  store.values.clear();
  const undo = await previewUndo(id);
  assert.equal(undo.changes.length, 2);
  await applyPreview(undo);
  assert.notEqual(catalog().projects[0].worlds[0].ref, changedMap);
  first.treatment.episodes[0].notes = "เปลี่ยนแยก";
  assert.deepEqual(await read(), first);
  await assert.rejects(previewUndo(id), /ไม่พบสำเนา/);
});

test("unknown fields, tampered baseline, wrong book, huge files, invalid parent and duplicate IDs are rejected", async () => {
  const { preview, download, catalog, id } = await fixture();
  const doc = await download(["treatment", "timeline"]);
  const before = structuredClone(catalog());
  for (const change of [
    d => d.projectId = "wrong",
    d => d.data.episode.push(d.data.episode[0]),
    d => d.data.episode[0].fields.driveFileId = "x",
    d => d.data.episode[0].fields.title = "<img src=test>",
    d => d.data.episode[0].id = "e2",
    d => d.baseline.episode.pop(),
    d => d.data.event.push({ id: "new-v", parentId: "x", fields: { title: "bad" } }),
    d => d.data.character = [],
    d => d.data.episode[0].fields = JSON.parse('{"__proto__":"x"}')
  ]) {
    const modified = structuredClone(doc);
    change(modified);
    await assert.rejects(preview(modified));
  }
  await assert.rejects(previewFile(id, { size: 33 * 1024 ** 2 }), /32 MB/);
  await assert.rejects(previewFile(id, new Blob(["{"])), /JSON/);
  await assert.rejects(preview({ format: "fable-workspace-backup", version: 1 }), /คืนข้อมูลสำรอง/);
  assert.deepEqual(catalog(), before);
});

test("account switch, intervening local and remote changes and a failed upload cannot replace the live novel", async () => {
  const { store, download, preview, catalog, user } = await fixture();
  const doc = await download(["overview"]);
  doc.data.novel[0].fields.title = "ใหม่";
  let plan = await preview(doc);
  session.setAuthenticatedUser({ uid: "other" });
  await assert.rejects(applyPreview(plan), /บัญชี/);
  session.setAuthenticatedUser(user);
  plan = await preview(doc);
  workspace.projects[0].title = "เก็บไว้";
  await assert.rejects(applyPreview(plan), /เปลี่ยนไปแล้ว/);
  assert.equal(catalog().projects[0].title, "เก็บไว้");
  doc.data.novel[0].fields.synopsis = "พล็อต";
  plan = await preview(doc);
  const upload = store.uploadAll;
  store.uploadAll = async () => { throw Error("offline"); };
  await assert.rejects(applyPreview(plan), /offline/);
  store.uploadAll = upload;
  assert.equal(workspace.projects[0].title, "เก็บไว้");
  plan = await preview(doc);
  catalog().projects[0].title = "อีกเครื่อง";
  await assert.rejects(applyPreview(plan), /เปลี่ยนไปแล้ว/);
  assert.equal(catalog().projects[0].title, "อีกเครื่อง");
});

test("undo refuses a changed shared storage section after import", async () => {
  const { store, id, download, preview } = await fixture();
  const doc = await download(["treatment"]);
  doc.data.episode[0].fields.notes = "จาก AI";
  await applyPreview(await preview(doc));
  const book = workspace.projects[0];
  await store.hydrate(book, ["treatment"]);
  book.treatment.timelines[0].name = "ปรับเอง";
  store.markSectionChanged(book, "treatment");
  await assert.rejects(previewUndo(id), /แก้ไข/);
});

test("a failed backup blocks publication, and an abandoned import never replaces the last restore point", async t => {
  const { store, id, download, preview, read, uploads } = await fixture();
  const doc = await download(["overview"]);
  doc.data.novel[0].fields.title = "รุ่งเช้า";
  const first = await preview(doc);
  const put = t.mock.method(local, "set", function (key, value) {
    if (key.includes(":ai-undo-")) throw Error("quota");
    return Map.prototype.set.call(this, key, value);
  });
  await assert.rejects(applyPreview(first), /สำเนา/);
  put.mock.restore();
  assert.equal(uploads.size, 0);
  assert.equal((await read()).title, "ฝน");
  await applyPreview(await preview(doc));
  const second = await download(["treatment"]);
  second.data.episode[0].fields.notes = "อากาศ";
  const next = await preview(second);
  const upload = t.mock.method(store, "uploadAll", async () => { throw Error("offline"); });
  await assert.rejects(applyPreview(next), /offline/);
  upload.mock.restore();
  await applyPreview(await previewUndo(id));
  assert.equal((await read()).title, "ฝน");
});

test("a partial update to another section does not repack hydrated maps or lose unrelated local data", async () => {
  const { download, preview, catalog, uploads, read } = await fixture();
  const doc = await download(["maps", "characters", "treatment", "overview"]);
  const before = structuredClone(catalog().projects[0]);
  doc.data.novel[0].fields.synopsis = "🌧️ สายฝน".repeat(12000);
  await applyPreview(await preview(doc));
  const row = catalog().projects[0];
  assert.deepEqual(row.worlds, before.worlds);
  assert.equal(row.parts.maps, before.parts.maps);
  assert.equal(uploads.size, 1);
  assert.equal((await read()).synopsis, doc.data.novel[0].fields.synopsis);
});
