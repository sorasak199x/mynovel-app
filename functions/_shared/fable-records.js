import { findProject, requireValue } from "./fable-cloud.js";
import { exchange } from "./fable-exchange.js";

const types = {
  episode: ["treatment", "title", "timeSpan", "details", "notes"],
  timeline: ["treatment", "name"],
  event: ["treatment", "title", "date", "when", "era", "cast", "details", "notes"],
  character: ["characters", "name", "role", "group", "sex", "details", "firstAppearance"],
  category: ["worldbuilding", "title", "content"],
  article: ["worldbuilding", "title", "content"],
  linked: ["worldbuilding", "title", "content"],
};
const maxLengths = { role: 40, group: 80, sex: 50, timeSpan: 120, title: 120, name: 50 };
const stale = "ข้อมูลส่วนนี้เปลี่ยนแล้ว กรุณาอ่านใหม่ก่อนบันทึก";
const missing = "ไม่พบรายการหรือพบรหัสซ้ำ กรุณาตรวจสอบข้อมูล";
const idPattern = /^[a-zA-Z0-9_-]{1,128}$/;

function items(value) {
  requireValue(Array.isArray(value), "ข้อมูลหมวดนี้ไม่สมบูรณ์", 409);
  return value;
}
function unique(list, id) {
  const hits = list.filter(x => x.id === id);
  requireValue(typeof id === "string" && id && hits.length === 1, missing, 404);
  return hits[0];
}
function records(data, type) {
  const wrap = (entries, parent) => items(entries).map(entry => ({ entry, parent }));
  switch (type) {
    case "character": return wrap(data.characters);
    case "episode": return wrap(data.treatment.episodes);
    case "timeline": return wrap(data.treatment.timelines);
    case "event": return items(data.treatment.timelines).flatMap(t => wrap(t.events, t.id));
    case "category": return wrap(data.worldbuilding.customSections);
    case "article": return items(data.worldbuilding.customSections).flatMap(c => wrap(c.details, c.id));
    case "linked": return wrap(data.worldbuilding.linkedPages);
  }
}

function fieldsOf(type, entry) {
  const fields = Object.fromEntries(types[type].slice(1).map(key => [key, entry[key] ?? ""]));
  if (type === "character") {
    for (const f of entry.customFields ?? []) {
      fields["custom:" + f.fieldId] = f.value;
    }
  }
  return fields;
}

function page(text, start = 0) {
  requireValue(Number.isSafeInteger(start) && start >= 0 && start <= text.length);
  let end = Math.min(text.length, start + 12000);
  if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end--;
  return { text: text.slice(start, end), nextOffset: end < text.length ? end : null };
}

function change(data, type, args, list) {
  const add = args.action === "create";
  const [, key, ...other] = types[type];
  let entry;
  if (add) {
    requireValue(type !== "linked" && args.id === undefined, "ไม่รองรับการสร้างรายการนี้");
    entry = { id: type + "-" + crypto.randomUUID(), [key]: "" };
    for (const field of other) entry[field] = "";
    switch (type) {
      case "character":
        Object.assign(entry, { color: "#c4d2a0", firstAppearanceChapterId: "", customFields: [], notes: "" });
        data.characters.push(entry);
        break;
      case "episode": data.treatment.episodes.push(entry); break;
      case "timeline":
        entry.events = [];
        data.treatment.timelines.push(entry);
        break;
      case "event":
        entry.treatmentEpisodeIds = [];
        unique(data.treatment.timelines, args.parentId).events.push(entry);
        break;
      case "category":
        entry.details = [];
        data.worldbuilding.customSections.push(entry);
        break;
      case "article":
        entry.aliases = [];
        unique(data.worldbuilding.customSections, args.parentId).details.push(entry);
        break;
    }
  } else {
    requireValue(args.action === "update" && args.parentId === undefined);
    entry = unique(list.map(x => x.entry), args.id);
  }
  const fields = fieldsOf(type, entry);
  requireValue(args.changes && typeof args.changes === "object" && !Array.isArray(args.changes) &&
    Object.keys(args.changes).length > 0, "ต้องระบุช่องที่แก้ไข");
  for (const [field, value] of Object.entries(args.changes)) {
    requireValue(Object.hasOwn(fields, field) && typeof value === "string" &&
      value.length <= (maxLengths[field] ?? 60000) && !/[\uD800-\uDFFF]/u.test(value), "ช่องหรือความยาวข้อมูลไม่ถูกต้อง");
    if (field === key) requireValue(value.trim(), "กรุณาระบุชื่อ");
    if (field.startsWith("custom:")) {
      const matches = entry.customFields.filter(f => "custom:" + f.fieldId === field);
      requireValue(matches.length === 1, missing, 409);
      matches[0].value = value;
      continue;
    }
    if (field === "firstAppearance") entry.firstAppearanceChapterId = "";
    if (field === "title" && (type === "article" || type === "linked") &&
        entry.title?.trim() && entry.title !== value) {
      entry.aliases = [...new Set([...(entry.aliases || []), entry.title.trim()])];
    }
    entry[field] = value;
  }
  if (add) requireValue(entry[key]?.trim(), "กรุณาระบุชื่อรายการใหม่");
  return entry.id;
}

export async function execute(scope, args) {
  const { project, write, db, active, expires } = scope;
  const { type, action } = args;
  const edit = action === "create" || action === "update" || action === "import";
  requireValue(!edit || write === true, "ให้สิทธิ์อ่านอย่างเดียว", 403);
  const { row, path, tag } = await findProject(db, project);
  if (action === "status") return { project, title: row.title, write, expires };
  requireValue(args.project === project, "นิยายไม่ตรงกับเรื่องที่อนุญาต", 403);
  if (["export", "validate", "import"].includes(action))
    return exchange(scope, args, { row, path, tag });
  requireValue(typeof type === "string" && Object.hasOwn(types, type) && ["list","read","create","update"].includes(action));
  const [section, primary] = types[type];
  requireValue(args.parentId === undefined || type === "event" || type === "article",
    "รหัสหมวดใช้สำหรับเหตุการณ์หรือบทความเท่านั้น");
  const revision = row.parts[section];
  requireValue(typeof revision === "string" && idPattern.test(revision), "ข้อมูลรุ่นนี้ยังไม่รองรับ", 409);
  if (!edit && args.offset > 0) requireValue(args.revision === revision, stale, 409);
  if (edit || args.revision !== undefined) requireValue(args.revision === revision, stale, 409);
  const { value: chunks } = await db("records/" + revision);
  requireValue(Array.isArray(chunks) && chunks.length && chunks.every(x => typeof x === "string"),
    "ไม่พบข้อมูลล่าสุด โปรดอ่านใหม่", 409);
  const original = chunks.join("");
  const data = JSON.parse(original);
  const list = records(data, type);
  if (action === "list") {
    const { offset = 0, query = "" } = args;
    requireValue(Number.isSafeInteger(offset) && offset >= 0 && typeof query === "string" && query.length <= 180);
    const match = query.toLowerCase();
    const filtered = list.filter(({ entry, parent }) => (!args.parentId || parent === args.parentId) &&
      (!match || Object.values(fieldsOf(type, entry)).some(v => String(v).toLowerCase().includes(match))));
    const results = filtered.slice(offset, offset + 30).map(({ entry, parent }) =>
      ({ id: entry.id, name: String(entry[primary] || "").slice(0, 180), parentId: parent }));
    return { revision, results, total: filtered.length,
      nextOffset: offset + results.length < filtered.length ? offset + results.length : null };
  }
  if (action === "read") {
    requireValue(!args.offset || typeof args.field === "string");
    const entry = unique(list.map(x => x.entry), args.id);
    const fields = fieldsOf(type, entry);
    if (args.field !== undefined) {
      requireValue(Object.hasOwn(fields, args.field) && typeof fields[args.field] === "string");
      return { revision, id: entry.id, field: args.field, ...page(fields[args.field], args.offset) };
    }
    const labels = type === "character" ? Object.fromEntries((data.characterFieldDefinitions ?? [])
      .filter(f => Object.hasOwn(fields, "custom:" + f.id)).map(f => ["custom:" + f.id, f.label])) : undefined;
    const links = type === "event" ? entry.treatmentEpisodeIds : undefined;
    const lengths = Object.fromEntries(Object.entries(fields).map(([k,v]) => [k, v.length]));
    return { revision, id: entry.id, labels, links, lengths,
      fields: JSON.stringify(fields).length <= 12000 ? fields : undefined };
  }
  const id = change(data, type, args, list);
  const json = JSON.stringify(data);
  if (original === json) return { revision, id, changed: false };
  requireValue(new TextEncoder().encode(json).length <= 12000000, "ข้อมูลขนาดใหญ่เกินไป ให้แก้ในเว็บ", 413);
  const ref = crypto.randomUUID();
  // A failed publication never replaces the live record. Keep the previous
  // immutable version for recovery. Never delete a record after an uncertain PUT.
  await db("records/" + ref, json.match(/[\s\S]{1,65536}/gu), "null_etag");
  row.parts[section] = ref;
  if (section === "characters") row.characterCount = data.characters.length;
  await active();
  await db(path, row, tag);
  return { revision: ref, previousRevision: revision, id, changed: true };
}
