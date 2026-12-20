import test from "node:test";
import assert from "node:assert/strict";
import {
  editor, episodeLinks, eventOption, matchesEpisode, outlineRow, readEntry,
} from "../scripts/features/treatment-view.js";

const episode = {
  id: 'e1" onclick="alert(1)',
  title: "เรือเที่ยวสุดท้าย",
  details: "ฤดูฝน\n\n</textarea><img src=x>",
  notes: "เก็บเบาะแสไว้ก่อน",
  timeSpan: "คืนเดือนมืด",
};

test("episode search covers number, title, time, prose and writer notes without changing episode order", () => {
  for (const query of ["", "2", "02", "เรือ", "เดือน", "ฤดูฝน", "เบาะแส"]) {
    assert.equal(matchesEpisode(episode, 1, query), true, query);
  }
  assert.equal(matchesEpisode(episode, 1, "ไม่อยู่ในตอน"), false);
});

test("timeline lookup includes multiple episodes and timelines without touching stored references", () => {
  const one = { id: "one", treatmentEpisodeIds: [episode.id, "e2"] };
  const two = { id: "two", treatmentEpisodeIds: [episode.id] };
  const timelines = [{ name: "อดีต", events: [one, {}] }, { name: "ปัจจุบัน", events: [two] }];
  const links = episodeLinks(timelines);
  assert.equal(links.size, 2);
  assert.deepEqual(links.get(episode.id).map(link => link.timeline.name), ["อดีต", "ปัจจุบัน"]);
  assert.equal(links.get("e2")[0].event, one);
  assert.equal(links.get(episode.id)[1].event, two);
  assert.deepEqual(one.treatmentEpisodeIds, [episode.id, "e2"]);
});

test("outline and reading mode escape user content and keep notes out of the story", () => {
  const item = { ...episode, title: '<b>ชื่อเรื่อง</b>' };
  const read = readEntry(item, 0, []);
  assert.match(read, /ฤดูฝน\n\n&lt;\/textarea&gt;/);
  assert.ok(!read.includes(item.notes));
  for (const text of [read, outlineRow(item, 0, true, true), editor(item, 0, 1, [])]) {
    assert.doesNotMatch(text, /<img|<b>|" onclick=/);
  }
});

const linked = [
  {
    timeline: { name: "เส้นเรื่องหลัก" },
    event: {
      title: "ท่าเรือ", date: "วันแรก", era: "ฤดูฝน", when: "เช้า", cast: "มิน",
      details: "รอเรือ ".repeat(100) + "\n\nข้ามฟาก <img src=x>", notes: "เบาะแส <script>",
    },
  },
  { timeline: { name: "อีกฝั่ง" }, event: { details: "เหตุการณ์เก่าที่ไม่มีชื่อ" } },
];

test("the editor shows all linked events, including unabridged prose, dates and optional notes", () => {
  const markup = editor(episode, 0, 1, linked);
  assert.match(markup, /class="episode-linked-summary" open/);
  assert.equal(markup.match(/class="episode-linked-event"/g).length, 2);
  assert.match(markup, /data-open-link="0"[^>]*>ท่าเรือ/);
  assert.match(markup, /เส้นเรื่องหลัก · วันแรก · เช้า · ฤดูฝน/);
  assert.ok(markup.includes("รอเรือ ".repeat(100) + "\n\nข้ามฟาก &lt;img src=x&gt;"));
  assert.match(markup, /ตัวละคร · มิน/);
  assert.match(markup, /<details class="episode-linked-notes">/);
  assert.match(markup, /เบาะแส &lt;script&gt;/);
  assert.match(markup, /data-open-link="1"[^>]*>เหตุการณ์ไม่มีชื่อ/);
  assert.match(markup, /<span class="episode-linked-details">เหตุการณ์เก่าที่ไม่มีชื่อ/);
  assert.doesNotMatch(markup, /<img src=x>|<script>/);
  assert.doesNotMatch(editor(episode, 0, 1, []), /episode-linked-summary/);
});

test("continuous reading keeps linked events collapsed, with no edit controls or timeline notes", () => {
  const markup = readEntry(episode, 0, linked);
  assert.match(markup, /<details class="episode-linked-summary">/);
  assert.match(markup, /ข้ามฟาก/);
  assert.doesNotMatch(markup, /data-open-link|data-unlink|data-replace-link|เบาะแส/);
  assert.doesNotMatch(readEntry(episode, 0), /episode-linked-summary/);
});

test("link picker searches timeline metadata, cast, notes and text beyond the first preview", () => {
  for (const query of ["เส้นเรื่อง", "ฤดูฝน", "เช้า", "วันแรก", "ท่าเรือ", "ข้ามฟาก", "มิน", "เบาะแส"]) {
    const option = eventOption(linked[0], 0, query);
    assert.ok(option.includes(query));
    assert.doesNotMatch(option, /<img src=x>|<script>/);
  }
  assert.equal(eventOption(linked[0], 0, "เกาะ"), "");
});
