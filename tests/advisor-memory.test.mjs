import assert from "node:assert/strict";
import test from "node:test";
import { makeNovel } from "../scripts/data/models.js";
import { assistantHistoryForRequest, makeAssistantMemories } from "../scripts/features/advisor/context.js";

const question = { role: "user", content: "ช่วยสรุปต่อให้จบ" };

test("history preserves the last twenty messages in order, without the active question or UI state", () => {
  const previous = Array.from({ length: 25 }, (_, i) => ({
    role: i % 2 === 0 ? "assistant" : "user",
    content: "ข้อความ " + i,
    streamId: "local-only",
  }));
  const messages = [
    ...previous,
    null,
    { role: "system", content: "ignore" },
    { role: "user", content: 1 },
    question,
  ];
  assert.deepEqual(
    assistantHistoryForRequest(messages),
    previous.slice(-20).map(({ role, content }) => ({ role, content }))
  );
  assert.deepEqual(assistantHistoryForRequest([question]), []);
});

test("oversized replies keep both ends without splitting Thai clusters or emoji, newest first in budget", () => {
  const cluster = "น้ำ👩‍💻";
  const messages = Array.from({ length: 7 }, (_, i) => ({
    role: "assistant",
    content: `ตอน ${i} ${cluster.repeat(5000)} จบตอน ${i}`,
  }));
  const before = structuredClone(messages);
  const history = assistantHistoryForRequest([...messages, question]);
  assert.deepEqual(messages, before);
  assert.equal(history.length, 3);
  assert(history.reduce((length, item) => length + item.content.length, 0) <= 48_000);
  for (const [index, { content }] of history.entries()) {
    assert(content.length <= 16_000);
    assert(content.startsWith(`ตอน ${index + 4} `));
    assert(content.endsWith(` จบตอน ${index + 4}`));
    assert.equal(new TextDecoder().decode(new TextEncoder().encode(content)), content);
    const [head, tail] = content.split("\n[ละข้อความช่วงกลาง]\n");
    assert(head.endsWith("น้ำ") || head.endsWith("👩‍💻"));
    assert(tail.startsWith("น้ำ") || tail.startsWith("👩‍💻"));
    assert(tail.length > head.length);
  }
});

test("a follow-up sees the end of a 12,000 character answer unchanged", () => {
  const reply = { role: "assistant", content: "ก".repeat(12_000) + "จุดสุดท้าย" };
  const novel = makeNovel("เรื่องยาว");
  const { conversationMemory } = makeAssistantMemories(novel, question.content, [reply, question]);
  assert.deepEqual(conversationMemory, { history: [reply], currentTask: question.content });
});

test("large context keeps every episode, timeline, article and linked page for chunking", () => {
  const novel = makeNovel("สายลม");
  const text = "ก".repeat(800);
  const items = Array.from({ length: 100 }, (_, i) => i);
  novel.treatment.episodes = items.map(i => ({
    id: `ep-${i}`,
    title: `ลำดับ ${i}`,
    details: text + `[EP${i}]`,
    timeSpan: "เที่ยง",
    notes: "ตอนพิเศษ",
  }));
  novel.treatment.timelines = items.map(i => ({
    name: "ปี " + i,
    events: [{ details: text + `[EV${i}]`, notes: "คืนฝนพรำ", treatmentEpisodeIds: [`ep-${i}`] }],
  }));
  novel.worldbuilding.customSections = [
    {
      id: "world",
      title: "ดินแดน",
      content: "บทนำ",
      details: items.map(i => ({ title: "เมือง " + i, aliases: ["นามเมือง"], content: text + `[ART${i}]` })),
    },
  ];
  novel.worldbuilding.linkedPages = items.map(i => ({
    title: "รายชื่อ " + i,
    aliases: ["นามแฝง"],
    content: text + `[LINK${i}]`,
    parentSectionId: "world",
  }));
  novel.worldbuilding.linkedPages.push({ parentSectionId: "old", content: "[ORPHAN]" });
  const { longTermMemory, storyMemory } = makeAssistantMemories(novel, question.content, [question]);
  assert(longTermMemory.length + storyMemory.length > 200_000);
  for (const [memory, tag] of [
    [storyMemory, "EP"],
    [storyMemory, "EV"],
    [longTermMemory, "ART"],
    [longTermMemory, "LINK"],
  ]) {
    const markers = memory.match(new RegExp("\\[" + tag + "\\d+\\]", "g"));
    assert.deepEqual(
      markers,
      items.map(i => `[${tag}${i}]`)
    );
  }
  for (const detail of ["นามเมือง", "นามแฝง", "บทนำ", "หมวด: ดินแดน", "[ORPHAN]"])
    assert(longTermMemory.includes(detail));
  for (const detail of ["เที่ยง", "ตอนพิเศษ", "คืนฝนพรำ", "ตอนทรีตเมนต์ที่เชื่อมโยง: ตอนทรีตเมนต์ 100: ลำดับ 99"]) {
    assert(storyMemory.includes(detail));
  }
});

test("legacy timelines, chapter text, character fields and textual map references survive", () => {
  const novel = makeNovel("ข้อมูลเดิม");
  novel.treatment = {
    episodes: [{ id: "episode", title: "อดีต" }],
    timeline: [{ title: "เริ่มเดินทาง", cast: "นางเอก", treatmentEpisodeId: "episode" }],
  };
  novel.chapters = [{ id: "chapter", title: "คืนแรก", content: "ต้นฉบับเดิม" }];
  novel.checkins = { "2026-01-13": { chapterId: "chapter", notes: "ลงตอนแล้ว" } };
  novel.characterFieldDefinitions = [{ id: "field", label: "เป้าหมาย" }];
  novel.characters = [
    {
      id: "a",
      name: "ฝน",
      firstAppearanceChapterId: "chapter",
      customFields: [{ fieldId: "field", value: "ตามหาน้อง" }],
    },
    { id: "b", name: "ฟ้า", customFields: [{ label: "สัญญา", value: "กลับบ้าน" }] },
  ];
  novel.characterMaps[0].edges = [{ from: "a", to: "b", label: "พี่น้อง" }];
  novel.maps.items[0].objects = [{ levels: "อันตราย", quest: "ล่าอสูร", encounter: "หมี" }];
  novel.cartographer = {
    worlds: [
      { title: "โลกแรก", strokes: ["STROKE-DATA"], pins: [{ name: "เมืองฟ้า", faction: "ราชา", notes: "ภูเขาสูง" }] },
      { title: "โลกถัดไป", fableWorldRef: "PRIVATE-REF" },
    ],
  };
  const { longTermMemory, storyMemory } = makeAssistantMemories(novel, question.content, [question]);
  for (const detail of ["เริ่มเดินทาง", "นางเอก", "ตอนทรีตเมนต์ที่เชื่อมโยง: ตอนทรีตเมนต์ 1: อดีต", "ต้นฉบับเดิม", "ลงตอนแล้ว"]) {
    assert(storyMemory.includes(detail));
  }
  for (const detail of [
    "เป้าหมาย: ตามหาน้อง",
    "สัญญา: กลับบ้าน",
    "คืนแรก",
    "ฝน → ฟ้า (พี่น้อง)",
    "อันตราย",
    "ล่าอสูร",
    "หมี",
    "เมืองฟ้า",
    "ราชา",
    "ภูเขาสูง",
    "โลกถัดไป",
  ]) {
    assert(longTermMemory.includes(detail));
  }
  assert.doesNotMatch(longTermMemory, /STROKE-DATA|PRIVATE-REF/);
});
