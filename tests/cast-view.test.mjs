import test from "node:test";
import assert from "node:assert/strict";
import { emblem, emblems } from "../scripts/features/cast-art.js";
import {
  castRow, chapterTitle, connections, emblemButtons, matchesProfile, profile,
} from "../scripts/features/cast-view.js";

const chapters = [{ id: "c1", title: "หมอกยามเช้า" }, { id: "c2", title: "" }];
const labels = new Map([["keepsake", "สิ่งของติดตัว"]]);
const person = {
  id: "min", name: "มิน", role: "นักเดินทาง", group: "ครอบครัววรินทร์", sex: "หญิง",
  details: "ตามหาแม่\nที่บ้านริมทะเลสาบ", firstAppearanceChapterId: "c1",
  customFields: [{ fieldId: "keepsake", value: "สร้อยคอ\nBlack Pearl" }],
};

test("chapter titles follow linked IDs, including unnamed chapters and manual first appearances", () => {
  assert.equal(chapterTitle(chapters, "c1"), "หมอกยามเช้า");
  assert.equal(chapterTitle(chapters, "c2"), "ตอนที่ 2");
  assert.equal(chapterTitle(chapters, "missing"), "");
  const project = { characters: [person], characterMaps: [] };
  assert.match(profile(project, person, chapters, labels), /value="c1" selected>หมอกยามเช้า/);
  const legacy = { ...person, firstAppearanceChapterId: "removed", firstAppearance: "บทนำ" };
  assert.match(profile(project, legacy, chapters, labels), /data-character-field="firstAppearance"[^>]*value="บทนำ"/);
});

test("character search includes chapter names, role, bio and custom field names and values", () => {
  const titles = new Map(chapters.map(chapter => [chapter.id, chapterTitle(chapters, chapter.id)]));
  for (const term of ["", "มิน", "เดินทาง", "วรินทร์", "หญิง", "ทะเลสาบ", "ยามเช้า", "ติดตัว", "black pearl"]) {
    assert.equal(matchesProfile(person, term, labels, titles), true, term);
  }
  assert.equal(matchesProfile(person, "ตอนที่ 2", labels, titles), false);
  const renamed = { ...person, firstAppearance: "บทนำ" };
  assert.equal(matchesProfile(renamed, "บทนำ", labels, titles), false);
  assert.equal(matchesProfile({ ...renamed, firstAppearanceChapterId: "" }, "บทนำ", labels, titles), true);
});

test("connections across diagrams preserve direction and skip unrelated or missing endpoints", () => {
  const mother = { id: "mother", name: "แม่" };
  const guide = { id: "guide", name: "ไกด์" };
  const outgoing = { from: "min", to: "mother", label: "ตามหา" };
  const incoming = { from: "guide", to: "min", label: "ช่วยเหลือ" };
  const project = {
    characters: [mother, person, guide],
    characterMaps: [
      { name: "ครอบครัว", edges: [{ from: "guide", to: "mother" }, outgoing] },
      { name: "การเดินทาง", edges: [incoming, { from: "min", to: "unknown" }] },
    ],
  };
  const before = structuredClone(project);
  assert.deepEqual(connections(project, "min"), [
    { mapIndex: 0, other: 0, outgoing: true, edge: outgoing },
    { mapIndex: 1, other: 2, outgoing: false, edge: incoming },
  ]);
  const text = profile(project, person, chapters, labels).replace(/<[^>]+>/g, "");
  assert.match(text, /มิน → แม่/);
  assert.match(text, /ไกด์ → มิน/);
  assert.deepEqual(project, before);
});

test("optional emblems default to an escaped initial and selecting a symbol marks just one button", () => {
  assert.match(emblem(person), />ม<\/span>/);
  assert.match(emblem({ name: "  " }), />\?<\/span>/);
  assert.match(emblem({ name: "<", emblem: "__proto__" }), />&lt;<\/span>/);
  assert.match(emblemButtons(person), /data-emblem="initial"[^>]*aria-pressed="true"/);
  assert.match(emblemButtons({ ...person, emblem: "unknown" }), /data-emblem="initial"[^>]*aria-pressed="true"/);
  for (const key of Object.keys(emblems).filter(key => key !== "initial")) {
    const marked = { ...person, emblem: key };
    assert.match(emblem(marked), /^<svg/);
    const buttons = emblemButtons(marked);
    assert.equal(buttons.match(/aria-pressed="true"/g).length, 1);
    assert.match(buttons, new RegExp(`data-emblem="${key}"[^>]*aria-pressed="true"`));
  }
});

test("character cards and profile escape imported text, relationship labels, names and chapter IDs", () => {
  const text = '"><img src=x>';
  const bad = {
    ...person, id: text, name: text, role: text, group: text, sex: text, details: text,
    firstAppearanceChapterId: text, color: "#abc123;display:none",
  };
  const project = {
    characters: [bad, { id: "other", name: text }],
    characterMaps: [{ name: text, edges: [{ from: text, to: "other", label: text, details: text }] }],
  };
  const record = profile(project, bad, [{ id: text, title: text }], new Map([["keepsake", text]]));
  for (const html of [castRow(bad, 0, bad.id), castRow(bad, 0, bad.id, true), record]) {
    assert.match(html, /&quot;&gt;&lt;img src=x&gt;/);
    assert.doesNotMatch(html, /<img|display:none/);
  }
});
