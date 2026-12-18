import assert from "node:assert/strict";
import test from "node:test";

import { lazyView } from "../scripts/app/lazy-view.js";
import { makeNovel } from "../scripts/data/models.js";
import { makeAssistantMemories } from "../scripts/features/advisor/context.js";
import { chapterWordPaginationTextChunks } from "../scripts/features/word/render.js";
import {
  chapterWordCreateEditedDocx,
  chapterWordParseZipEntries,
  chapterWordReadDocxXml,
} from "../scripts/features/word/zip.js";

test("related pages share an in-flight module and reopen synchronously", async () => {
  const events = [];
  let imports = 0;
  const view = lazyView(
    async () => {
      imports++;
      return { events };
    },
    (module, page) => module.events.push(page),
    module => module.events.push("leave")
  );
  view.leave();
  const first = view.prepare();
  assert.equal(view.prepare(), first);
  await first;
  view.render("characters");
  assert.equal(view.prepare(), undefined);
  view.render("character-info");
  view.leave();
  assert.equal(imports, 1);
  assert.deepEqual(events, ["characters", "character-info", "leave"]);
});

test("a rejected load releases the pending promise", async () => {
  let attempts = 0;
  const view = lazyView(
    async () => {
      if (++attempts === 1) throw new Error("offline");
      return { ready: true };
    },
    () => {}
  );
  await assert.rejects(view.prepare(), /offline/);
  await view.prepare();
  assert.equal(view.loaded.ready, true);
});

test("advisor context uses the supplied novel and omits the current question from history", () => {
  const novel = makeNovel("ดาวเหนือ", "แฟนตาซี");
  const messages = [
    { role: "assistant", content: "เล่าเรื่องตัวเอกให้ฟังหน่อย" },
    { role: "user", content: "เปิดเรื่องอย่างไรดี" },
  ];
  const context = makeAssistantMemories(novel, messages[1].content, messages);
  assert.match(context.longTermMemory, /ดาวเหนือ/);
  assert.deepEqual(context.conversationMemory, { history: [messages[0]], currentTask: messages[1].content });
  const other = makeAssistantMemories(makeNovel("สายลม"), "สวัสดี", []);
  assert.doesNotMatch(other.longTermMemory, /ดาวเหนือ/);
  assert.deepEqual(other.conversationMemory.history, []);
});

test("Word pagination preserves Thai combining marks, spaces and emoji", () => {
  const source = "น้ำค้างบนยอดหญ้า  👩‍💻 เดินทาง\nบทต่อไป";
  const parts = chapterWordPaginationTextChunks(source, 1);
  const segmenter = new Intl.Segmenter("th", { granularity: "grapheme" });
  assert.deepEqual(
    parts,
    Array.from(segmenter.segment(source), item => item.segment)
  );
  assert.equal(parts.join(""), source);
});

test("Word archive round trip changes the document and preserves unrelated entries", async () => {
  const encoder = new TextEncoder();
  const document = "word/document.xml";
  const image = "word/media/cover.png";
  const bytes = new Uint8Array([1, 2, 3, 4]);
  const entries = [
    { name: document, nameBytes: encoder.encode(document) },
    {
      name: image,
      nameBytes: encoder.encode(image),
      method: 0,
      compressedData: bytes,
      uncompressedSize: bytes.length,
      crc32: 0xb63cfbcd,
    },
  ];
  async function save(input, xml) {
    const blob = await chapterWordCreateEditedDocx(input, encoder.encode(xml));
    return chapterWordParseZipEntries(new Uint8Array(await blob.arrayBuffer()));
  }
  const first = await save(entries, "<p>บทเดิม</p>");
  const edited = await save(first, "<p>บทใหม่</p>");
  assert.equal(await chapterWordReadDocxXml(first, document), "<p>บทเดิม</p>");
  assert.equal(await chapterWordReadDocxXml(edited, document), "<p>บทใหม่</p>");
  assert.deepEqual(edited.find(entry => entry.name === image).compressedData, bytes);
  assert.throws(() => chapterWordParseZipEntries(new Uint8Array(4)), /docx/);
});
