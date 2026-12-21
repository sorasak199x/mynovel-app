import { arrowIcon, escapeHTML as html } from "../ui/dom.js";
import { dial, timeIcon as icon } from "./timeline-art.js";

export const eventFields = ["title", "date", "when", "era", "cast", "details", "notes"];
const number = index => String(index + 1).padStart(2, "0");
const stamp = event => [event.date, event.when].filter(Boolean).join(" · ") || "ยังไม่ระบุเวลา";
export function eventTitle(event) {
  return event.title?.trim() || event.details?.slice(0, 88).trim() || "ยังไม่ได้ตั้งชื่อ";
}

// Repeated eras after a flashback form separate spans. Never sort free-form
// dates, which may refer to invented calendars or relative story time.
export function spans(events, query = "") {
  const result = [];
  const needle = query.trim().toLocaleLowerCase();
  let group;
  events.forEach((event, index) => {
    const era = event.era?.trim() || "";
    if (!group || group.era !== era) {
      group = { era, items: [], start: "", end: "" };
      result.push(group);
    }
    if (needle && ![index + 1, number(index), ...eventFields.map(key => event[key])]
      .some(value => String(value ?? "").toLocaleLowerCase().includes(needle))) return;
    if (event.date?.trim()) {
      group.start ||= event.date.trim();
      group.end = event.date.trim();
    }
    group.items.push({ event, index });
  });
  return result.filter(span => span.items.length);
}

export function railText(event, index) {
  return `<span class="rail-dot"></span>
    <span class="rail-copy"><small>${html(stamp(event))}</small><strong>${html(eventTitle(event))}</strong></span>
    ${event.treatmentEpisodeIds?.length ? icon("link") : ""}
    <span class="rail-number">${number(index)}</span>`;
}

export function rail(groups, active) {
  return groups.map(group => `<section class="rail-era">
    ${group.era ? `<h3>${html(group.era)}</h3>` : ""}
    ${group.items.map(({ event, index }) => `<button type="button" data-pick-event="${index}" aria-current="${index === active}">
      ${railText(event, index)}
    </button>`).join("")}
  </section>`).join("");
}

export function overview(events, active) {
  return spans(events).map(group => {
    const range = group.start === group.end ? group.start : `${group.start} – ${group.end}`;
    return `<section class="era-group">
      <h3><span><strong>${html(group.era || "ไม่ระบุช่วงเวลา")}</strong><small>${html(range)}</small></span></h3>
      <div>${group.items.map(({event, index}) => `
        <button type="button" data-summary-event-index="${index}" aria-current="${index === active}">
          <span class="rail-dot"></span>
          <span class="summary-card">
            <small>${number(index)} · ${html(stamp(event))}</small>
            <strong>${html(eventTitle(event))}</strong>
            ${event.title?.trim() ? `<span>${html(event.details?.slice(0, 360))}</span>` : ""}
            ${event.cast ? `<small>${icon("cast")}${html(event.cast)}</small>` : ""}
          </span>
        </button>`).join("")}
      </div>
    </section>`;
  }).join("");
}

function eventControls(index, count) {
  return `<div class="chronicle-controls">
    <button type="button" data-step-event="-1" aria-label="เหตุการณ์ก่อนหน้า" ${index === 0 ? "disabled" : ""}>${arrowIcon("left")}</button>
    <button type="button" data-step-event="1" aria-label="เหตุการณ์ถัดไป" ${index === count-1 ? "disabled" : ""}>${arrowIcon("right")}</button>
    <button type="button" id="timeline-event-more" aria-expanded="false" aria-label="จัดการเหตุการณ์" aria-controls="timeline-event-menu">${icon("more")}</button>
    <div class="chronicle-menu" id="timeline-event-menu" hidden>
      <button type="button" data-insert-event>${icon("plus")}แทรกเหตุการณ์ถัดไป</button>
      <button type="button" data-move-event="${index}" data-direction="-1" ${index === 0 ? "disabled" : ""}>${arrowIcon("up")}เลื่อนขึ้น</button>
      <button type="button" data-move-event="${index}" data-direction="1" ${index === count-1 ? "disabled" : ""}>${arrowIcon()}เลื่อนลง</button>
      <button type="button" data-delete-event="${index}">${icon("trash")}ลบเหตุการณ์</button>
    </div>
  </div>`;
}

const episodeLabel = (item, index) => `ตอนที่ ${number(index)} · ${item.title || "ยังไม่ได้ตั้งชื่อ"}`;

export function episodeChips(event, episodes) {
  const ids = new Set(event.treatmentEpisodeIds);
  return episodes.map((item, index) => ids.has(item.id)
    ? `<button type="button" data-go-episode="${index}" title="เปิดในทรีตเมนต์">${icon("book")}${html(episodeLabel(item, index))}${arrowIcon("up-right")}</button>`
    : "").join("");
}

export function episodeOptions(event, episodes, query) {
  const ids = new Set(event.treatmentEpisodeIds);
  const needle = query.trim().toLocaleLowerCase();
  return episodes.map((item, index) => {
    const label = episodeLabel(item, index);
    if (!label.toLocaleLowerCase().includes(needle)) return "";
    return `<label><input type="checkbox" data-pair-episode="${index}" ${ids.has(item.id) ? "checked" : ""}>${html(label)}</label>`;
  }).join("") || `<p>${episodes.length ? "ไม่พบตอนที่ค้นหา" : "ยังไม่มีตอนในทรีตเมนต์"}</p>`;
}

export function eventEditor(events, index, episodes) {
  const event = events[index];
  const field = key => `data-event-key="${key}" data-event-index="${index}"`;
  const eras = new Set(events.map(item => item.era?.trim()).filter(Boolean));
  const meta = (key, label, image, example) => `<label>
    <span>${icon(image)}${label}</span>
    <input ${field(key)} aria-label="${label}" value="${html(event[key])}" placeholder="${example}" autocomplete="off" ${key === "era" ? 'id="timeline-era-input"' : ""}>
    ${key === "era" && eras.size ? `<select id="timeline-eras" data-editable="timeline-era-input" aria-label="เลือกช่วงเวลา">${[...eras].map(era => `<option>${html(era)}</option>`).join("")}</select>` : ""}
  </label>`;
  return `<article class="timeline-item" data-timeline-event-id="${html(event.id)}">
    <header class="chronicle-cover">
      ${dial}
      <div><span class="chronicle-kicker">เหตุการณ์ที่ ${number(index)}</span>${eventControls(index, events.length)}</div>
      <textarea class="chronicle-title" rows="1" aria-label="ชื่อเหตุการณ์" ${field("title")} placeholder="ตั้งชื่อเหตุการณ์"></textarea>
    </header>
    <div class="chronicle-sheet">
      <div class="event-facts">
        ${meta("date","วันที่","calendar","ระบุวันหรือวันที่")}
        ${meta("when","เวลา","time","เช่น พลบค่ำ")}
        ${meta("era","ช่วงเวลา","layers","เช่น ยุคก่อนสงคราม")}
        ${meta("cast","ตัวละครที่เกี่ยวข้อง","cast","ระบุชื่อตัวละคร")}
      </div>
      <label class="chronicle-prose">
        <span>${icon("feather")}รายละเอียดเหตุการณ์</span>
        <textarea rows="4" ${field("details")} placeholder="เกิดอะไรขึ้น ใครอยู่ในเหตุการณ์ และสิ่งนี้ส่งผลอย่างไรต่อเรื่อง…"></textarea>
      </label>
      <section class="chronicle-links" aria-label="ตอนที่เชื่อมโยง">
        <div class="chronicle-caption">
          <h3>${icon("link")}ทรีตเมนต์ที่เชื่อมโยง</h3>
          <button type="button" id="timeline-pair" aria-expanded="false" aria-controls="timeline-pair-panel">${icon("plus")}เลือกตอน</button>
        </div>
        <div id="timeline-chips">${episodeChips(event, episodes)}</div>
        <div id="timeline-pair-panel" hidden>
          <input type="search" id="timeline-pair-search" aria-label="ค้นหาตอนทรีตเมนต์" placeholder="ค้นหาจากเลขตอนหรือชื่อตอน">
          <div id="timeline-pair-list"></div>
        </div>
      </section>
      <details id="timeline-notes" ${event.notes ? "open" : ""}>
        <summary>${icon("notes")}หมายเหตุ${arrowIcon()}</summary>
        <textarea rows="2" aria-label="หมายเหตุเหตุการณ์" ${field("notes")} placeholder="บันทึกจุดสังเกตหรือเบาะแสที่ต้องตามต่อ…"></textarea>
      </details>
    </div>
  </article>`;
}
