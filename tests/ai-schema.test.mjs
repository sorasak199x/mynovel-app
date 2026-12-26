import test from "node:test";
import assert from "node:assert/strict";
import { makeNovel, normalizeNovel } from "../scripts/data/models.js";
import { sections, records, writeRecord } from "../scripts/data/ai-schema.js";

const types = sections.flatMap(section => section.types);
const t = Object.fromEntries(types.map(type => [type.key, type]));
const read = (p, key) => records(p, t[key]);
const add = (p, key, id, fields, parentId) => writeRecord(p, t[key], { id, parentId, fields }, true);
const edit = (p, key, id, fields, parentId) => writeRecord(p, t[key], { id, parentId, fields });

test("AI export contains only plain text from explicitly selected types, never attachments or Word data", () => {
  const p = makeNovel("ต้นฉบับ");
  p.cover = "secret";
  p.chapters.push({ id: "1", content: "secret" });
  p.treatment.episodes.push({ id: "2", title: "คืนฝนพรำ", extra: "secret" });
  p.characters.push({ id: "3", name: "ลิน", portrait: "secret" });
  p.cartographer = { version: 1, worlds: [{ id: "world", title: "ฝั่งตะวันตก", bitmap: "secret",
    pins: [{ id: "4", name: "สถานี", icon: "secret", x: 12, y: 45 }] }] };
  assert.equal(Object.keys(t).length, types.length);
  for (const type of types) {
    const exported = records(p, type);
    assert(!JSON.stringify(exported).includes("secret"));
    for (const row of exported) {
      assert.deepEqual(Object.keys(row.fields), Object.keys(type.fields));
      for (const value of Object.values(row.fields)) assert.equal(typeof value, "string");
    }
  }
  edit(p, "pin", "4", { notes: "ชานชาลาแรก" }, "world");
  assert.deepEqual(p.cartographer.worlds[0].pins[0], {
    id: "4", name: "สถานี", icon: "secret", x: 12, y: 45, notes: "ชานชาลาแรก",
  });
  assert.throws(() => add(p, "pin", "5", { name: "เมือง" }, "world"));
});

test("all supported AI additions survive a native backup round trip and preserve references", () => {
  const p = makeNovel("ฝน");
  add(p, "episode", "e", { title: "จากลา" });
  add(p, "timeline", "t", { name: "ก่อนฝนตก" });
  add(p, "event", "v", { title: "ปิดสถานี" }, "t");
  p.treatment.timelines[1].events[0].treatmentEpisodeIds.push("e");
  edit(p, "event", "v", { details: "ปิดตอนเย็น" }, "t");
  assert.deepEqual(p.treatment.timelines[1].events[0].treatmentEpisodeIds, ["e"]);
  assert.throws(() => edit(p, "event", "v", { episodes: "other" }, "t"));
  assert.throws(() => edit(p, "event", "v", { details: "ผิดชุด" }, p.treatment.activeTimelineId));
  add(p, "character", "a", { name: "ลิน", group: "ร้าน" });
  add(p, "character", "b", { name: "ปั้น", group: "ร้าน" });
  assert.equal(p.characters[0].color, p.characters[1].color);
  const diagram = p.characterMaps[0];
  diagram.edges.push({ id: "ab", from: "a", to: "b", label: "รู้จัก" });
  edit(p, "edge", "ab", { label: "เพื่อน" }, diagram.id);
  assert.throws(() => edit(p, "edge", "ab", { from: "b" }, diagram.id));
  add(p, "category", "cat", { title: "สถานที่" });
  add(p, "article", "art", { title: "สถานี" }, "cat");
  edit(p, "article", "art", { title: "สถานีเก่า" }, "cat");
  assert.deepEqual(p.worldbuilding.customSections[0].details[0].aliases, ["สถานี"]);
  add(p, "phraseCategory", "pc", { name: "อารมณ์" });
  add(p, "phrase", "ph", { text: "ช้ำใจ", tags: "เสียใจ เศร้าใจ,ไม่มีความสุข เสียใจ" }, "pc");
  assert.deepEqual(p.phraseLibrary.categories[0].entries[0].tags, ["เสียใจ", "เศร้าใจ", "ไม่มีความสุข"]);
  add(p, "word", "w", { correct: "ชานชาลา", meaning: "ที่หยุดรถ" });
  assert.throws(() => add(p, "word", "ww", { correct: " ชานชาลา " }));
  const restored = normalizeNovel(JSON.parse(JSON.stringify(p)));
  for (const type of types) assert.deepEqual(records(restored, type), records(p, type), type.key);
});

test("AI updates preserve linked chapter, additional character fields and diary metadata", () => {
  const p = makeNovel("เรื่อง");
  p.characterFieldDefinitions.push({ id: "f", label: "ความกลัว" });
  for (const id of ["a", "b"]) {
    add(p, "character", id, { name: id });
    p.characters.at(-1).customFields.push({ fieldId: "f", value: "เสียงดัง" });
  }
  p.characters[0].firstAppearanceChapterId = "one";
  assert.throws(() => edit(p, "character", "a", { firstAppearance: "ตอน 2" }));
  const custom = read(p, "custom")[1];
  edit(p, "custom", custom.id, { value: "ที่สูง" }, custom.parentId);
  assert.deepEqual(read(p, "custom").map(row => row.fields.value), ["เสียงดัง", "ที่สูง"]);
  p.checkins["2026-10-01"] = { words: "3", notes: "เก่า", chapterId: "one" };
  edit(p, "checkin", "2026-10-01", { notes: "ใหม่" });
  assert.deepEqual(p.checkins["2026-10-01"], { words: "3", notes: "ใหม่", chapterId: "one" });
});

test("AI records reject non-text, HTML, duplicate IDs, moves and writes outside their schema", () => {
  const p = makeNovel("เรื่อง");
  add(p, "episode", "e", { title: "เดิม" });
  const before = structuredClone(p);
  for (const fields of [{ title: 3 }, { title: "<img src=x onerror=alert()>" }, { id: "new" },
    { title: "\ud800" }, JSON.parse('{"__proto__":{"x":1}}'), { details: {} }, { title: "x".repeat(121) }])
    assert.throws(() => edit(p, "episode", "e", fields));
  assert.throws(() => add(p, "episode", "e", { title: "ซ้ำ" }));
  assert.throws(() => add(p, "episode", "__proto__", { title: "โจมตี" }));
  assert.throws(() => add(p, "episode", 'x" onmouseover="x', { title: "รหัสไม่ถูกต้อง" }));
  assert.throws(() => edit(p, "novel", "novel", { chapters: "แก้ไข" }));
  assert.throws(() => edit(p, "novel", "other", { title: "เรื่องอื่น" }));
  assert.throws(() => edit(p, "checkin", "__proto__", { notes: "ผิด" }));
  assert.throws(() => edit(p, "episode", "e", { title: "ผิด" }, "other"));
  assert.deepEqual(p, before);
});
