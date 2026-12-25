import test from "node:test";
import assert from "node:assert/strict";
import { normalizeNovel, parsePhraseTags, splitStoredPhraseTags } from "../scripts/data/models.js";
import { collectWords, wordInitial, phraseMatches, searchKey } from "../scripts/features/lexicon-utils.js";

test("Thai headings use the consonant after a preposed vowel", () => {
  assert.deepEqual(["เมือง", "แสง", "โลก", "ใจ", "ไกล", "ฝน", "fable", "๑"].map(wordInitial),
    ["ม", "ส", "ล", "จ", "ก", "ฝ", "F", "#"]);
});

test("batch additions skip duplicate and overlong spellings without truncation", () => {
  const existing = [{ id: "one", correct: "อนุญาต" }];
  const batch = collectWords(["อนุญาต", " Moon ", "MOON", "แสง", "", "é", "e\u0301", "ก".repeat(81)].join("\r\n"), existing);
  assert.deepEqual(batch, { words: ["Moon", "แสง", "é"].map(correct => ({ correct, meaning: "" })), repeated: 3, tooLong: 1 });
  assert.equal(existing.length, 1);
});

test("word meanings accept two-column paste and leave existing definitions intact", () => {
  const entries = [{ correct: "ดาว", meaning: "ชื่อคน" }];
  const actual = collectWords("แสง | สิ่งที่ทำให้มองเห็น\nเมืองอรุณ\tเมืองหลวง | เขตเหนือ\nดาว | ท้องฟ้า\nหมอก", entries);
  assert.deepEqual(actual.words, [
    { correct: "แสง", meaning: "สิ่งที่ทำให้มองเห็น" },
    { correct: "เมืองอรุณ", meaning: "เมืองหลวง | เขตเหนือ" },
    { correct: "หมอก", meaning: "" },
  ]);
  assert.equal(actual.repeated, 1);
  assert.equal(entries[0].meaning, "ชื่อคน");
});

test("phrase search includes category, text and tags, while # chooses an exact tag", () => {
  const group = { name: "บรรยากาศ" };
  const item = { text: "ฝนพรำ", tags: ["Rain", "ฤดูฝน"] };
  for (const q of ["  บรรยา ", "พรำ", "ฤดู", " #RAIN "]) assert.ok(phraseMatches(group, item, searchKey(q)));
  assert.equal(phraseMatches(group, item, "#ฝน"), false);
  assert.equal(phraseMatches(group, { text:"ฝน" }, "#rain"), false);
});

test("space-separated Thai phrase tags are restored from both legacy formats", () => {
  const raw = "เสียใจ เศร้าใจ ไม่มีความสุข";
  const expected = ["เสียใจ", "เศร้าใจ", "ไม่มีความสุข"];
  assert.deepEqual(parsePhraseTags(raw + ",เสียใจ， เศร้าใจ"), expected);
  for (const tags of [raw, [raw], expected]) {
    const novel = normalizeNovel({ phraseLibrary: { categories: [{ entries: [{ tags }] }] } });
    assert.deepEqual(novel.phraseLibrary.categories[0].entries[0].tags, expected);
  }
});

test("repair only saved tags with separators and preserve the original entries", () => {
  const item = { text: "ยังมี ช่องว่าง", tags: ["เสียใจ\tเศร้าใจ", "ไม่มีความสุข\u200bเสียใจ", "สุข， ฝน"] };
  const clean = ["สงบ"];
  const library = { categories: [{ entries: [item, { tags: clean }] }] };
  assert.equal(splitStoredPhraseTags(library), 1);
  assert.deepEqual(item.tags, ["เสียใจ", "เศร้าใจ", "ไม่มีความสุข", "สุข", "ฝน"]);
  assert.equal(item.text, "ยังมี ช่องว่าง");
  assert.equal(library.categories[0].entries[1].tags, clean);
  assert.equal(splitStoredPhraseTags(library), 0);
});
