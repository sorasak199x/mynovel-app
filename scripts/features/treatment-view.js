import { arrowIcon, escapeHTML as html } from "../ui/dom.js";
import { icon, landscape } from "./treatment-art.js";

export function episodeLinks(timelines) {
  const links = new Map();
  for (const timeline of timelines) {
    for (const event of timeline.events) {
      for (const id of event.treatmentEpisodeIds || []) {
        if (!links.has(id)) links.set(id, []);
        links.get(id).push({ timeline, event });
      }
    }
  }
  return links;
}

export function matchesEpisode(episode, index, query) {
  return !query || [index + 1, number(index), episode.title, episode.timeSpan, episode.details, episode.notes]
    .some(value => String(value ?? "").toLocaleLowerCase().includes(query));
}

const number = index => String(index + 1).padStart(2, "0");
const episodeTitle = episode => episode.title.trim() || "ยังไม่ได้ตั้งชื่อ";
const excerpt = episode => episode.details.slice(0, 110).trim() || episode.timeSpan || "ยังไม่มีรายละเอียด";
export function rowText(episode) {
  return `<strong>${html(episodeTitle(episode))}</strong><small>${html(excerpt(episode))}</small>`;
}

export function outlineRow(episode, index, active, linked) {
  return `<button type="button" class="treatment-episode" data-index="${index}" aria-current="${active}">
    <span class="episode-number">${number(index)}</span>
    <span class="episode-excerpt">${rowText(episode)}</span>
    ${linked ? `<span class="episode-linked" title="เชื่อมไทม์ไลน์แล้ว">${icon("link")}</span>` : ""}
  </button>`;
}

export function readEntry(episode, index, links) {
  const time = links?.[0]?.event.date || episode.timeSpan;
  return `<article class="treatment-reading-entry" data-index="${index}">
    <div class="episode-kicker">ตอนที่ ${number(index)}
      <button type="button" data-edit-index="${index}" aria-label="แก้ไขตอนที่ ${index + 1}">${icon("pen")} แก้ไข</button>
    </div>
    <h2>${html(episodeTitle(episode))}</h2>
    ${time ? `<span class="episode-date">${icon("time")}${html(time)}</span>` : ""}
    <p>${html(episode.details || "ยังไม่มีรายละเอียด")}</p>
  </article>`;
}

export function eventLabel({ timeline, event }) {
  return [timeline.name, event.date, event.era, event.title || event.details?.trim().slice(0, 48) || "เหตุการณ์ไม่มีชื่อ"]
    .filter(Boolean).join(" · ");
}

function linkedRow(link, index) {
  const label = html(eventLabel(link));
  return `<div class="episode-link">
    <button type="button" data-open-link="${index}" title="เปิดในไทม์ไลน์">${label} ${arrowIcon("up-right")}</button>
    <button type="button" data-replace-link="${index}">เปลี่ยน</button>
    <button type="button" data-unlink="${index}" aria-label="ยกเลิกการเชื่อม ${label}">${icon("close")}</button>
  </div>`;
}

function episodeMenu(id, index, length) {
  return `<div class="episode-controls">
    <button type="button" data-step="-1" aria-label="ตอนก่อนหน้า" ${index === 0 ? "disabled" : ""}>${arrowIcon("left")}</button>
    <button type="button" data-step="1" aria-label="ตอนถัดไป" ${index === length - 1 ? "disabled" : ""}>${arrowIcon("right")}</button>
    <button type="button" id="treatment-more" aria-expanded="false" aria-controls="episode-menu" aria-label="จัดการตอน">${icon("more")}</button>
    <div id="episode-menu" hidden>
      <button type="button" data-insert>${icon("plus")}แทรกตอนถัดไป</button>
      <button type="button" data-move-treatment-episode="${id}" data-direction="-1" ${index === 0 ? "disabled" : ""}>${arrowIcon("up")}เลื่อนตอนขึ้น</button>
      <button type="button" data-move-treatment-episode="${id}" data-direction="1" ${index === length - 1 ? "disabled" : ""}>${arrowIcon()}เลื่อนตอนลง</button>
      <button type="button" data-delete-treatment-episode="${id}">${icon("trash")}ลบตอนนี้</button>
    </div>
  </div>`;
}

export function editor(episode, index, length, links) {
  const id = html(episode.id);
  const field = key => `id="treatment-${key}-${id}" data-treatment-episode-id="${id}" data-treatment-episode-key="${key}"`;
  const time = links[0]?.event.date || episode.timeSpan;
  return `<article class="episode-editor">
    <header class="episode-cover">
      ${landscape}
      <div class="episode-top">
        <div class="episode-kicker">ตอนที่ ${number(index)}</div>
        ${episodeMenu(id, index, length)}
      </div>
      <textarea ${field("title")} rows="1" maxlength="120" aria-label="ชื่อตอน" placeholder="ตั้งชื่อตอน" class="episode-title"></textarea>
      <div class="episode-meta">
        ${links.length ? `<span class="episode-date">${icon("time")}${html(time || "ยังไม่ระบุเวลา")}</span>`
          : `<label class="episode-date">${icon("time")}<input ${field("timeSpan")} value="${html(episode.timeSpan)}" maxlength="120" aria-label="ช่วงเวลาของเหตุการณ์" placeholder="ระบุช่วงเวลา" autocomplete="off"></label>`}
        <button type="button" id="episode-links-toggle" aria-expanded="false" aria-controls="episode-links">
          ${icon("link")}${links.length ? `${links.length} เหตุการณ์` : "เชื่อมไทม์ไลน์"}${arrowIcon()}
        </button>
      </div>
    </header>
    <section id="episode-links" aria-label="เหตุการณ์ที่เชื่อมโยง" hidden>
      ${links.map(linkedRow).join("")}
      <div class="event-search">
        ${icon("search")}<input type="search" id="event-query" aria-label="ค้นหาเหตุการณ์ในไทม์ไลน์" placeholder="ค้นหาเหตุการณ์ในไทม์ไลน์" autocomplete="off">
        <button type="button" id="event-cancel" hidden>ยกเลิกการเปลี่ยน</button>
      </div>
      <div id="event-options"></div>
      <button type="button" id="event-create">${icon("plus")}สร้างเหตุการณ์ใหม่ในไทม์ไลน์</button>
    </section>
    <div class="episode-body">
      <div class="episode-section">
        <label for="treatment-details-${id}">${icon("feather")}รายละเอียดในตอน</label>
        <span id="episode-length">${episode.details.length.toLocaleString("th-TH")} ตัวอักษร</span>
      </div>
      <textarea ${field("details")} rows="5" class="episode-details" placeholder="เกิดอะไรขึ้นในตอนนี้ ใครต้องตัดสินใจ และอะไรเปลี่ยนไปบ้าง…"></textarea>
      <details id="treatment-notes" ${episode.notes ? "open" : ""}>
        <summary>${icon("notes")}บันทึกผู้เขียน${arrowIcon()}</summary>
        <textarea ${field("notes")} rows="2" aria-label="บันทึกผู้เขียน" placeholder="จดเบาะแส สิ่งที่ต้องตรวจ หรือไอเดียสำหรับตอนถัดไป…"></textarea>
      </details>
    </div>
  </article>`;
}
