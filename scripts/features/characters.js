import { showPage } from "../app/router.js";
import { data } from "../app/session.js";
import { colorFor, makeCharacterMap, palette, projectChapterOptions } from "../data/models.js";
import { sectionSaver } from "../data/save.js";
import { renderLibrary } from "./library.js";
import { requestDeleteConfirmation } from "../ui/dialogs.js";
import { $, arrowIcon, escapeHTML } from "../ui/dom.js";

const save = sectionSaver("characters");

let activeMapId = null;
let graphZoom = 0.72;
let graphPan = { x: 0, y: 0 };
let pendingCharacterFocusId = null;
let pendingCharacterRecordFocusId = null;
let graphPositions = {};
let graphDrag = null;
let graphEdgeDrag = null;
let graphEdgeDrawFrame = 0;
let graphPanDrag = null;
const graphTouchPointers = new Map();
let graphPinch = null;
let ignoreNextGraphClick = false;
let connectFromId = null;
let editingEdgeId = null;

export function openCharacterPage(page) {
  if (page === "characters") {
    if (pendingCharacterFocusId) $("#group-filter").value = "";
    renderCharacters();
    fitGraphToBoard();
    if (pendingCharacterFocusId) centerCharacterNode(pendingCharacterFocusId);
  }
  if (page === "character-info") {
    renderCharacterRecords();
    if (pendingCharacterRecordFocusId) {
      const target = $(`[data-character-record="${pendingCharacterRecordFocusId}"]`);
      if (target) {
        target.classList.add("is-map-target");
        const rect = target.getBoundingClientRect();
        const top = window.scrollY + rect.top - (window.innerHeight - rect.height) / 2;
        window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
        window.setTimeout(() => target.classList.remove("is-map-target"), 2200);
      }
      pendingCharacterRecordFocusId = null;
    }
  }
}

const addCharacter = () => openCharacter();

$("#add-character-record").addEventListener("click", addCharacter);

$("#add-character-bottom").addEventListener("click", addCharacter);

$("#add-character-record-bottom").addEventListener("click", addCharacter);

$("#character-record-list").addEventListener("input", event => {
  const input = event.target.closest("[data-character-record-id][data-character-field]");
  if (!input || !data) return;
  const person = data.characters.find(item => item.id === input.dataset.characterRecordId);
  if (!person) return;
  if (input.dataset.characterField === "custom-value") {
    const field = person.customFields.find(item => item.fieldId === input.dataset.customFieldId);
    if (!field) return;
    field.value = input.value;
    renderCharacterFieldSuggestions(input);
  } else if (input.dataset.characterField === "custom-label") {
    const definition = data.characterFieldDefinitions.find(
      item => item.id === input.dataset.customFieldDefinitionId
    );
    if (!definition) return;
    definition.label = input.value;
    document.querySelectorAll(`[data-custom-field-definition-id="${definition.id}"]`).forEach(labelInput => {
      if (labelInput !== input) labelInput.value = input.value;
    });
    document.querySelectorAll("[data-add-character-field]").forEach(select => {
      const option = [...select.options].find(item => item.value === definition.id);
      if (option) option.textContent = input.value;
    });
  } else {
    person[input.dataset.characterField] = input.value;
    if (input.dataset.characterField === "name") {
      const heading = input.closest(".character-record").querySelector(".character-record-name");
      heading.textContent = input.value || "ตัวละครไม่มีชื่อ";
    }
  }
  save();
});

$("#character-record-list").addEventListener("focusin", event => {
  const input = event.target.closest(".character-custom-value");
  if (input) renderCharacterFieldSuggestions(input);
});

$("#character-record-list").addEventListener("focusout", event => {
  const input = event.target.closest(".character-custom-value");
  if (input)
    window.setTimeout(
      () =>
        input
          .closest(".character-custom-entry")
          ?.querySelector(".character-value-suggestions")
          ?.classList.remove("open"),
      120
    );
  const sexControl = event.target.closest(".character-sex-control");
  if (sexControl)
    window.setTimeout(() => {
      if (sexControl.contains(document.activeElement)) return;
      sexControl.querySelector(".character-sex-options")?.classList.remove("open");
      sexControl.querySelector(".character-sex-toggle")?.setAttribute("aria-expanded", "false");
    }, 120);
});

$("#character-record-list").addEventListener("keydown", event => {
  const sexOption = event.target.closest(".character-sex-option");
  if (sexOption) {
    const options = [...sexOption.closest(".character-sex-options").querySelectorAll(".character-sex-option")];
    const index = options.indexOf(sexOption);
    if (event.key === "ArrowDown") {
      event.preventDefault();
      options[index + 1]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (index > 0) options[index - 1].focus();
      else sexOption.closest(".character-sex-control")?.querySelector("[data-character-field='sex']")?.focus();
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      sexOption.click();
    } else if (event.key === "Escape") {
      sexOption.closest(".character-sex-options")?.classList.remove("open");
      sexOption
        .closest(".character-sex-control")
        ?.querySelector(".character-sex-toggle")
        ?.setAttribute("aria-expanded", "false");
      sexOption.closest(".character-sex-control")?.querySelector("[data-character-field='sex']")?.focus();
    }
    return;
  }
  const sexInput = event.target.closest("[data-character-field='sex']");
  if (sexInput && event.key === "ArrowDown") {
    event.preventDefault();
    const control = sexInput.closest(".character-sex-control");
    control?.querySelector(".character-sex-options")?.classList.add("open");
    control?.querySelector(".character-sex-toggle")?.setAttribute("aria-expanded", "true");
    control?.querySelector(".character-sex-option")?.focus();
    return;
  }
  const suggestion = event.target.closest(".character-value-suggestion");
  if (suggestion) {
    const panel = suggestion.closest(".character-value-suggestions");
    const input = panel?.closest(".character-custom-entry")?.querySelector(".character-custom-value");
    const options = [...(panel?.querySelectorAll(".character-value-suggestion") || [])];
    const index = options.indexOf(suggestion);
    if (event.key === "ArrowDown") {
      event.preventDefault();
      options[index + 1]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (index > 0) options[index - 1].focus();
      else input?.focus();
    } else if (event.key === "Escape") {
      panel?.classList.remove("open");
      input?.focus();
    }
    return;
  }
  const input = event.target.closest(".character-custom-value");
  if (!input) return;
  const panel = input.closest(".character-custom-entry")?.querySelector(".character-value-suggestions");
  if (event.key === "ArrowDown" && panel?.classList.contains("open")) {
    event.preventDefault();
    panel.querySelector(".character-value-suggestion")?.focus();
  } else if (event.key === "Escape" && panel?.classList.contains("open")) {
    panel.classList.remove("open");
  }
});

$("#character-record-list").addEventListener("mousedown", event => {
  if (event.target.closest(".character-value-suggestion")) event.preventDefault();
  if (event.target.closest(".character-sex-option")) event.preventDefault();
});

$("#character-record-list").addEventListener("change", event => {
  const appearanceSelect = event.target.closest('[data-character-field="firstAppearanceChapterId"]');
  if (appearanceSelect && data) {
    const person = data.characters.find(item => item.id === appearanceSelect.dataset.characterRecordId);
    if (!person) return;
    const chapter = projectChapterOptions().find(item => item.id === appearanceSelect.value);
    person.firstAppearanceChapterId = chapter?.id || "";
    if (chapter) person.firstAppearance = chapter.title || `ตอนที่ ${projectChapterOptions().indexOf(chapter) + 1}`;
    else if (appearanceSelect.value === "") person.firstAppearance = "";
    save();
    return;
  }
  const select = event.target.closest("[data-add-character-field]");
  if (!select || !data || !select.value) return;
  if (select.value === "__create__") {
    const characterId = select.dataset.addCharacterField;
    select.value = "";
    openCharacterFieldDialog(characterId);
    return;
  }
  const person = data.characters.find(item => item.id === select.dataset.addCharacterField);
  const definition = data.characterFieldDefinitions.find(item => item.id === select.value);
  if (!person || !definition) return;
  if (!person.customFields.some(item => item.fieldId === definition.id)) {
    person.customFields.push({ fieldId: definition.id, value: "" });
    save();
  }
  renderCharacterRecords();
  $(`[data-custom-field-id="${definition.id}"][data-character-record-id="${person.id}"]`)?.focus();
});

$("#character-record-list").addEventListener("click", event => {
  const sexToggle = event.target.closest("[data-toggle-character-sex]");
  if (sexToggle) {
    const control = sexToggle.closest(".character-sex-control");
    const options = control?.querySelector(".character-sex-options");
    const isOpen = options?.classList.toggle("open") || false;
    sexToggle.setAttribute("aria-expanded", String(isOpen));
    return;
  }
  const sexOption = event.target.closest("[data-character-sex-option]");
  if (sexOption) {
    const control = sexOption.closest(".character-sex-control");
    const input = control?.querySelector("[data-character-field='sex']");
    const person = data?.characters.find(item => item.id === input?.dataset.characterRecordId);
    if (!input || !person) return;
    if (sexOption.dataset.characterSexOption === "กำหนดเอง") {
      input.value = "";
      input.placeholder = "กรอกเพศที่ต้องการ";
      person.sex = "";
      save();
      control.querySelector(".character-sex-options").classList.remove("open");
      control.querySelector(".character-sex-toggle").setAttribute("aria-expanded", "false");
      input.focus();
    } else {
      input.placeholder = "เลือกหรือพิมพ์เพศ";
      input.value = sexOption.dataset.characterSexOption;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      control.querySelector(".character-sex-options").classList.remove("open");
      control.querySelector(".character-sex-toggle").setAttribute("aria-expanded", "false");
      input.focus();
    }
    return;
  }
  const suggestion = event.target.closest(".character-value-suggestion");
  if (suggestion) {
    const entry = suggestion.closest(".character-custom-entry");
    const input = entry?.querySelector(".character-custom-value");
    if (input) {
      input.value = suggestion.dataset.suggestionValue;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.focus();
      entry.querySelector(".character-value-suggestions")?.classList.remove("open");
    }
    return;
  }
  const focusButton = event.target.closest("[data-focus-character]");
  if (focusButton) {
    pendingCharacterFocusId = focusButton.dataset.focusCharacter;
    showPage("characters");
    return;
  }
  const deleteRecord = event.target.closest("[data-delete-character-record]");
  if (deleteRecord && data) {
    const person = data.characters.find(item => item.id === deleteRecord.dataset.deleteCharacterRecord);
    if (!person) return;
    const dialog = $("#delete-character-record-dialog");
    dialog.dataset.characterId = person.id;
    $("#delete-character-record-message").textContent =
      `ยืนยันลบ “${person.name || "ตัวละครไม่มีชื่อ"}” หรือไม่? ข้อมูลตัวละครและความสัมพันธ์ในแผนผังจะถูกลบถาวร`;
    dialog.showModal();
    return;
  }
  const removeButton = event.target.closest("[data-remove-character-field]");
  if (removeButton && data) {
    const person = data.characters.find(item => item.id === removeButton.dataset.characterId);
    const definition = data.characterFieldDefinitions.find(
      item => item.id === removeButton.dataset.removeCharacterField
    );
    const field = person?.customFields.find(item => item.fieldId === removeButton.dataset.removeCharacterField);
    if (!person || !field) return;
    requestDeleteConfirmation(
      `นำหัวข้อ “${definition?.label || "ข้อมูลเพิ่มเติม"}” และค่าของหัวข้อนี้ออกจากตัวละคร “${person.name || "ตัวละครไม่มีชื่อ"}” หรือไม่?`,
      () => {
        person.customFields = person.customFields.filter(
          item => item.fieldId !== removeButton.dataset.removeCharacterField
        );
        pruneCharacterFieldDefinitions();
        save();
        renderCharacterRecords();
      },
      "นำหัวข้อออกจากตัวละคร?",
      "นำหัวข้อออก"
    );
  }
});

const characterFieldDialog = $("#character-field-dialog");
const closeCharacterFieldDialog = () => characterFieldDialog.close();

$("#close-character-field-dialog").addEventListener("click", closeCharacterFieldDialog);

$("#cancel-character-field-dialog").addEventListener("click", closeCharacterFieldDialog);

$("#character-field-form").addEventListener("submit", event => {
  event.preventDefault();
  if (!data) return;
  const person = data.characters.find(item => item.id === characterFieldDialog.dataset.characterId);
  const label = $("#new-character-field-name").value.trim();
  if (!person || !label) return;
  let definition = data.characterFieldDefinitions.find(
    item => item.label.toLocaleLowerCase() === label.toLocaleLowerCase()
  );
  if (!definition) {
    definition = { id: `character-field-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, label };
    data.characterFieldDefinitions.push(definition);
  }
  if (!person.customFields.some(item => item.fieldId === definition.id))
    person.customFields.push({ fieldId: definition.id, value: "" });
  save();
  closeCharacterFieldDialog();
  renderCharacterRecords();
  $(`[data-custom-field-id="${definition.id}"][data-character-record-id="${person.id}"]`)?.focus();
});

function nodeCard(person, index, extraClass = "") {
  const color = person.color || colorFor(index);
  return `<button type="button" class="${extraClass}" data-character="${escapeHTML(person.id)}" style="--node-color:${escapeHTML(color)}">
        <span class="node-top"><span class="node-avatar" style="background:${escapeHTML(color)}">${escapeHTML((person.name || "?").slice(0, 1))}</span><span class="node-name">${escapeHTML(person.name)}</span></span>
        <span class="node-role">${escapeHTML(person.role || "ยังไม่ระบุบทบาท")}</span>
        ${person.group ? `<span class="node-group">${escapeHTML(person.group)}</span>` : ""}
      </button>`;
}

function currentCharacterMap() {
  return data?.characterMaps.find(map => map.id === activeMapId) || data?.characterMaps[0] || null;
}

function graphLayout() {
  const width = 1080,
    height = 700,
    result = {},
    people = data.characters;
  const levels = [];
  const visited = new Set();
  const placeBranch = (person, depth) => {
    if (visited.has(person.id)) return;
    visited.add(person.id);
    (levels[depth] ||= []).push(person);
    data.characters
      .filter(child => currentCharacterMap().edges.some(edge => edge.from === person.id && edge.to === child.id))
      .forEach(child => placeBranch(child, depth + 1));
  };
  const map = currentCharacterMap();
  const targets = new Set(map.edges.map(edge => edge.to));
  const roots = people.filter(person => !targets.has(person.id));
  (roots.length ? roots : people).forEach(root => placeBranch(root, 0));
  people.filter(person => !visited.has(person.id)).forEach(person => placeBranch(person, 0));
  levels.forEach((level, depth) =>
    level.forEach((person, index) => {
      const saved = map.positions[person.id];
      result[person.id] =
        saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)
          ? { x: (saved.x / 100) * width, y: (saved.y / 100) * height }
          : { x: (width * (index + 1)) / (level.length + 1), y: 105 + depth * 145 };
    })
  );
  return result;
}

function visibleCharacters() {
  const group = $("#group-filter").value;
  return data.characters.filter(person => !group || person.group === group);
}

function graphEdgeControl(edge, from, to) {
  if (edge.curve && Number.isFinite(edge.curve.x) && Number.isFinite(edge.curve.y)) {
    return { x: (edge.curve.x / 100) * 1080, y: (edge.curve.y / 100) * 700 };
  }
  return { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
}

function graphClientPoint(event) {
  const svg = $("#graph-lines");
  const matrix = svg?.getScreenCTM();
  if (!svg || !matrix) return null;
  const point = svg.createSVGPoint();
  point.x = event.clientX;
  point.y = event.clientY;
  const local = point.matrixTransform(matrix.inverse());
  return { x: local.x, y: local.y };
}

function graphVisibleBounds(paddingX = 0, paddingY = 0) {
  const board = $("#character-board");
  const width = board?.clientWidth || 0,
    height = board?.clientHeight || 0;
  return {
    minX: (paddingX - graphPan.x) / graphZoom,
    maxX: (width - paddingX - graphPan.x) / graphZoom,
    minY: (paddingY - graphPan.y) / graphZoom,
    maxY: (height - paddingY - graphPan.y) / graphZoom,
  };
}

function graphEdgeCurveInfluence(from, control, to, point) {
  let closestT = 0.5;
  let closestDistance = Infinity;
  for (let index = 0; index <= 100; index++) {
    const t = index / 100,
      complement = 1 - t;
    const x = complement * complement * from.x + 2 * complement * t * control.x + t * t * to.x;
    const y = complement * complement * from.y + 2 * complement * t * control.y + t * t * to.y;
    const distance = (x - point.x) ** 2 + (y - point.y) ** 2;
    if (distance < closestDistance) {
      closestDistance = distance;
      closestT = t;
    }
  }
  return 2 * Math.max(0.05, Math.min(0.95, closestT)) * (1 - Math.max(0.05, Math.min(0.95, closestT)));
}

function scheduleGraphEdgeDraw() {
  if (graphEdgeDrawFrame) return;
  graphEdgeDrawFrame = requestAnimationFrame(() => {
    graphEdgeDrawFrame = 0;
    drawGraphEdges(visibleCharacters());
  });
}

function drawGraphEdges(visible) {
  if (graphEdgeDrawFrame) {
    cancelAnimationFrame(graphEdgeDrawFrame);
    graphEdgeDrawFrame = 0;
  }
  const map = currentCharacterMap();
  if (!map) return;
  const allowed = new Set(visible.map(person => person.id));
  const lines = map.edges
    .filter(
      edge =>
        allowed.has(edge.from) && allowed.has(edge.to) && graphPositions[edge.from] && graphPositions[edge.to]
    )
    .map((edge, index) => {
      const from = graphPositions[edge.from],
        to = graphPositions[edge.to];
      const dx = to.x - from.x,
        dy = to.y - from.y,
        length = Math.hypot(dx, dy) || 1;
      const ux = dx / length,
        uy = dy / length;
      const sourceOffset = Math.min(
        82 / Math.max(Math.abs(ux), 0.0001),
        40 / Math.max(Math.abs(uy), 0.0001),
        length * 0.35
      );
      const targetOffset = Math.min(
        82 / Math.max(Math.abs(ux), 0.0001),
        40 / Math.max(Math.abs(uy), 0.0001),
        length * 0.35
      );
      const x1 = from.x + ux * sourceOffset,
        y1 = from.y + uy * sourceOffset;
      const x2 = to.x - ux * targetOffset,
        y2 = to.y - uy * targetOffset;
      const control = graphEdgeControl(edge, { x: x1, y: y1 }, { x: x2, y: y2 });
      const hasDetails = Boolean(edge.details?.trim());
      const fullDescription = edge.details.trim();
      const curvePath = `M ${x1} ${y1} Q ${control.x} ${control.y} ${x2} ${y2}`;
      const labelId = `graph-edge-label-${index}`;
      const midpointAngle = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
      const tangentLength = Math.hypot(x2 - x1, y2 - y1) || 1;
      let normalX = -(y2 - y1) / tangentLength;
      let normalY = (x2 - x1) / tangentLength;
      if (normalY > 0) {
        normalX = -normalX;
        normalY = -normalY;
      }
      const labelOffset = 18;
      const labelStart = { x: x1 + normalX * labelOffset, y: y1 + normalY * labelOffset };
      const labelControl = { x: control.x + normalX * labelOffset, y: control.y + normalY * labelOffset };
      const labelEnd = { x: x2 + normalX * labelOffset, y: y2 + normalY * labelOffset };
      const labelPath =
        midpointAngle > 90 || midpointAngle < -90
          ? `M ${labelEnd.x} ${labelEnd.y} Q ${labelControl.x} ${labelControl.y} ${labelStart.x} ${labelStart.y}`
          : `M ${labelStart.x} ${labelStart.y} Q ${labelControl.x} ${labelControl.y} ${labelEnd.x} ${labelEnd.y}`;
      return `<g data-edge-group="${escapeHTML(edge.id)}">
          <path class="graph-edge" d="${curvePath}" marker-end="url(#edge-arrow)" />
          <path class="graph-edge-flow" pathLength="1000" d="${curvePath}" />
          <path class="graph-edge-hit" data-edge-id="${escapeHTML(edge.id)}" d="${curvePath}" />
          ${
            hasDetails
              ? `<g class="graph-edge-annotation" aria-label="${escapeHTML(fullDescription)}">
            <path id="${labelId}" d="${labelPath}" fill="none" />
            <text><textPath href="#${labelId}" startOffset="50%">${escapeHTML(fullDescription)}</textPath></text>
          </g>`
              : ""
          }
        </g>`;
    })
    .join("");
  const svg = $("#graph-lines");
  if (svg) {
    svg.replaceChildren();
    if (lines) svg.insertAdjacentHTML("beforeend", lines);
  }
}

function updateGraphTransform() {
  const world = $("#graph-world");
  if (world) world.style.transform = `translate(${graphPan.x}px,${graphPan.y}px) scale(${graphZoom})`;
  const label = $("#zoom-level");
  if (label) label.textContent = `${Math.round(graphZoom * 100)}%`;
}

function fitGraphToBoard() {
  const board = $("#character-board");
  const map = currentCharacterMap();
  const visible = visibleCharacters();
  if (!board || !map || !visible.length) return;
  const visibleIds = new Set(visible.map(person => person.id));
  const points = [];
  visible.forEach(person => {
    const position = graphPositions[person.id];
    if (position)
      points.push({ x: position.x - 82, y: position.y - 40 }, { x: position.x + 82, y: position.y + 40 });
  });
  map.edges.forEach(edge => {
    if (!visibleIds.has(edge.from) || !visibleIds.has(edge.to)) return;
    const from = graphPositions[edge.from],
      to = graphPositions[edge.to];
    if (!from || !to) return;
    const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
    const ux = (to.x - from.x) / length,
      uy = (to.y - from.y) / length;
    const offset = Math.min(
      82 / Math.max(Math.abs(ux), 0.0001),
      40 / Math.max(Math.abs(uy), 0.0001),
      length * 0.35
    );
    const edgeFrom = { x: from.x + ux * offset, y: from.y + uy * offset };
    const edgeTo = { x: to.x - ux * offset, y: to.y - uy * offset };
    const control = graphEdgeControl(edge, edgeFrom, edgeTo);
    for (let index = 0; index <= 20; index++) {
      const t = index / 20,
        complement = 1 - t;
      points.push({
        x: complement * complement * edgeFrom.x + 2 * complement * t * control.x + t * t * edgeTo.x,
        y: complement * complement * edgeFrom.y + 2 * complement * t * control.y + t * t * edgeTo.y,
      });
    }
  });
  if (!points.length) return;
  const padding = 30;
  const minX = Math.min(...points.map(point => point.x)) - padding;
  const maxX = Math.max(...points.map(point => point.x)) + padding;
  const minY = Math.min(...points.map(point => point.y)) - padding;
  const maxY = Math.max(...points.map(point => point.y)) + padding;
  const boardWidth = board.clientWidth,
    boardHeight = board.clientHeight;
  graphZoom = Math.min(2.2, (boardWidth - 24) / (maxX - minX), (boardHeight - 24) / (maxY - minY));
  graphPan = {
    x: (boardWidth - (minX + maxX) * graphZoom) / 2,
    y: (boardHeight - (minY + maxY) * graphZoom) / 2,
  };
  updateGraphTransform();
}

function renderCharacters() {
  if (!data) return;
  if (!data.characterMaps.length) data.characterMaps.push(makeCharacterMap());
  if (!data.characterMaps.some(map => map.id === activeMapId)) activeMapId = data.characterMaps[0].id;
  const map = currentCharacterMap();
  $("#diagram-select").innerHTML = data.characterMaps
    .map(
      (item, index) =>
        `<option value="${escapeHTML(item.id)}">${escapeHTML(item.name || `แผนผัง ${index + 1}`)}</option>`
    )
    .join("");
  $("#diagram-select").value = map.id;
  $("#diagram-details").textContent = map.description || "ยังไม่มีรายละเอียดแผนผัง";
  $("#edit-diagram").disabled = !map;
  $("#delete-diagram").disabled = data.characterMaps.length <= 1;
  const groups = [...new Set(data.characters.map(person => person.group).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, "th")
  );
  const filter = $("#group-filter"),
    selectedGroup = filter.value;
  filter.innerHTML = `<option value="">ทุกกลุ่ม</option>${groups.map(group => `<option value="${escapeHTML(group)}">${escapeHTML(group)}</option>`).join("")}`;
  filter.value = groups.includes(selectedGroup) ? selectedGroup : "";
  $("#group-legend").innerHTML = groups
    .map(group => {
      const person = data.characters.find(item => item.group === group);
      return `<span class="group-chip"><span class="group-swatch" style="background:${escapeHTML(person.color || "#c4d2a0")}"></span>${escapeHTML(group)}</span>`;
    })
    .join("");
  const visible = visibleCharacters();
  graphPositions = graphLayout();
  $("#character-count").textContent =
    `${visible.length} / ${data.characters.length} ตัวละคร · ${map.edges.length} ความสัมพันธ์`;
  $("#character-board").innerHTML = `<div class="graph-world" id="graph-world">
        <svg class="graph-lines" id="graph-lines" viewBox="0 0 1080 700" aria-label="เส้นความสัมพันธ์">
          <defs><marker id="edge-arrow" markerWidth="10" markerHeight="8" refX="9" refY="4" orient="auto" markerUnits="strokeWidth"><path d="M0,0 L10,4 L0,8 z" fill="#a4b18f"></path></marker></defs>
        </svg>
        ${visible
          .map(person => {
            const position = graphPositions[person.id];
            return `<div class="graph-node" data-graph-node="${escapeHTML(person.id)}" style="left:${(position.x / 1080) * 100}%;top:${(position.y / 700) * 100}%">${nodeCard(person, data.characters.indexOf(person), "tree-node")}</div>`;
          })
          .join("")}
      </div>
      <div class="zoom-controls"><button type="button" id="zoom-out" aria-label="ซูมออก">−</button><span class="zoom-level" id="zoom-level"></span><button type="button" id="zoom-in" aria-label="ซูมเข้า">＋</button><button type="button" id="zoom-reset">พอดี</button></div>
      <div class="graph-hint">ลากเส้นเพื่อดัดโค้ง · ลากพื้นหลังเพื่อเลื่อน</div>`;
  updateGraphTransform();
  drawGraphEdges(visible);
}

function characterFieldValues(fieldId) {
  return [
    ...new Set(
      data.characters.flatMap(person =>
        person.customFields
          .filter(field => field.fieldId === fieldId)
          .map(field => field.value.trim())
          .filter(Boolean)
      )
    ),
  ];
}

function renderCharacterFieldSuggestions(input) {
  if (!input) return;
  const fieldId = input.dataset.customFieldId;
  const panel = input.closest(".character-custom-entry")?.querySelector(".character-value-suggestions");
  if (!panel || !data) return;
  const query = input.value.trim().toLocaleLowerCase();
  const values = characterFieldValues(fieldId).filter(value => value.toLocaleLowerCase().includes(query));
  panel.innerHTML = values
    .map(
      value =>
        `<button type="button" class="character-value-suggestion" data-suggestion-value="${escapeHTML(value)}">${escapeHTML(value)}</button>`
    )
    .join("");
  panel.classList.toggle("open", values.length > 0 && document.activeElement === input);
}

function openCharacterFieldDialog(characterId) {
  const dialog = $("#character-field-dialog");
  dialog.dataset.characterId = characterId;
  $("#character-field-form").reset();
  dialog.showModal();
  $("#new-character-field-name").focus();
}

function centerCharacterNode(characterId) {
  const target = [...$("#character-board").querySelectorAll("[data-graph-node]")].find(
    node => node.dataset.graphNode === characterId
  );
  const board = $("#character-board");
  if (!target) {
    pendingCharacterFocusId = null;
    return;
  }
  const position = graphPositions[characterId];
  if (!position) {
    pendingCharacterFocusId = null;
    return;
  }
  const boardTop = board.getBoundingClientRect().top + window.scrollY;
  window.scrollTo({
    top: Math.max(0, boardTop - (window.innerHeight - board.clientHeight) / 2),
    behavior: "auto",
  });
  const boardRect = board.getBoundingClientRect();
  graphZoom = 1.5;
  graphPan.x = window.innerWidth / 2 - boardRect.left - position.x * graphZoom;
  graphPan.y = window.innerHeight / 2 - boardRect.top - position.y * graphZoom;
  updateGraphTransform();
  target.classList.add("is-map-target");
  const centeredBoardTop = window.scrollY + boardRect.top - (window.innerHeight - boardRect.height) / 2;
  window.scrollTo({ top: Math.max(0, centeredBoardTop), behavior: "smooth" });
  window.setTimeout(() => target.classList.remove("is-map-target"), 2200);
  pendingCharacterFocusId = null;
}

function pruneCharacterFieldDefinitions() {
  if (!data) return;
  const used = new Set(data.characters.flatMap(person => person.customFields.map(field => field.fieldId)));
  data.characterFieldDefinitions = data.characterFieldDefinitions.filter(definition => used.has(definition.id));
}

function deleteCharacterById(id) {
  if (!data || !data.characters.some(person => person.id === id)) return;
  data.characters = data.characters.filter(person => person.id !== id);
  pruneCharacterFieldDefinitions();
  data.characterMaps.forEach(map => {
    map.edges = map.edges.filter(edge => edge.from !== id && edge.to !== id);
    delete map.positions[id];
  });
  save();
  renderCharacters();
  renderCharacterRecords();
  renderLibrary();
}

const deleteCharacterRecordDialog = $("#delete-character-record-dialog");
const closeDeleteCharacterRecordDialog = () => deleteCharacterRecordDialog.close();

$("#close-delete-character-record-dialog").addEventListener("click", closeDeleteCharacterRecordDialog);

$("#cancel-delete-character-record").addEventListener("click", closeDeleteCharacterRecordDialog);

$("#confirm-delete-character-record").addEventListener("click", () => {
  const id = deleteCharacterRecordDialog.dataset.characterId;
  if (data) deleteCharacterById(id);
  closeDeleteCharacterRecordDialog();
});

function renderCharacterRecords() {
  if (!data) return;
  const container = $("#character-record-list");
  container.innerHTML = data.characters.length
    ? data.characters
        .map(
          person => `
        <article class="character-record" data-character-record="${escapeHTML(person.id)}">
          <div class="character-record-heading">
            <div class="character-record-name">${escapeHTML(person.name || "ตัวละครไม่มีชื่อ")}</div>
            <div class="character-record-actions">
              <button type="button" class="button" data-focus-character="${escapeHTML(person.id)}">เปิดในแผนผัง&nbsp; ${arrowIcon("up-right")}</button>
              <button type="button" class="button character-record-delete" data-delete-character-record="${escapeHTML(person.id)}">ลบตัวละคร</button>
            </div>
          </div>
          <div class="character-record-fields">
            <div class="character-record-identity-fields">
              <div class="field character-record-name-field"><label>ชื่อ</label><input data-character-record-id="${escapeHTML(person.id)}" data-character-field="name" maxlength="50" value="${escapeHTML(person.name || "")}" placeholder="ชื่อตัวละคร"></div>
              <div class="field character-record-sex-field"><label for="character-sex-${escapeHTML(person.id)}">เพศ</label>
                <div class="character-sex-control">
                  <input id="character-sex-${escapeHTML(person.id)}" data-character-record-id="${escapeHTML(person.id)}" data-character-field="sex" aria-label="เลือกหรือกรอกเพศของ ${escapeHTML(person.name || "ตัวละคร")}" maxlength="50" placeholder="เลือกหรือพิมพ์เพศ" value="${escapeHTML(person.sex || "")}">
                  <button type="button" class="character-sex-toggle" data-toggle-character-sex="${escapeHTML(person.id)}" aria-label="เลือกเพศ" aria-expanded="false">${arrowIcon()}</button>
                  <div class="character-sex-options" role="listbox" aria-label="ตัวเลือกเพศ">
                    <button type="button" role="option" class="character-sex-option" data-character-sex-option="ชาย">ชาย</button>
                    <button type="button" role="option" class="character-sex-option" data-character-sex-option="หญิง">หญิง</button>
                    <button type="button" role="option" class="character-sex-option" data-character-sex-option="กำหนดเอง">กำหนดเอง</button>
                  </div>
                </div>
              </div>
              <div class="field character-record-first-appearance-field"><label>ตอนที่ปรากฏตัวครั้งแรก</label><div class="first-appearance-control">
              <select class="first-appearance-select" data-character-record-id="${escapeHTML(person.id)}" data-character-field="firstAppearanceChapterId" aria-label="เลือกตอนที่ ${escapeHTML(person.name || "ตัวละคร")} ปรากฏตัวครั้งแรก">
                <option value="" ${!person.firstAppearanceChapterId && !person.firstAppearance ? "selected" : ""}>ยังไม่ได้เลือกตอน</option>
                ${person.firstAppearance && !projectChapterOptions().some(chapter => chapter.id === person.firstAppearanceChapterId) ? `<option value="__legacy__" selected>${escapeHTML(person.firstAppearance)}</option>` : ""}
                ${projectChapterOptions()
                  .map(
                    (chapter, index) =>
                      `<option value="${escapeHTML(chapter.id)}" ${chapter.id === person.firstAppearanceChapterId ? "selected" : ""}>${escapeHTML(chapter.title || `ตอนที่ ${index + 1}`)}</option>`
                  )
                  .join("")}
              </select>
              </div></div>
            </div>
            <section class="character-custom-section" aria-label="ข้อมูลเพิ่มเติม">
              <div class="character-custom-heading"><strong>ข้อมูลเพิ่มเติม</strong></div>
              <div class="character-custom-fields">
                ${(person.customFields || [])
                  .map(field => {
                    const definition = data.characterFieldDefinitions.find(item => item.id === field.fieldId);
                    if (!definition) return "";
                    return `<div class="character-custom-row" data-character-custom-row="${escapeHTML(field.fieldId)}">
                    <input type="text" class="character-custom-label" data-character-record-id="${escapeHTML(person.id)}" data-custom-field-id="${escapeHTML(field.fieldId)}" data-custom-field-definition-id="${escapeHTML(definition.id)}" data-character-field="custom-label" aria-label="แก้ไขหัวข้อ ${escapeHTML(definition.label)}" value="${escapeHTML(definition.label)}">
                    <div class="character-custom-entry" data-character-custom-entry="${escapeHTML(field.fieldId)}">
                      <input type="text" class="character-custom-value" data-character-record-id="${escapeHTML(person.id)}" data-custom-field-id="${escapeHTML(field.fieldId)}" data-character-field="custom-value" aria-label="${escapeHTML(definition.label)}" placeholder="กรอกข้อมูล" autocomplete="off" value="${escapeHTML(field.value || "")}">
                      <div class="character-value-suggestions" role="listbox" aria-label="ค่าที่เคยกรอก"></div>
                    </div>
                    <button type="button" class="character-custom-remove" data-remove-character-field="${escapeHTML(field.fieldId)}" data-character-id="${escapeHTML(person.id)}" aria-label="นำหัวข้อนี้ออกจากตัวละคร">×</button>
                  </div>`;
                  })
                  .join("")}
              </div>
              <div class="character-custom-add">
                <select class="character-custom-select" data-add-character-field="${escapeHTML(person.id)}" aria-label="เลือกหัวข้อข้อมูลเพิ่มเติม">
                  <option value="">หัวข้อเพิ่มเติม</option>
                  <option value="__create__">＋ สร้างหัวข้อใหม่…</option>
                  ${data.characterFieldDefinitions
                    .filter(
                      definition => !(person.customFields || []).some(field => field.fieldId === definition.id)
                    )
                    .map(
                      definition =>
                        `<option value="${escapeHTML(definition.id)}">${escapeHTML(definition.label)}</option>`
                    )
                    .join("")}
                </select>
              </div>
            </section>
          </div>
        </article>`
        )
        .join("")
    : `<div class="character-record-empty">ยังไม่มีข้อมูลตัวละคร · เพิ่มตัวละครเพื่อเริ่มบันทึกข้อมูลได้เลย</div>`;
}

$("#group-filter").addEventListener("change", () => {
  renderCharacters();
  fitGraphToBoard();
});

$("#diagram-select").addEventListener("change", event => {
  activeMapId = event.target.value;
  connectFromId = null;
  $("#connect-characters").classList.remove("active");
  renderCharacters();
  fitGraphToBoard();
});

$("#character-board").addEventListener("pointerdown", event => {
  if (event.pointerType === "touch" && data) {
    graphTouchPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (graphPinch) return;
    if (graphTouchPointers.size === 2) {
      event.preventDefault();
      if (graphEdgeDrag) {
        const edge = currentCharacterMap()?.edges.find(item => item.id === graphEdgeDrag.id);
        if (edge) edge.curve = graphEdgeDrag.originalCurve;
        drawGraphEdges(visibleCharacters());
      }
      if (graphDrag) {
        [...$("#character-board").querySelectorAll("[data-graph-node]")]
          .find(item => item.dataset.graphNode === graphDrag.id)
          ?.classList.remove("dragging");
      }
      graphEdgeDrag = null;
      graphDrag = null;
      graphPanDrag = null;
      const [first, second] = [...graphTouchPointers.values()];
      const rect = $("#character-board").getBoundingClientRect();
      const centerX = (first.x + second.x) / 2 - rect.left;
      const centerY = (first.y + second.y) / 2 - rect.top;
      graphPinch = {
        pointerIds: [...graphTouchPointers.keys()],
        startDistance: Math.max(1, Math.hypot(second.x - first.x, second.y - first.y)),
        startZoom: graphZoom,
        worldX: (centerX - graphPan.x) / graphZoom,
        worldY: (centerY - graphPan.y) / graphZoom,
      };
      return;
    }
  }
  const node = event.target.closest("[data-graph-node]");
  if (!data || connectFromId) return;
  const edgePath = event.target.closest(".graph-edge-hit");
  if (edgePath) {
    const map = currentCharacterMap();
    const edge = map?.edges.find(item => item.id === edgePath.dataset.edgeId);
    const point = graphClientPoint(event);
    if (!edge || !point) return;
    const endpoints = [graphPositions[edge.from], graphPositions[edge.to]];
    if (endpoints.some(item => !item)) return;
    const length = Math.hypot(endpoints[1].x - endpoints[0].x, endpoints[1].y - endpoints[0].y) || 1;
    const ux = (endpoints[1].x - endpoints[0].x) / length;
    const uy = (endpoints[1].y - endpoints[0].y) / length;
    const offset = Math.min(
      82 / Math.max(Math.abs(ux), 0.0001),
      40 / Math.max(Math.abs(uy), 0.0001),
      length * 0.35
    );
    const from = { x: endpoints[0].x + ux * offset, y: endpoints[0].y + uy * offset };
    const to = { x: endpoints[1].x - ux * offset, y: endpoints[1].y - uy * offset };
    const control = graphEdgeControl(edge, from, to);
    const influence = graphEdgeCurveInfluence(from, control, to, point);
    event.preventDefault();
    graphEdgeDrag = {
      id: edge.id,
      mode: "edge",
      startX: event.clientX,
      startY: event.clientY,
      pointerX: point.x,
      pointerY: point.y,
      x: control.x,
      y: control.y,
      influence,
      originalCurve: edge.curve ? { ...edge.curve } : null,
      moved: false,
    };
    return;
  }
  if (!node) {
    if (event.target.closest("[data-edge-id]")) return;
    event.preventDefault();
    graphPanDrag = { x: event.clientX, y: event.clientY, panX: graphPan.x, panY: graphPan.y, moved: false };
    return;
  }
  const point = graphPositions[node.dataset.graphNode];
  graphDrag = {
    id: node.dataset.graphNode,
    startX: event.clientX,
    startY: event.clientY,
    x: point.x,
    y: point.y,
    moved: false,
  };
});

window.addEventListener("pointermove", event => {
  if (graphPinch && graphPinch.pointerIds.includes(event.pointerId)) {
    graphTouchPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const [firstId, secondId] = graphPinch.pointerIds;
    const first = graphTouchPointers.get(firstId),
      second = graphTouchPointers.get(secondId);
    if (!first || !second) return;
    const rect = $("#character-board").getBoundingClientRect();
    const centerX = (first.x + second.x) / 2 - rect.left;
    const centerY = (first.y + second.y) / 2 - rect.top;
    graphZoom = Math.max(
      0.35,
      Math.min(
        2.2,
        (graphPinch.startZoom * Math.hypot(second.x - first.x, second.y - first.y)) / graphPinch.startDistance
      )
    );
    graphPan = { x: centerX - graphPinch.worldX * graphZoom, y: centerY - graphPinch.worldY * graphZoom };
    event.preventDefault();
    updateGraphTransform();
    return;
  }
  if (graphTouchPointers.has(event.pointerId))
    graphTouchPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (graphEdgeDrag) {
    if (
      !graphEdgeDrag.moved &&
      Math.hypot(event.clientX - graphEdgeDrag.startX, event.clientY - graphEdgeDrag.startY) < 3
    )
      return;
    if (!data) {
      graphEdgeDrag = null;
      return;
    }
    graphEdgeDrag.moved = true;
    event.preventDefault();
    const point = graphClientPoint(event);
    if (!point) return;
    const bounds = graphVisibleBounds(8, 8);
    const x = Math.max(
      bounds.minX,
      Math.min(bounds.maxX, graphEdgeDrag.x + (point.x - graphEdgeDrag.pointerX) / graphEdgeDrag.influence)
    );
    const y = Math.max(
      bounds.minY,
      Math.min(bounds.maxY, graphEdgeDrag.y + (point.y - graphEdgeDrag.pointerY) / graphEdgeDrag.influence)
    );
    const edge = currentCharacterMap()?.edges.find(item => item.id === graphEdgeDrag.id);
    if (edge) edge.curve = { x: (x / 1080) * 100, y: (y / 700) * 100 };
    scheduleGraphEdgeDraw();
    return;
  }
  if (graphPanDrag) {
    if (graphPanDrag.pointerId !== undefined && graphPanDrag.pointerId !== event.pointerId) return;
    const dx = event.clientX - graphPanDrag.x,
      dy = event.clientY - graphPanDrag.y;
    graphPanDrag.moved ||= Math.hypot(dx, dy) > 3;
    if (graphPanDrag.moved) event.preventDefault();
    graphPan = { x: graphPanDrag.panX + dx, y: graphPanDrag.panY + dy };
    updateGraphTransform();
    return;
  }
  if (!graphDrag) return;
  if (!graphDrag.moved && Math.hypot(event.clientX - graphDrag.startX, event.clientY - graphDrag.startY) < 4)
    return;
  if (!data) {
    graphDrag = null;
    return;
  }
  if (!graphDrag.moved) {
    graphDrag.moved = true;
  }
  event.preventDefault();
  const draggedNode = [...$("#character-board").querySelectorAll("[data-graph-node]")].find(
    item => item.dataset.graphNode === graphDrag.id
  );
  if (!draggedNode) return;
  const bounds = graphVisibleBounds(
    (draggedNode.offsetWidth * graphZoom) / 2,
    (draggedNode.offsetHeight * graphZoom) / 2
  );
  const x = Math.max(
    bounds.minX,
    Math.min(bounds.maxX, graphDrag.x + (event.clientX - graphDrag.startX) / graphZoom)
  );
  const y = Math.max(
    bounds.minY,
    Math.min(bounds.maxY, graphDrag.y + (event.clientY - graphDrag.startY) / graphZoom)
  );
  graphPositions[graphDrag.id] = { x, y };
  draggedNode.style.left = `${(x / 1080) * 100}%`;
  draggedNode.style.top = `${(y / 700) * 100}%`;
  draggedNode.classList.add("dragging");
  scheduleGraphEdgeDraw();
});

window.addEventListener("pointerup", event => {
  graphTouchPointers.delete(event.pointerId);
  if (graphPinch && graphPinch.pointerIds.includes(event.pointerId)) {
    const pinchPointerIds = graphPinch.pointerIds;
    graphPinch = null;
    graphPanDrag = null;
    const remainingId = pinchPointerIds.find(pointerId => graphTouchPointers.has(pointerId));
    if (remainingId) {
      const point = graphTouchPointers.get(remainingId);
      graphPanDrag = {
        x: point.x,
        y: point.y,
        panX: graphPan.x,
        panY: graphPan.y,
        moved: false,
        pointerId: remainingId,
      };
    }
    ignoreNextGraphClick = true;
    window.setTimeout(() => {
      ignoreNextGraphClick = false;
    }, 100);
    return;
  }
  if (graphEdgeDrag) {
    const drag = graphEdgeDrag;
    graphEdgeDrag = null;
    if (drag.moved && data) {
      ignoreNextGraphClick = true;
      window.setTimeout(() => {
        ignoreNextGraphClick = false;
      }, 100);
      save();
    }
    return;
  }
  graphPanDrag = null;
  if (!graphDrag) return;
  const drag = graphDrag;
  graphDrag = null;
  const draggedNode = [...$("#character-board").querySelectorAll("[data-graph-node]")].find(
    item => item.dataset.graphNode === drag.id
  );
  draggedNode?.classList.remove("dragging");
  if (drag.moved && data) {
    ignoreNextGraphClick = true;
    window.setTimeout(() => {
      ignoreNextGraphClick = false;
    }, 100);
    const position = graphPositions[drag.id];
    const map = currentCharacterMap();
    if (map && position) map.positions[drag.id] = { x: (position.x / 1080) * 100, y: (position.y / 700) * 100 };
    save();
  }
  if (drag.moved)
    window.setTimeout(() => {
      graphDrag = null;
    }, 0);
});

window.addEventListener("pointercancel", event => {
  graphTouchPointers.delete(event.pointerId);
  if (graphPinch && graphPinch.pointerIds.includes(event.pointerId)) {
    graphPinch = null;
    graphPanDrag = null;
    graphDrag = null;
    graphEdgeDrag = null;
    ignoreNextGraphClick = true;
    window.setTimeout(() => {
      ignoreNextGraphClick = false;
    }, 100);
    return;
  }
  if (graphEdgeDrag) {
    const drag = graphEdgeDrag;
    graphEdgeDrag = null;
    const edge = currentCharacterMap()?.edges.find(item => item.id === drag.id);
    if (edge) edge.curve = drag.originalCurve;
    drawGraphEdges(visibleCharacters());
    return;
  }
  graphPanDrag = null;
  if (!graphDrag) return;
  const node = [...$("#character-board").querySelectorAll("[data-graph-node]")].find(
    item => item.dataset.graphNode === graphDrag.id
  );
  node?.classList.remove("dragging");
  graphDrag = null;
});

$("#character-board").addEventListener("click", event => {
  if (ignoreNextGraphClick) return;
  const edge = event.target.closest("[data-edge-id]");
  if (edge) {
    openEdge(edge.dataset.edgeId);
    return;
  }
  const node = event.target.closest("[data-character]");
  if (!node || !data) return;
  const id = node.dataset.character;
  if ($("#connect-characters").classList.contains("active")) {
    if (!connectFromId) {
      connectFromId = id;
      node.closest("[data-graph-node]")?.classList.add("connect-selected");
      $("#character-count").textContent = "เลือกตัวละครปลายทางเพื่อกำหนดทิศทางลูกศร";
      return;
    }
    if (connectFromId === id) {
      connectFromId = null;
      $("#connect-characters").classList.remove("active");
      $("#character-count").textContent =
        `${visibleCharacters().length} / ${data.characters.length} ตัวละคร · เลือกต้นทางและปลายทาง`;
      renderCharacters();
      return;
    }
    const map = currentCharacterMap();
    const existing = map.edges.find(edge => edge.from === connectFromId && edge.to === id);
    if (existing) {
      connectFromId = null;
      $("#connect-characters").classList.remove("active");
      $("#character-board")
        .querySelectorAll(".connect-selected")
        .forEach(item => item.classList.remove("connect-selected"));
      openEdge(existing.id);
      return;
    }
    const edge = {
      id: `edge-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      from: connectFromId,
      to: id,
      label: "",
      details: "",
    };
    map.edges.push(edge);
    connectFromId = null;
    $("#connect-characters").classList.remove("active");
    save();
    renderCharacters();
    openEdge(edge.id);
    return;
  }
  openCharacter(id);
});

$("#character-board").addEventListener(
  "wheel",
  event => {
    event.preventDefault();
    const rect = $("#character-board").getBoundingClientRect();
    const px = event.clientX - rect.left,
      py = event.clientY - rect.top;
    const next = Math.max(0.35, Math.min(2.2, graphZoom * (event.deltaY < 0 ? 1.12 : 0.89)));
    const ratio = next / graphZoom;
    graphPan = { x: px - (px - graphPan.x) * ratio, y: py - (py - graphPan.y) * ratio };
    graphZoom = next;
    updateGraphTransform();
  },
  { passive: false }
);

function setZoom(next, anchor = null) {
  const bounded = Math.max(0.35, Math.min(2.2, next));
  if (anchor) {
    const ratio = bounded / graphZoom;
    graphPan = { x: anchor.x - (anchor.x - graphPan.x) * ratio, y: anchor.y - (anchor.y - graphPan.y) * ratio };
  }
  graphZoom = bounded;
  updateGraphTransform();
}

$("#character-board").addEventListener("click", event => {
  if (event.target.closest("#zoom-in")) setZoom(graphZoom * 1.2);
  if (event.target.closest("#zoom-out")) setZoom(graphZoom / 1.2);
  if (event.target.closest("#zoom-reset")) fitGraphToBoard();
});

window.addEventListener("resize", () => {
  if ($("#characters").classList.contains("active")) fitGraphToBoard();
});

$("#connect-characters").addEventListener("click", () => {
  $("#connect-characters").classList.toggle("active");
  connectFromId = null;
  $("#character-board")
    .querySelectorAll(".connect-selected")
    .forEach(node => node.classList.remove("connect-selected"));
  $("#character-count").textContent = $("#connect-characters").classList.contains("active")
    ? "เลือกตัวละครต้นทาง แล้วเลือกตัวละครปลายทางเพื่อสร้างลูกศร"
    : `${visibleCharacters().length} / ${data.characters.length} ตัวละคร · ${currentCharacterMap().edges.length} ความสัมพันธ์`;
});

$("#add-diagram").addEventListener("click", () => openDiagram());

$("#edit-diagram").addEventListener("click", () => openDiagram(currentCharacterMap()?.id));

$("#delete-diagram").addEventListener("click", () => {
  if (!data || data.characterMaps.length <= 1) return;
  const map = currentCharacterMap();
  if (!map) return;
  requestDeleteConfirmation(
    `ลบแผนผัง “${map.name || "แผนผังไม่มีชื่อ"}” และความสัมพันธ์ในแผนผังนี้หรือไม่? ตัวละครจะยังอยู่ในนิยาย`,
    () => {
      data.characterMaps = data.characterMaps.filter(item => item.id !== map.id);
      activeMapId = data.characterMaps[0].id;
      save();
      renderCharacters();
    },
    "ลบแผนผัง?",
    "ลบแผนผัง"
  );
});

const diagramDialog = $("#diagram-dialog");

function openDiagram(id = "") {
  const map = data.characterMaps.find(item => item.id === id);
  $("#diagram-dialog-title").textContent = map ? "แก้รายละเอียดแผนผัง" : "สร้างแผนผังใหม่";
  $("#diagram-name").value = map?.name || "";
  $("#diagram-description").value = map?.description || "";
  diagramDialog.dataset.mapId = map?.id || "";
  diagramDialog.showModal();
  $("#diagram-name").focus();
}

$("#close-diagram-dialog").addEventListener("click", () => diagramDialog.close());

$("#cancel-diagram-dialog").addEventListener("click", () => diagramDialog.close());

$("#diagram-form").addEventListener("submit", event => {
  event.preventDefault();
  const id = diagramDialog.dataset.mapId;
  const existing = data.characterMaps.find(map => map.id === id);
  if (existing) {
    existing.name = $("#diagram-name").value.trim();
    existing.description = $("#diagram-description").value.trim();
  } else {
    const map = makeCharacterMap($("#diagram-name").value.trim(), $("#diagram-description").value.trim());
    data.characterMaps.push(map);
    activeMapId = map.id;
    graphZoom = 0.72;
    graphPan = { x: 0, y: 0 };
  }
  save();
  diagramDialog.close();
  renderCharacters();
  fitGraphToBoard();
});

const edgeDialog = $("#edge-dialog");

function openEdge(id) {
  const edge = currentCharacterMap()?.edges.find(item => item.id === id);
  if (!edge) return;
  editingEdgeId = edge.id;
  const from = data.characters.find(person => person.id === edge.from)?.name || "ตัวละคร";
  const to = data.characters.find(person => person.id === edge.to)?.name || "ตัวละคร";
  $("#edge-direction").value = `${from}  →  ${to}`;
  $("#edge-details").value = edge.details || "";
  edgeDialog.showModal();
}

$("#close-edge-dialog").addEventListener("click", () => edgeDialog.close());

$("#cancel-edge-dialog").addEventListener("click", () => edgeDialog.close());

$("#edge-form").addEventListener("submit", event => {
  event.preventDefault();
  const edge = currentCharacterMap()?.edges.find(item => item.id === editingEdgeId);
  if (!edge) return;
  edge.details = $("#edge-details").value.trim();
  save();
  edgeDialog.close();
  renderCharacters();
});

$("#delete-edge").addEventListener("click", () => {
  const map = currentCharacterMap();
  const edge = map?.edges.find(item => item.id === editingEdgeId);
  if (!map || !edge) return;
  const from = data.characters.find(person => person.id === edge.from)?.name || "ตัวละคร";
  const to = data.characters.find(person => person.id === edge.to)?.name || "ตัวละคร";
  requestDeleteConfirmation(
    `ลบความสัมพันธ์ “${from} → ${to}”${edge.label ? ` (${edge.label})` : ""} หรือไม่?`,
    () => {
      map.edges = map.edges.filter(item => item.id !== edge.id);
      save();
      edgeDialog.close();
      renderCharacters();
    },
    "ลบความสัมพันธ์?",
    "ลบความสัมพันธ์"
  );
});

const characterDialog = $("#character-dialog");
const characterColorPicker = $("#character-color-picker");

function renderCharacterColorPicker(selectedColor) {
  characterColorPicker.innerHTML = palette
    .map(
      (color, index) =>
        `<button type="button" class="color-choice" data-color="${color}" style="--choice-color:${color};background:${color}" aria-label="สีตัวเลือกที่ ${index + 1}" title="สีตัวเลือกที่ ${index + 1}" aria-pressed="${color === selectedColor}"></button>`
    )
    .join("");
}

characterColorPicker.addEventListener("click", event => {
  const choice = event.target.closest("[data-color]");
  if (!choice) return;
  renderCharacterColorPicker(choice.dataset.color);
  saveCharacterRecord();
});

function openCharacter(id = "") {
  const person = data.characters.find(item => item.id === id);
  const selectedColor = person?.color || colorFor(data.characters.length);
  $("#dialog-title").textContent = person ? "แก้ไขตัวละคร" : "เพิ่มตัวละคร";
  $("#character-id").value = person?.id || "";
  $("#character-name").value = person?.name || "";
  $("#character-role").value = person?.role || "";
  $("#character-group").value = person?.group || "";
  renderCharacterColorPicker(selectedColor);
  characterColorPicker.dataset.originalColor = selectedColor;
  $("#delete-character").style.display = person ? "inline-block" : "none";
  $("#open-character-record").style.display = person ? "inline-block" : "none";
  characterDialog.showModal();
  $("#character-name").focus();
}

$("#add-character").addEventListener("click", addCharacter);

$("#close-dialog").addEventListener("click", () => characterDialog.close());

$("#open-character-record").addEventListener("click", () => {
  const person = saveCharacterRecord();
  if (!person) return;
  characterDialog.close();
  pendingCharacterRecordFocusId = person.id;
  showPage("character-info");
});

function saveCharacterRecord() {
  if (!data) return null;
  const id = $("#character-id").value;
  const existingPerson = data.characters.find(item => item.id === id);
  const name = $("#character-name").value.trim();
  if (!name) return null;
  const group = $("#character-group").value.trim();
  const selectedColor =
    characterColorPicker.querySelector('[aria-pressed="true"]')?.dataset.color || colorFor(data.characters.length);
  const existingGroupMember = data.characters.find(item => item.group === group && item.id !== id);
  const changedGroupColor = selectedColor !== characterColorPicker.dataset.originalColor;
  const groupColor =
    group && existingGroupMember && !changedGroupColor ? existingGroupMember.color : selectedColor;
  const person = {
    ...(existingPerson || {}),
    id: id || `character-${Date.now()}`,
    name,
    role: $("#character-role").value.trim(),
    sex: existingPerson?.sex || "",
    firstAppearance: existingPerson?.firstAppearance || "",
    notes: existingPerson?.notes || "",
    customFields: Array.isArray(existingPerson?.customFields) ? existingPerson.customFields : [],
    group,
    color: groupColor,
  };
  if (id && existingPerson) data.characters[data.characters.findIndex(item => item.id === id)] = person;
  else {
    $("#character-id").value = person.id;
    data.characters.push(person);
    $("#delete-character").style.display = "inline-block";
    $("#open-character-record").style.display = "inline-block";
  }
  if (group)
    data.characters.forEach(item => {
      if (item.group === group) item.color = person.color;
    });
  save();
  renderCharacters();
  renderCharacterRecords();
  renderLibrary();
  return person;
}

$("#character-form").addEventListener("input", event => {
  if (event.target.matches("#character-name,#character-role,#character-group")) saveCharacterRecord();
});

$("#character-form").addEventListener("submit", event => {
  event.preventDefault();
  saveCharacterRecord();
});

$("#delete-character").addEventListener("click", () => {
  const id = $("#character-id").value;
  const person = data?.characters.find(item => item.id === id);
  if (!person) return;
  requestDeleteConfirmation(
    `ลบตัวละคร “${person.name || "ตัวละครไม่มีชื่อ"}” และความสัมพันธ์ในแผนผังทั้งหมดหรือไม่?`,
    () => {
      deleteCharacterById(id);
      characterDialog.close();
    },
    "ลบตัวละคร?",
    "ลบตัวละคร"
  );
});
