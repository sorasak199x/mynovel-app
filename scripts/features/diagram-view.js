import { arrowIcon, escapeHTML as html } from "../ui/dom.js";
import { castIcon as icon, emblem } from "./cast-art.js";

const symbols = {
  network:"M8 5h8M6 8l5 9m7-9-5 9M8 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0Zm14 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0Zm-7 14a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z",
  layers:"M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5",
  fit:"M3 8V3h5m8 0h5v5M3 16v5h5m8 0h5v-5M8 8h8v8H8z",
  minus:"M5 12h14",
  expand:"M4 10V4h6m4 0h6v6M4 14v6h6m4 0h6v-6",
  collapse:"M10 4v6H4m10-6v6h6M4 14h6v6m4 0v-6h6",
};

export function diagramIcon(key) {
  if (key === "down") return arrowIcon();
  if (!Object.hasOwn(symbols,key)) return icon(key);
  return `<svg class="story-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${symbols[key]}"/></svg>`;
}

export const tint = person => /^#[a-f0-9]{6}$/i.test(person.color) ? person.color : "#bacb99";
export const title = person => person.name?.trim() || "ตัวละครไม่มีชื่อ";
const badge = person => `<span class="diagram-badge" style="--person:${tint(person)}">${emblem(person)}</span>`;
const role = person => html(person.role || person.group || "ยังไม่ระบุบทบาท");

export function nodeCard(person, point) {
  const id = html(person.id);
  const hint = html([title(person),person.role,person.group].filter(Boolean).join(" · "));
  return `<button type="button" class="graph-node" data-graph-node="${id}" data-character="${id}"
      aria-pressed="false" title="${hint}" style="--person:${tint(person)};left:${point.x}px;top:${point.y}px">
    ${badge(person)}<strong>${html(title(person))}</strong><small>${role(person)}</small>
  </button>`;
}

export function edgeMarkup(edge, people) {
  const direction = title(people.get(edge.from)) + " → " + title(people.get(edge.to));
  const caption = edge.label || edge.details || "";
  const hint = html([direction,edge.label,edge.details].filter(Boolean).join(" · "));
  return `<g data-edge-group="${html(edge.id)}" role="button" tabindex="0" aria-label="${hint}">
    <title>${hint}</title>
    <path class="graph-edge" marker-end="url(#edge-arrow)"/>
    <path class="graph-edge-flow" pathLength="1000"/>
    <path class="graph-edge-hit" data-edge-id="${html(edge.id)}"/>
    ${caption ? `<foreignObject width="162" height="42"><div class="diagram-label"><span>${html(caption.slice(0,80))}</span></div></foreignObject>` : ""}
  </g>`;
}

export function emptyBoard() {
  return `<div class="diagram-empty">
    <div>${["fox","moth","lotus"].map((mark,i) => badge({emblem:mark,color:["#ecae75","#76c9be","#bc9bea"][i]})).join("")}</div>
    <h2>เริ่มแผนผังตัวละคร</h2>
    <p>เพิ่มตัวละครอย่างน้อยสองคน แล้วเชื่อมความสัมพันธ์ของทั้งคู่</p>
    <button type="button" id="add-character-bottom">${icon("plus")}สร้างตัวละคร</button>
  </div>`;
}

export function resultRow(person) {
  return `<button type="button" data-find-person="${html(person.id)}">${badge(person)}
    <span>${html(title(person))}<small>${role(person)}</small></span></button>`;
}

export function personPanel(person, edges, people) {
  const links = edges.filter(edge => edge.from === person.id || edge.to === person.id);
  return `<header style="--person:${tint(person)}">
    <button type="button" id="diagram-dismiss" aria-label="ปิดข้อมูลตัวละคร">${icon("close")}</button>
    ${badge(person)}
    <div><strong>${html(title(person))}</strong><small>${html([person.role,person.group].filter(Boolean).join(" · "))}</small></div>
  </header>
  <div class="diagram-person-tools">
    <button type="button" data-view-profile>${icon("person")}เปิดประวัติ</button>
    <button type="button" data-edit-person>${icon("pen")}แก้ไข</button>
  </div>
  <div class="diagram-links-heading"><strong>ความสัมพันธ์ (${links.length})</strong>
    <button type="button" data-start-link title="เชื่อมจากตัวละครนี้" aria-label="เชื่อมจากตัวละครนี้">${icon("plus")}</button></div>
  ${links.map(edge => {
    const out = edge.from === person.id;
    const other = people.get(out ? edge.to : edge.from);
    return `<section class="diagram-link">
      <button type="button" data-find-person="${html(other.id)}">${badge(other)}${html(title(other))}${icon("next")}</button>
      <button type="button" data-edit-edge="${html(edge.id)}">
        <strong>${icon(out ? "next" : "back")}${html(edge.label || (out ? "ไปยัง" : "มาจาก") + " " + title(other))}</strong>
        ${edge.details ? `<span>${html(edge.details)}</span>` : ""}
      </button>
    </section>`;
  }).join("") || "<p>ยังไม่มีความสัมพันธ์ในแผนผังนี้</p>"}`;
}

export function relationshipRows(edges, people, query) {
  const rows = [];
  for (const edge of edges) {
    const from = people.get(edge.from), to = people.get(edge.to);
    if (query && ![from.name,from.role,to.name,to.role,edge.label,edge.details].some(
      value => value?.toLocaleLowerCase().includes(query))) continue;
    rows.push(`<button type="button" class="diagram-row" data-edit-edge="${html(edge.id)}">
      <span>${badge(from)}${html(title(from))}${icon("next")}${badge(to)}${html(title(to))}</span>
      <span><strong>${html(edge.label || "ความสัมพันธ์")}</strong>${edge.details ? `<span>${html(edge.details)}</span>` : ""}</span>
      ${icon("pen")}
    </button>`);
  }
  return rows.join("") || `<p>${query ? "ไม่พบความสัมพันธ์ที่ค้นหา" : "ยังไม่มีความสัมพันธ์ในมุมมองนี้"}</p>`;
}
