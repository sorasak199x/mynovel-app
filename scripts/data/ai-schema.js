import { colorFor, parsePhraseTags } from "./models.js";

// Explicit projections only. Neither a supplied field nor a file-supplied ID
// is a property path into the live project. Children keep their native parent.
function type(key, label, fields, options = {}) {
  return { key, label, fields, primary: Object.keys(fields)[0], canAdd: false, ...options };
}
const articleFields = { title: "ชื่อบทความ", content: "เนื้อหา" };
const articleOptions = { limits: { title: 80 }, rules: "รักษาลิงก์ภายในรูปแบบ [[ชื่อบทความ]]" };
export const sections = [
  {
    key: "overview", storage: "overview", label: "ข้อมูลนิยาย", hint: "ชื่อเรื่อง แนวเรื่อง คำโปรย และเรื่องย่อ",
    types: [
      type("novel", "ข้อมูลนิยาย", {
        title: "ชื่อเรื่อง", genre: "แนวเรื่อง", tagline: "คำโปรย", synopsis: "เรื่องย่อ",
      }, { single: true, limits: { title: 80, genre: 60, tagline: 300 } }),
    ],
  },
  {
    key: "treatment", storage: "treatment", label: "ทรีตเมนต์", hint: "โครงเรื่องและรายละเอียดรายตอน",
    types: [
      type("plot", "โครงเรื่อง", {
        premise: "แนวคิดหลัก", theme: "ธีม", stakes: "เดิมพัน", opening: "ฉากเปิด",
        middle: "ช่วงกลาง", climax: "จุดไคลแมกซ์", ending: "ตอนจบ", subplots: "เส้นเรื่องย่อย",
      }, { single: true }),
      type("episode", "ตอนทรีตเมนต์", {
        title: "ชื่อตอน", timeSpan: "ช่วงเวลา", details: "รายละเอียด", notes: "หมายเหตุ",
      }, { canAdd: true, limits: { title: 120, timeSpan: 120 } }),
    ],
  },
  {
    key: "timeline", storage: "treatment", label: "ไทม์ไลน์", hint: "ลำดับเหตุการณ์และตัวละครที่เกี่ยวข้อง",
    types: [
      type("timeline", "ไทม์ไลน์", { name: "ชื่อไทม์ไลน์" }, { canAdd: true, limits: { name: 80 } }),
      type("event", "เหตุการณ์", {
        title: "ชื่อเหตุการณ์", date: "วันที่", when: "เวลา", era: "ยุคสมัย", cast: "ตัวละคร",
        details: "รายละเอียด", notes: "หมายเหตุ", episodes: "รหัสตอนทรีตเมนต์ที่เชื่อมโยง",
      }, { canAdd: true, parentType: "timeline", readonly: ["episodes"] }),
    ],
  },
  {
    key: "characters", storage: "characters", label: "ตัวละคร", hint: "ประวัติ บทบาท และข้อมูลเพิ่มเติม",
    types: [
      type("character", "ตัวละคร", {
        name: "ชื่อ", role: "บทบาท", group: "กลุ่ม", sex: "เพศ", details: "ประวัติ", firstAppearance: "ปรากฏตัวครั้งแรก",
      }, {
        canAdd: true, limits: { name: 50, role: 40, group: 40, sex: 50 },
        rules: "คง firstAppearance เดิมหากผูกไว้กับตอนในต้นฉบับ",
      }),
      type("custom", "ข้อมูลเพิ่มเติมของตัวละคร", { value: "รายละเอียด", label: "หัวข้อ" },
        { parentType: "character", readonly: ["label"] }),
    ],
  },
  {
    key: "relations", storage: "characters", label: "แผนผังตัวละคร", hint: "ชื่อแผนผังและข้อความบนเส้นเดิม",
    types: [
      type("diagram", "แผนผัง", { name: "ชื่อแผนผัง", description: "รายละเอียด" },
        { limits: { name: 80, description: 500 } }),
      type("edge", "ความสัมพันธ์", {
        label: "ชื่อความสัมพันธ์", details: "รายละเอียด", from: "รหัสตัวละครต้นทาง", to: "รหัสตัวละครปลายทาง",
      }, { parentType: "diagram", readonly: ["from", "to"], limits: { label: 80, details: 500 } }),
    ],
  },
  {
    key: "worldbuilding", storage: "worldbuilding", label: "สารานุกรม", hint: "หมวด บทความ และหน้าเชื่อมโยง",
    types: [
      type("category", "หมวดสารานุกรม", { title: "ชื่อหมวด", content: "บทนำ" }, { ...articleOptions, canAdd: true }),
      type("article", "บทความ", articleFields, { ...articleOptions, canAdd: true, parentType: "category" }),
      type("linked", "หน้าเชื่อมโยง", articleFields, articleOptions),
    ],
  },
  {
    key: "vocabulary", storage: "vocabulary", label: "คลังคำศัพท์", hint: "คำที่สะกดถูกต้องและความหมาย",
    types: [
      type("word", "คำศัพท์", { correct: "คำศัพท์", meaning: "ความหมาย" },
        { canAdd: true, limits: { correct: 80 }, rules: "คำศัพท์ต้องไม่ซ้ำกัน" }),
    ],
  },
  {
    key: "phrases", storage: "phrases", label: "คลังสำนวน", hint: "หมวด ข้อความ และแท็ก",
    types: [
      type("phraseCategory", "หมวดสำนวน", { name: "ชื่อหมวด" }, { canAdd: true, limits: { name: 60 } }),
      type("phrase", "สำนวน", { text: "ข้อความ", tags: "แท็ก" }, {
        canAdd: true, parentType: "phraseCategory", limits: { text: 4000, tags: 300 },
        rules: "คั่นแต่ละแท็กด้วยช่องว่าง เช่น เสียใจ เศร้าใจ ไม่มีความสุข",
      }),
    ],
  },
  {
    key: "maps", storage: "maps", label: "แผนที่", hint: "ชื่อแผนที่และข้อความของหมุดเดิม",
    types: [
      type("world", "แผนที่", { title: "ชื่อแผนที่" }, { limits: { title: 80 } }),
      type("pin", "สถานที่", { name: "ชื่อสถานที่", faction: "ฝ่าย", level: "ช่วงเลเวล", notes: "ตำนาน เควสต์ และบอส" },
        { parentType: "world", limits: { name: 80, faction: 120, level: 40, notes: 4000 } }),
    ],
  },
  {
    key: "checkins", storage: "checkins", label: "บันทึกประจำวัน", hint: "เฉพาะข้อความบันทึกในวันที่มีอยู่",
    types: [type("checkin", "บันทึกประจำวัน", { notes: "บันทึก" })],
  },
];

const byType = new Map(sections.flatMap(section => section.types.map(t => [t.key, t])));
const collections = {
  episode: p => p.treatment?.episodes,
  timeline: p => p.treatment?.timelines,
  character: p => p.characters,
  diagram: p => p.characterMaps,
  category: p => p.worldbuilding?.customSections,
  linked: p => p.worldbuilding?.linkedPages,
  word: p => p.spellingDictionary?.entries,
  phraseCategory: p => p.phraseLibrary?.categories,
  world: p => p.cartographer?.worlds,
};
const childLists = { event: "events", custom: "customFields", edge: "edges", article: "details", phrase: "entries", pin: "pins" };

function rows(p, t, parentId) {
  if (!t.parentType) return collections[t.key](p);
  const parents = collections[t.parentType](p) || [];
  const matches = parents.filter(entry => entry.id === parentId);
  if (matches.length !== 1) throw new Error("ไม่พบรายการหลักของ" + t.label + "หรือมีรหัสซ้ำ");
  return matches[0][childLists[t.key]];
}

function rowId(t, item, parentId) {
  // Each character can have the same field definition.
  return t.key === "custom" ? parentId + "::" + item.fieldId : item.id;
}

// Use the same text for a preview and a later re-export as in the native editors.
export function normalizeField(t, key, value) {
  if (t.key === "phrase" && key === "tags") return parsePhraseTags(value).join(" ");
  if (t.key === "word" && key === "correct") return value.trim().normalize("NFC");
  return value;
}

function projectFields(t, item, labels) {
  const fields = {};
  for (const key of Object.keys(t.fields)) {
    let value = item[key];
    if (t.key === "custom" && key === "label") value = labels.get(item.fieldId);
    if (t.key === "phrase" && key === "tags") value = normalizeField(t, key, item.tags);
    if (t.key === "event" && key === "episodes") value = Array.isArray(item.treatmentEpisodeIds)
      ? item.treatmentEpisodeIds.join(" ") : item.treatmentEpisodeId;
    fields[key] = typeof value === "string" ? value : "";
  }
  return fields;
}

export function records(p, t) {
  if (t.single) return [{ id: t.key, fields: projectFields(t, t.key === "novel" ? p : p.treatment || {}) }];
  if (t.key === "checkin") return Object.entries(p.checkins || {}).map(([id, entry]) =>
    ({ id, fields: projectFields(t, entry) }));
  if (!t.parentType) return (rows(p, t) || []).map(item =>
    ({ id: item.id, fields: projectFields(t, item) }));
  const labels = t.key === "custom" && new Map((p.characterFieldDefinitions || []).map(d => [d.id, d.label]));
  return (collections[t.parentType](p) || []).flatMap(parent =>
    (parent[childLists[t.key]] || []).map(item => ({
      id: rowId(t, item, parent.id), parentId: parent.id, fields: projectFields(t, item, labels),
    })));
}

function checkText(t, fields, add) {
  if (!fields || typeof fields !== "object" || Array.isArray(fields)) throw new Error("รูปแบบช่องข้อมูลไม่ถูกต้อง");
  for (const [key, value] of Object.entries(fields)) {
    if (!Object.hasOwn(t.fields, key)) throw new Error("พบช่องข้อมูลที่ไม่รองรับใน" + t.label);
    const label = t.fields[key];
    if (typeof value !== "string" || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff]/u.test(value) ||
        /<\/?[a-z][^<>]*>|<!--/iu.test(value)) throw new Error(label + " ต้องเป็นข้อความธรรมดา");
    const max = t.limits?.[key] ?? 1000000;
    if (value.length > max) throw new Error(label + " ยาวเกิน " + max + " ตัวอักษร");
  }
  if ((add || (Object.hasOwn(fields, t.primary) && (t.canAdd || t.key === "novel"))) &&
      !fields[t.primary]?.trim()) throw new Error("กรุณาระบุ" + t.fields[t.primary]);
}

function newItem(p, t, id, fields) {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id) || Object.hasOwn(Object.prototype, id))
    throw new Error("รหัสรายการใหม่ไม่ถูกต้อง");
  const item = { id };
  for (const key of Object.keys(t.fields)) {
    if (!t.readonly?.includes(key)) item[key] = "";
  }
  switch (t.key) {
    case "character": {
      const group = fields.group && p.characters.find(person => person.group === fields.group);
      Object.assign(item, { color: group?.color || colorFor(p.characters.length), firstAppearanceChapterId: "",
        customFields: [], notes: "" });
      break;
    }
    case "timeline": item.events = []; break;
    case "event": item.treatmentEpisodeIds = []; break;
    case "category": item.details = []; break;
    case "article": item.aliases = []; break;
    case "phraseCategory": item.entries = []; break;
    case "phrase": item.tags = []; break;
  }
  return item;
}

export function writeRecord(p, t, { id, parentId, fields }, add = false) {
  if (!t || byType.get(t.key) !== t || (add && !t.canAdd)) throw new Error("ไม่รองรับการเขียนรายการนี้");
  if (!id || typeof id !== "string" || (t.parentType ? !parentId || typeof parentId !== "string" : parentId != null))
    throw new Error("รหัสรายการหรือรหัสรายการหลักไม่ถูกต้อง");
  checkText(t, fields, add);
  let item, list;
  if (t.single) {
    if (id === t.key) item = t.key === "novel" ? p : p.treatment;
  } else if (t.key === "checkin") {
    if (p.checkins && Object.hasOwn(p.checkins, id)) item = p.checkins[id];
  } else {
    list = rows(p, t, parentId);
    if (!Array.isArray(list)) throw new Error("ไม่พบข้อมูล" + t.label);
    const matches = list.filter(row => rowId(t, row, parentId) === id);
    if (matches.length > 1 || (add && matches.length)) throw new Error("รหัสซ้ำใน" + t.label);
    item = add ? newItem(p, t, id, fields) : matches[0];
  }
  if (!item || item.fableWorldRef) throw new Error("ไม่พบข้อมูลล่าสุดของ" + t.label);
  const changes = { ...fields };
  if (t.readonly) {
    const labels = t.key === "custom" && new Map((p.characterFieldDefinitions || []).map(d => [d.id, d.label]));
    const original = projectFields(t, item, labels);
    for (const key of t.readonly) {
      if (Object.hasOwn(changes, key) && changes[key] !== original[key])
        throw new Error("แก้ไขไม่ได้ในช่อง" + t.fields[key]);
      delete changes[key];
    }
  }
  if (t.key === "character" && item.firstAppearanceChapterId &&
      changes.firstAppearance !== undefined && changes.firstAppearance !== (item.firstAppearance || ""))
    throw new Error("ตอนแรกของตัวละครผูกกับต้นฉบับอยู่ กรุณาเปลี่ยนในหน้าตัวละคร");
  if (t.key === "word" && changes.correct !== undefined) {
    const key = value => value.trim().normalize("NFC").toLocaleLowerCase("th");
    changes.correct = normalizeField(t, "correct", changes.correct);
    const word = key(changes.correct);
    if (list.some(w => w !== item && key(w.correct) === word)) throw new Error("พบคำศัพท์ซ้ำในคลัง");
  }
  if (t.key === "phrase" && changes.tags !== undefined) changes.tags = parsePhraseTags(changes.tags);
  if ((t.key === "article" || t.key === "linked") && changes.title !== undefined &&
      item.title?.trim() && changes.title !== item.title) {
    changes.aliases = [...new Set([...(item.aliases || []), item.title.trim()])];
  }
  Object.assign(item, changes);
  if (add) list.push(item);
}
