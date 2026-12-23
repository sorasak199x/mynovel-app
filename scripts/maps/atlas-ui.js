import { arrowIcon } from "../ui/dom.js";
import { refreshAllCustomSelects } from "../ui/selects.js";
import { stamp } from "./cartographer-brushes.js";

const paths = {
  layers: "m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5",
  pen: "m4 15 12-12 5 5L9 20l-6 1zM13 6l5 5",
  plus: "M5 12h14M12 5v14",
  minus: "M5 12h14",
  download: "M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",
  undo: "M9 5 3 11l6 6M3 11h11q7 0 7 8",
  redo: "m15 5 6 6-6 6M21 11H10q-7 0-7 8",
  expand: "M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5",
  panel: "M3 4h18v16H3zM15 4v16",
  grid: "M3 3h18v18H3zM9 3v18m6-18v18M3 9h18M3 15h18",
  label: "M3 3h9l10 10-9 9L3 12zM7 7h1v1H7z",
  search: "M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0m-2 6 5 5",
  locate: "M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M12 1v5m0 12v5M1 12h5m12 0h5M11 12h2",
  trash: "M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7",
  pin: "M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
};

export function iconSvg(id, path = paths[id]) {
  return `<svg aria-hidden="true" class="map-icon" viewBox="0 0 24 24"><path d="${path}"/></svg>`;
}

export function setupControls() {
  document.querySelectorAll("[data-icon]").forEach(el => {
    const id = el.dataset.icon;
    el.outerHTML = id === "left" ? arrowIcon(id) : iconSvg(id);
  });
  refreshAllCustomSelects();
}

export function thumbnail(canvas, index) {
  const g = canvas.getContext("2d");
  const size = canvas.width;
  g.clearRect(0, 0, size, size);
  stamp(g, index, size / 2, size / 2, size);
}

export function placeList(pins, symbols, query, select, add) {
  const list = document.createDocumentFragment();
  const term = query.trim().toLowerCase();
  for (const pin of pins) {
    const kind = symbols[pin.icon][1];
    if (term && ![pin.name, pin.faction, kind].some(s => s?.toLowerCase().includes(term))) continue;
    const row = document.createElement("button");
    row.className = "place";
    row.innerHTML = '<canvas width="88" height="88" aria-hidden="true"></canvas><span><strong></strong><small></small></span>' + arrowIcon("right");
    thumbnail(row.firstChild, pin.icon);
    row.querySelector("strong").textContent = pin.name;
    row.querySelector("small").textContent = [kind, pin.faction].filter(Boolean).join(" · ");
    row.title = pin.name;
    row.onclick = () => select(pin);
    list.append(row);
  }
  if (!list.childElementCount) {
    const empty = document.createElement("div");
    empty.className = "empty";
    if (pins.length) empty.textContent = "ไม่พบสถานที่ที่ค้นหา";
    else {
      empty.innerHTML = iconSvg("pin") + "<strong>ยังไม่มีสถานที่</strong><span>เลือกสัญลักษณ์แล้วแตะบนแผนที่</span><button>วางสถานที่แรก</button>";
      empty.querySelector("button").onclick = add;
    }
    list.append(empty);
  }
  return list;
}

// Pin sizes and click targets use CSS pixels, independent of world scale and display density.
const radiusFor = width => width < 550 ? 12 : 16;

export function nearestPin(pins, x, y, canvas, camera) {
  const scale = camera.scale * canvas.clientWidth / canvas.width;
  let limit = radiusFor(canvas.clientWidth) + 6;
  let best;
  for (const pin of pins) {
    const distance = Math.hypot(x - pin.x, y - pin.y) * scale;
    if (distance <= limit) {
      best = pin;
      limit = distance;
    }
  }
  return best;
}

export function drawMarkers(layer, canvas, camera, pins, selected, labels) {
  if (layer.width !== canvas.width) layer.width = canvas.width;
  if (layer.height !== canvas.height) layer.height = canvas.height;
  const g = layer.getContext("2d");
  const width = canvas.clientWidth, height = canvas.clientHeight;
  if (!width || !height) return;
  const sx = width / canvas.width, sy = height / canvas.height;
  const r = radiusFor(width);
  g.setTransform(1 / sx, 0, 0, 1 / sy, 0, 0);
  g.clearRect(0, 0, width, height);
  g.textAlign = "center";
  g.font = `600 ${r === 12 ? 11 : 13}px "Fable Noto Thai", system-ui`;
  const visible = [];
  let focus;
  for (const pin of pins) {
    const x = (pin.x * camera.scale + camera.x) * sx;
    const y = (pin.y * camera.scale + camera.y) * sy;
    if (x < -r || x > width + r || y < -r || y > height + r) continue;
    const item = { x, y, pin };
    if (pin.id === selected) focus = item;
    else visible.push(item);
  }
  if (focus) visible.push(focus);
  // Reserve label space for the selected place first, keeping nearby pins clickable.
  if (labels) {
    const taken = [];
    for (let i = visible.length - 1; i >= 0; i--) {
      const item = visible[i];
      const { x, y, pin } = item;
      const name = pin.name.length > 24 ? pin.name.slice(0, 23) + "…" : pin.name;
      const w = Math.min(g.measureText(name).width, r * 10) + 16;
      const left = Math.max(2, Math.min(width - w - 2, x - w / 2));
      const top = y + r + 28 > height ? y - r - 26 : y + r + 4;
      if (taken.some(b => left < b.right && left + w > b.left && Math.abs(top - b.top) < 24)) continue;
      taken.push({ left: left - 3, right: left + w + 3, top });
      g.fillStyle = item === focus ? "#ffeaac" : "rgba(19,41,41,.9)";
      g.beginPath();
      g.roundRect(left, top, w, 22, 6);
      g.fill();
      g.fillStyle = item === focus ? "#1f362c" : "#fff9e0";
      g.fillText(name, left + w / 2, top + 15, w - 15);
    }
  }
  for (const item of visible) {
    const { x, y, pin } = item;
    g.fillStyle = item === focus ? "#ffdc71" : "#fff2cc";
    g.shadowColor = "#0b282b";
    g.shadowBlur = 5;
    g.beginPath();
    g.arc(x, y, r + (item === focus ? 3 : 0), 0, Math.PI * 2);
    g.fill();
    g.shadowBlur = 0;
    stamp(g, pin.icon, x, y, 2 * r - 4);
  }
}
