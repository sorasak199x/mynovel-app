import test from "node:test";
import assert from "node:assert/strict";
import {
  episodeChips, episodeOptions, eventEditor, eventTitle, overview, rail, spans,
} from "../scripts/features/timeline-view.js";

const events = [
  { id:"a", era:"ฝนแรก", date:"12 ต.ค.", when:"07:00", title:"พบกุญแจ", details:"ใต้บันได", cast:"มิน", notes:"ทองเหลือง", treatmentEpisodeIds:["one"] },
  { id:"b", era:"ฝนแรก", date:"14 ต.ค.", details:"เรือออกจากฝั่ง" },
  { id:"c", era:"อดีต", date:"สามปีก่อน", details:"จดหมายหายไป" },
  { id:"d", era:"ฝนแรก", date:"15 ต.ค.", title:"ข้ามฟาก" },
  { id:"e", date:"อีกหนึ่งสัปดาห์" },
];

test("timeline retains manual order and separates flashbacks, including a return to the same era", () => {
  const before = structuredClone(events);
  const groups = spans(events);
  assert.deepEqual(groups.map(group => group.era), ["ฝนแรก","อดีต","ฝนแรก",""]);
  assert.deepEqual(groups.map(group => [group.start,group.end]), [
    ["12 ต.ค.","14 ต.ค."],["สามปีก่อน","สามปีก่อน"],["15 ต.ค.","15 ต.ค."],["อีกหนึ่งสัปดาห์","อีกหนึ่งสัปดาห์"],
  ]);
  assert.deepEqual(groups.flatMap(group => group.items.map(item => item.index)), [0,1,2,3,4]);
  assert.equal(eventTitle(events[1]), events[1].details);
  assert.equal(eventTitle(events[4]), "ยังไม่ได้ตั้งชื่อ");
  assert.deepEqual(events,before);
});

test("timeline search retains source indexes and matches time, title, cast, notes and prose", () => {
  for (const query of ["กุญแจ", " มิน ", "ทองเหลือง", "บันได", "07:00", "12 ต.ค."]) {
    assert.deepEqual(spans(events,query).flatMap(g => g.items.map(e => e.index)),[0]);
  }
  const filtered = spans(events,"ฝนแรก");
  assert.equal(filtered.length,2);
  const markup = rail(filtered,3);
  assert.match(markup,/data-pick-event="3" aria-current="true"/);
  assert.doesNotMatch(markup,/data-pick-event="2"/);
  assert.equal(spans(events,"ไม่ตรงกัน").length,0);
  assert.equal(spans([{details:"ก".repeat(50000)+"ปลายทาง"}],"ปลายทาง").length,1);
});

test("timeline overview and episode links escape text and keep hidden notes out of cards", () => {
  const text = '"><img src=x>';
  const items = [{ ...events[0], era:text, date:text, title:text, details:text, cast:text, when:text }];
  const episodes = [{id:"two",title:"อีกตอน"}, {id:"one",title:text}];
  const chips = episodeChips(items[0],episodes);
  assert.match(chips, /data-go-episode="1"/);
  assert.doesNotMatch(chips, /data-go-episode="0"/);
  const choices = episodeOptions(items[0],episodes,"02");
  assert.match(choices, /data-pair-episode="1" checked/);
  assert.doesNotMatch(choices, /อีกตอน/);
  for (const html of [rail(spans(items),0),overview(items,0),eventEditor(items,0,episodes),chips,choices]) {
    assert.doesNotMatch(html, /<img|ทองเหลือง/);
    assert.match(html,/&lt;img/);
  }
});
