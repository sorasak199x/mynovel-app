import { escapeHTML as html, arrowIcon } from "../ui/dom.js";
import { castIcon as icon, emblem, emblems, flora } from "./cast-art.js";

const tint = person => /^#[a-f0-9]{6}$/i.test(person?.color) ? person.color : "#c4d2a0";
const name = person => person.name?.trim() || "ตัวละครไม่มีชื่อ";

export function chapterTitle(chapters, id) {
  const index = chapters.findIndex(chapter => chapter.id === id);
  return index < 0 ? "" : chapters[index].title || `ตอนที่ ${index + 1}`;
}

export function matchesProfile(person, query, labels, chapters) {
  if (!query) return true;
  const includes = value => String(value ?? "").toLocaleLowerCase().includes(query);
  return [person.name, person.role, person.group, person.sex, person.details,
    chapters.get(person.firstAppearanceChapterId) || person.firstAppearance].some(includes)
    || person.customFields.some(field => includes(labels.get(field.fieldId)) || includes(field.value));
}

export function castRow(person, index, active, gallery = false) {
  return `<button type="button" data-pick-character="${index}" aria-current="${person.id === active}" style="--person:${tint(person)}">
    <span class="cast-badge">${emblem(person)}</span>
    <span class="cast-copy"><strong>${html(name(person))}</strong><small>${html(person.role || "ยังไม่ระบุบทบาท")}</small></span>
    ${gallery ? `<span class="cast-affiliation">${html(person.group || "ไม่ระบุกลุ่ม")}</span>
      <span class="cast-excerpt">${html(person.details?.slice(0,155) || "ยังไม่มีประวัติ")}</span>` : ""}
  </button>`;
}

export function emblemButtons(person) {
  const selected = Object.hasOwn(emblems,person.emblem) ? person.emblem : "initial";
  return Object.entries(emblems).map(([key,label]) =>
    `<button type="button" data-emblem="${key}" title="${label}" aria-label="${label}" aria-pressed="${selected === key}">
      ${emblem({emblem:key, name:person.name})}
    </button>`).join("");
}

function firstAppearance(person, chapters) {
  const linked = chapterTitle(chapters,person.firstAppearanceChapterId);
  const manual = !linked && person.firstAppearance;
  return `<div class="cast-first">
    <span>${icon("book")}ปรากฏตัวครั้งแรก</span>
    <div class="cast-chapters" ${manual || !chapters.length ? "hidden" : ""}>
      <select id="cast-chapter" data-character-field="firstAppearanceChapterId" aria-label="เลือกตอนที่ปรากฏตัวครั้งแรก">
        <option value="">ยังไม่ได้เลือกตอน</option>
        ${chapters.map((chapter,i) => `<option value="${html(chapter.id)}" ${chapter.id === person.firstAppearanceChapterId ? "selected" : ""}>${html(chapter.title || "ตอนที่ " + (i+1))}</option>`).join("")}
        <option value="__manual__" data-manual>พิมพ์ชื่อตอนเอง…</option>
      </select>
    </div>
    <div class="cast-manual" ${manual || !chapters.length ? "" : "hidden"}>
      <input data-character-field="firstAppearance" aria-label="ระบุตอนที่ปรากฏตัวครั้งแรก" placeholder="พิมพ์ชื่อตอน" value="${html(person.firstAppearance)}">
      ${chapters.length ? `<button type="button" data-choose-chapter aria-label="เลือกจากรายชื่อตอน" title="เลือกจากรายชื่อตอน">${icon("list")}</button>` : ""}
    </div>
  </div>`;
}

export function renderFields(person, labels) {
  return person.customFields.map((field, index) => {
    const label = labels.get(field.fieldId);
    if (!label) return "";
    return `<div class="cast-fact">
      <button type="button" data-rename-field="${index}" title="เปลี่ยนชื่อหัวข้อที่ใช้ร่วมกัน">${html(label)}${icon("pen")}</button>
      <button type="button" data-remove-field="${index}" aria-label="นำหัวข้อ ${html(label)} ออกจากตัวละครนี้">${icon("close")}</button>
      <textarea rows="1" data-character-field="custom-value" data-field-index="${index}" aria-label="${html(label)}" placeholder="เพิ่มข้อมูล…" spellcheck="false"></textarea>
    </div>`;
  }).join("");
}

export function connections(project, id) {
  const people = new Map(project.characters.map((person,index) => [person.id,index]));
  const result = [];
  project.characterMaps.forEach((map,mapIndex) => {
    for (const edge of map.edges) {
      if (edge.from !== id && edge.to !== id) continue;
      const outgoing = edge.from === id;
      const other = people.get(outgoing ? edge.to : edge.from);
      if (other == null) continue;
      result.push({mapIndex, other, outgoing, edge});
    }
  });
  return result;
}

function relationships(project, person) {
  const links = connections(project, person.id);
  if (!links.length) return "";
  const current = `<span data-profile-name>${html(name(person))}</span>`;
  return `<section class="cast-links">
    <div class="cast-heading"><h3>${icon("map")}ความสัมพันธ์ <small>${links.length}</small></h3>
      <button type="button" data-focus-character>ดูแผนผัง ${arrowIcon("up-right")}</button>
    </div>
    <div class="cast-relations">
      ${links.map(({mapIndex, other, outgoing, edge}) => {
        const target = project.characters[other];
        const map = project.characterMaps[mapIndex];
        const label = edge.label || edge.details?.slice(0,64) || "ความสัมพันธ์";
        return `<details class="cast-relation" style="--person:${tint(target)}">
          <summary><span class="cast-badge">${emblem(target)}</span>
            <span class="cast-copy"><strong>${html(name(target))}</strong><small>${html(label)}</small></span>${arrowIcon()}</summary>
          <div class="cast-relation-info">
            <strong>${outgoing ? current : html(name(target))} → ${outgoing ? html(name(target)) : current}</strong>
            ${edge.label ? `<span>${html(edge.label)}</span>` : ""}
            ${edge.details ? `<p>${html(edge.details)}</p>` : ""}
            <button type="button" data-related="${other}">${icon("person")}เปิดประวัติ ${html(name(target))}</button>
            <button type="button" data-focus-character="${mapIndex}">${icon("map")}${html(map.name || "เปิดแผนผัง")}</button>
          </div>
        </details>`;
      }).join("")}
    </div>
  </section>`;
}

export function profile(project, person, chapters, labels) {
  return `<article class="cast-profile" data-character-record="${html(person.id)}" style="--person:${tint(person)}">
    <header class="cast-cover">
      ${flora}
      <button type="button" id="cast-seal" aria-label="เลือกสัญลักษณ์ประจำตัว" title="เลือกสัญลักษณ์ประจำตัว" aria-controls="cast-emblems" aria-expanded="false">
        <span class="cast-badge">${emblem(person)}</span><span>${icon("pen")}</span>
      </button>
      <div class="cast-title">
        <input data-character-field="name" maxlength="50" value="${html(person.name)}" placeholder="ชื่อตัวละคร" aria-label="ชื่อตัวละคร">
        <button type="button" class="cast-affiliation" data-edit-profile title="แก้ไขกลุ่มและสี">${icon("group")}<span>${html(person.group || "กำหนดกลุ่ม")}</span>${icon("pen")}</button>
      </div>
      <button type="button" id="cast-more" aria-controls="cast-menu" aria-expanded="false" title="จัดการตัวละคร" aria-label="จัดการตัวละคร">${icon("more")}</button>
      <div id="cast-menu" class="cast-popover" hidden>
        <button type="button" data-edit-profile>${icon("palette")}แก้ไขกลุ่มและสี</button>
        <button type="button" data-focus-character>${icon("map")}เปิดในแผนผัง</button>
        <button type="button" data-delete-profile>${icon("trash")}ลบตัวละคร</button>
      </div>
      <div id="cast-emblems" class="cast-popover" hidden>
        <strong>สัญลักษณ์ประจำตัว</strong>
        <div>${emblemButtons(person)}</div>
      </div>
    </header>
    <div class="cast-body">
      <div class="cast-meta">
        <label><span>${icon("person")}บทบาท</span><input data-character-field="role" maxlength="40" placeholder="ระบุบทบาท" value="${html(person.role)}"></label>
        <label><span>${icon("tag")}เพศ</span><input id="cast-sex" data-character-field="sex" maxlength="50" placeholder="เลือกหรือพิมพ์" autocomplete="off" value="${html(person.sex)}">
          <select id="cast-sex-list" data-editable="cast-sex" aria-label="เลือกเพศ"><option>ชาย</option><option>หญิง</option></select>
        </label>
        ${firstAppearance(person, chapters)}
      </div>
      <label class="cast-bio"><span>${icon("feather")}ประวัติตัวละคร</span>
        <textarea data-character-field="details" rows="3" placeholder="เล่าภูมิหลัง บุคลิก แรงจูงใจ หรือสิ่งที่ตัวละครต้องการ…"></textarea>
      </label>
      <section class="cast-extra">
        <div class="cast-heading"><h3>${icon("notes")}ข้อมูลเพิ่มเติม</h3>
          <button type="button" id="cast-new-field">${icon("plus")}เพิ่มหัวข้อ</button>
        </div>
        <div id="cast-facts">${renderFields(person,labels)}</div>
      </section>
      ${relationships(project,person)}
    </div>
  </article>`;
}
