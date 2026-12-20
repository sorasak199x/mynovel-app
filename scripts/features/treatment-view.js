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
    ${linkedSummary(links, true)}
  </article>`;
}

function eventMeta({ timeline, event }) {
  return [timeline.name, event.date, event.when, event.era].filter(Boolean).join(" · ");
}

export function eventLabel(link) {
  const { event } = link;
  return [eventMeta(link), event.title || event.details?.trim().slice(0, 48) || "เหตุการณ์ไม่มีชื่อ"]
    .filter(Boolean).join(" · ");
}

function linkedSummary(links, reading = false) {
  if (!links?.length) return "";
  return `<details class="episode-linked-summary"${reading ? "" : " open"}>
    <summary>${icon("link")}เหตุการณ์ในไทม์ไลน์${reading ? ` (${links.length})` : ""}${arrowIcon()}</summary>
    ${links.map((link, index) => linkedEvent(link, index, reading)).join("")}
  </details>`;
}

function linkedEvent(link, index, reading) {
  const { event } = link;
  const details = event.details?.trim()
    ? `<span class="episode-linked-details">${html(event.details)}</span>` : "";
  const title = event.title?.trim();
  // A legacy event may contain pages of untitled prose. Keep the jump target short.
  const name = title ? html(title) : "เหตุการณ์ไม่มีชื่อ";
  return `<div class="episode-linked-event">
    <div class="episode-linked-heading">
      ${reading ? `<strong>${name}</strong>`
        : `<button type="button" data-open-link="${index}" title="เปิดเหตุการณ์ในไทม์ไลน์">${name} ${arrowIcon("up-right")}</button>`}
      <span class="episode-linked-meta">${html(eventMeta(link))}</span>
    </div>
    ${details}
    ${event.cast ? `<div class="episode-linked-cast">ตัวละคร · ${html(event.cast)}</div>` : ""}
    ${!reading && event.notes?.trim() ? `<details class="episode-linked-notes">
      <summary>${icon("notes")}หมายเหตุเหตุการณ์${arrowIcon()}</summary>
      <div>${html(event.notes)}</div>
    </details>` : ""}
  </div>`;
}

export function eventOption(link, index, query = "") {
  const { event } = link;
  const heading = [event.title, eventMeta(link)].filter(Boolean).join(" · ") || "เหตุการณ์ไม่มีชื่อ";
  let body = event.details || "";
  let start = 0;
  // Search long text only when necessary, then show the matching passage.
  if (query && !heading.toLocaleLowerCase().includes(query)) {
    const match = [event.details, event.cast, event.notes].some(value => {
      const position = String(value ?? "").toLocaleLowerCase().indexOf(query);
      if (position < 0) return false;
      body = String(value);
      start = Math.max(0, position - 36);
      return true;
    });
    if (!match) return "";
  }
  const excerpt = body.slice(start, start + 136);
  return `<button type="button" data-event-index="${index}">
    ${html(heading)}
    ${excerpt ? `<small>${start ? "…" : ""}${html(excerpt)}${start + excerpt.length < body.length ? "…" : ""}</small>` : ""}
  </button>`;
}

function linkedRow(link, index) {
  const label = html(eventLabel(link));
  return `<div class="episode-link">
    <span>${label}</span>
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
        <button type="button" id="episode-links-toggle" aria-expanded="false" aria-controls="episode-links" title="จัดการเหตุการณ์ที่เชื่อมโยง">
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
    ${linkedSummary(links)}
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
