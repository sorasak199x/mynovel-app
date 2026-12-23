import test from "node:test";
import assert from "node:assert/strict";
import { collectWords, wordInitial, phraseMatches, searchKey } from "../scripts/features/lexicon-utils.js";

test("Thai headings use the consonant after a preposed vowel", () => {
  assert.deepEqual(["เมือง", "แสง", "โลก", "ใจ", "ไกล", "ฝน", "fable", "๑"].map(wordInitial),
    ["ม", "ส", "ล", "จ", "ก", "ฝ", "F", "#"]);
});

test("batch additions skip duplicate and overlong spellings without truncation", () => {
  const existing = [{ id: "one", correct: "อนุญาต" }];
  const batch = collectWords(["อนุญาต", " Moon ", "MOON", "แสง", "", "é", "e\u0301", "ก".repeat(81)].join("\r\n"), existing);
  assert.deepEqual(batch, { words: ["Moon", "แสง", "é"], repeated: 3, tooLong: 1 });
  assert.equal(existing.length, 1);
});

test("phrase search includes category, text and tags, while # chooses an exact tag", () => {
  const group = { name: "บรรยากาศ" };
  const item = { text: "ฝนพรำ", tags: ["Rain", "ฤดูฝน"] };
  for (const q of ["  บรรยา ", "พรำ", "ฤดู", " #RAIN "]) assert.ok(phraseMatches(group, item, searchKey(q)));
  assert.equal(phraseMatches(group, item, "#ฝน"), false);
  assert.equal(phraseMatches(group, { text:"ฝน" }, "#rain"), false);
});
