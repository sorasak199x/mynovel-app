import { createDocument, mergeDocument, selection, validateDocument } from "../../scripts/data/ai-document.js";
import { PROJECT_SECTIONS } from "../../scripts/data/schema.js";
import { requireValue } from "./fable-cloud.js";

// These are the four sections named on the existing device consent screen.
const allowed = ["treatment", "timeline", "characters", "worldbuilding"];
const stale = "ไฟล์หรือข้อมูลเปลี่ยนแล้ว กรุณาตรวจสอบใหม่";
const encode = text => new TextEncoder().encode(text);

async function checked(fn) {
  try { return await fn(); }
  catch (error) {
    requireValue(false, error.constructor === Error ? error.message : "รูปแบบไฟล์ไม่ถูกต้อง");
  }
}

export async function exchange({ project, db, active }, args, { row, path, tag }) {
  const exporting = args.action === "export";
  const doc = args.document;
  const keys = exporting ? args.sections ?? allowed : doc?.sections;
  requireValue(Array.isArray(keys) && keys.every(k => allowed.includes(k)), "หมวดอยู่นอกสิทธิ์ Codex", 403);
  const selected = await checked(() => exporting ? selection(keys) : validateDocument(doc, project));
  const storage = [...new Set(selected.map(s => s.storage))];
  const book = { id: project };
  const originals = new Map();
  const revisions = {};
  await Promise.all(storage.map(async key => {
    const ref = row.parts[key];
    requireValue(typeof ref === "string" && /^[\w-]{1,128}$/.test(ref), stale, 409);
    const { value } = await db("records/" + ref);
    requireValue(Array.isArray(value) && value.length && value.every(v => typeof v === "string"), stale, 409);
    const part = JSON.parse(value.join(""));
    for (const field of PROJECT_SECTIONS[key]) book[field] = part[field];
    originals.set(key, part);
  }));
  for (const key of storage) revisions[key] = row.parts[key];
  if (exporting) {
    const document = await createDocument(book, selected);
    requireValue(encode(JSON.stringify(document)).length < 32 * 1024 * 1024 - 4096, "กรุณาแบ่งส่งออกทีละหมวด", 413);
    return { document, revisions };
  }

  // The shared web merger only edits detached objects. Reject the whole batch
  // on conflict, even if other sections could otherwise be applied.
  const changes = await checked(() => mergeDocument(book, doc, selected));
  const conflicts = changes.filter(c => c.conflict).length;
  const digest = await crypto.subtle.digest("SHA-256", encode(JSON.stringify([doc, revisions])));
  const review = btoa(String.fromCharCode(...new Uint8Array(digest)));
  const summary = { count: changes.length, conflicts, revisions,
    preview: changes.slice(0, 50).map(({ section, label, conflict }) => ({ section, label, conflict })) };
  const changed = new Set(changes.map(c => c.section));
  const pending = new Map();
  for (const { key, storage } of selected) {
    if (!changed.has(key) || pending.has(storage)) continue;
    const json = JSON.stringify(originals.get(storage));
    requireValue(encode(json).length <= 12000000, "ข้อมูลหมวดใหญ่เกินไป", 413);
    pending.set(storage, json);
  }
  if (args.action === "validate") return { ...summary, valid: !conflicts, review: conflicts ? null : review };
  requireValue(!conflicts && args.review === review, stale, 409);
  if (!changes.length) return { ...summary, changed: false };

  // Never overwrite the old records. One conditional catalog swap publishes
  // every section together, even when timeline and treatment share storage.
  for (const [key, json] of pending) {
    const ref = crypto.randomUUID();
    await db("records/" + ref, json.match(/[\s\S]{1,65536}/gu), "null_etag");
    row.parts[key] = ref;
    if (key === "characters") row.characterCount = book.characters.length;
  }
  await active();
  await db(path, row, tag);
  return { ...summary, changed: true, previousRevisions: revisions,
    revisions: Object.fromEntries(storage.map(k => [k, row.parts[k]])) };
}
