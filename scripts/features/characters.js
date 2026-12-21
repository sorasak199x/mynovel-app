import { showPage } from "../app/router.js";
import { data } from "../app/session.js";
import { colorFor, makeCharacterMap, palette } from "../data/models.js";
import { initProfiles, leaveProfiles, openProfiles } from "./cast.js";
import { sectionSaver } from "../data/save.js";
import { requestDeleteConfirmation } from "../ui/dialogs.js";
import { $, escapeHTML } from "../ui/dom.js";
import { clearStage, renderStage, fit, selectNode, highlightGroup } from "./diagram-stage.js";
import { diagramIcon, personPanel, relationshipRows, resultRow, tint, title } from "./diagram-view.js";


const save = sectionSaver("characters");
const page = $("#characters");
const workspace = $("#diagram-workspace");
const board = $("#character-board");
const list = $("#diagram-list");
const panel = $("#diagram-person");
const filter = $("#group-filter");
const search = $("#diagram-search");
const results = $("#diagram-results");
const connect = $("#connect-characters");
const diagramSelect = $("#diagram-select");
const maps = new WeakMap();
let pendingCharacterFocusId = null;
let pendingCharacterRecordFocusId = null;
let selectedId = null;
let connectFromId = null;
let edgeDraft;
let people = new Map();
let visible = [];
let edges = [];
page.querySelectorAll("[data-symbol]").forEach(node => node.outerHTML = diagramIcon(node.dataset.symbol));

function currentCharacterMap() {
  return data?.characterMaps.find(map => map.id === maps.get(data)) || data?.characterMaps[0];
}

export function openCharacterPage(name) {
  if (name === "character-info") {
    openProfiles(pendingCharacterRecordFocusId);
    pendingCharacterRecordFocusId = null;
    return;
  }
  if (!data.characterMaps.length) data.characterMaps.push(makeCharacterMap());
  renderCharacters(true);
  if (pendingCharacterFocusId) inspect(pendingCharacterFocusId,true);
  pendingCharacterFocusId = null;
  const nav = $("#project-nav");
  const tab = nav.querySelector('[data-page="characters"]');
  if (tab && nav.scrollWidth > nav.clientWidth) {
    nav.scrollLeft += tab.getBoundingClientRect().left - nav.getBoundingClientRect().left
      - (nav.clientWidth - tab.offsetWidth) / 2;
  }
}

export function leaveCharacterPage() {
  leaveProfiles();
  [characterDialog,edgeDialog,diagramDialog].forEach(dialog => {
    if (dialog.open) dialog.close();
  });
  clearStage();
  people.clear();
  visible = [];
  edges = [];
  edgeDraft = selectedId = null;
  setConnecting(false);
  setExpanded(false);
  showMenu(false);
  clearSearch();
  panel.hidden = true;
  for (const node of [panel,list,filter,results,diagramSelect,$("#diagram-details"),$("#group-legend"),$("#character-count")]) {
    node.replaceChildren();
  }
  list.hidden = true;
  board.hidden = false;
}

function viewProfile(id) {
  pendingCharacterRecordFocusId = id;
  showPage("character-info");
}

initProfiles({
  edit: id => openCharacter(id, true),
  remove: deleteCharacterById,
  prune: pruneCharacterFieldDefinitions,
  graph(id, mapId) {
    if (mapId) maps.set(data,mapId);
    pendingCharacterFocusId = id;
    showPage("characters");
  },
});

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
  if ($("#characters").classList.contains("active")) renderCharacters(true);
}


function renderCharacters(refit = false) {
  const map = currentCharacterMap();
  const group = filter.value;
  people = new Map(data.characters.map(person => [person.id,person]));
  const groups = new Map();
  for (const person of people.values()) {
    if (person.group && !groups.has(person.group)) groups.set(person.group,tint(person));
  }
  const names = [...groups.keys()].sort((a,b) => a.localeCompare(b,"th"));
  diagramSelect.innerHTML = data.characterMaps.map((item,i) =>
    `<option value="${escapeHTML(item.id)}">${escapeHTML(item.name || "แผนผัง "+(i+1))}</option>`).join("");
  diagramSelect.value = map.id;
  $("#diagram-details").textContent = map.description || "";
  $("#diagram-details").title = map.description || "";
  $("#delete-diagram").disabled = data.characterMaps.length < 2;
  $("#reflow-diagram").disabled = !people.size;
  filter.innerHTML = '<option value="">ทุกกลุ่ม</option>' + names.map(value =>
    `<option value="${escapeHTML(value)}">${escapeHTML(value)}</option>`).join("");
  filter.value = groups.has(group) ? group : "";
  filter.disabled = !groups.size;
  $("#group-legend").innerHTML = names.map(key =>
    `<button type="button" data-group="${escapeHTML(key)}" aria-pressed="${filter.value===key}">
      <i style="background:${groups.get(key)}"></i>${escapeHTML(key)}</button>`).join("");
  edges = map.edges.filter(e => people.has(e.from) && people.has(e.to));
  setConnecting(false);
  connect.disabled = people.size < 2;
  connect.title = connect.disabled ? "ต้องมีอย่างน้อยสองตัวละครในมุมมองนี้" : "เลือกต้นทางและปลายทาง";
  if (!people.size) setExpanded(false);
  renderStage(people,map,data.characters,edges,save,refit);
  applyGroup();
  setView(!list.hidden);
  if (people.has(selectedId)) inspect(selectedId);
  else inspect(null);
}

function groupEdges() {
  return filter.value ? edges.filter(e =>
    people.get(e.from).group === filter.value && people.get(e.to).group === filter.value
  ) : edges;
}

function applyGroup() {
  visible = data.characters.filter(p => !filter.value || p.group === filter.value);
  highlightGroup(new Set(visible.map(p => p.id)));
  $("#group-legend").querySelectorAll("button").forEach(button =>
    button.setAttribute("aria-pressed",String(button.dataset.group === filter.value)));
  $("#character-count").textContent = `${visible.length} ตัวละคร · ${groupEdges().length} ความสัมพันธ์`;
}

function inspect(id,center = false) {
  const person = people.get(id);
  panel.hidden = !person;
  selectedId = person?.id || null;
  panel.innerHTML = person ? personPanel(person,edges,people) : "";
  if (person) panel.querySelector("[data-start-link]").hidden = connect.disabled;
  panel.scrollTop = 0;
  selectNode(selectedId,center);
}

function showMenu(open) {
  $("#diagram-menu").hidden = !open;
  if (!open) $("#diagram-help").open = false;
  $("#diagram-options").setAttribute("aria-expanded",String(open));
}
$("#diagram-options").addEventListener("click",() => showMenu($("#diagram-menu").hidden));
document.addEventListener("click",event => {
  if (!page.classList.contains("active")) return;
  if (!event.target.closest("#diagram-options,#diagram-help")) showMenu(false);
  if (!event.target.closest(".diagram-query")) results.hidden = true;
});

function clearSearch() {
  search.value = "";
  results.hidden = true;
  results.replaceChildren();
}

function updateSearch() {
  const query = search.value.trim().toLocaleLowerCase();
  results.hidden = !query || !list.hidden;
  if (!list.hidden) list.innerHTML = relationshipRows(groupEdges(),people,query);
  else if (query) {
    const hits = visible.filter(p => [p.name,p.role,p.group].some(text => text?.toLocaleLowerCase().includes(query)));
    results.innerHTML = hits.map(resultRow).join("") || "<p>ไม่พบตัวละครในกลุ่มนี้</p>";
  }
}
search.addEventListener("input",updateSearch);
search.addEventListener("focus",updateSearch);
search.addEventListener("keydown",e => {
  if (e.isComposing || results.hidden) return;
  if (e.key === "ArrowDown") {
    e.preventDefault();
    results.querySelector("button")?.focus();
  }
  if (e.key === "Enter") results.querySelector("button")?.click();
});

function setView(showList) {
  list.hidden = !showList;
  board.hidden = showList;
  $("#diagram-zoom").hidden = showList || !visible.length;
  $("#diagram-list-toggle").setAttribute("aria-pressed",String(showList));
  $("#diagram-graph-toggle").setAttribute("aria-pressed",String(!showList));
  const placeholder = showList ? "ค้นหาความสัมพันธ์" : "ค้นหาตัวละคร";
  search.placeholder = placeholder;
  search.setAttribute("aria-label",placeholder);
  updateSearch();
  if (!showList) list.replaceChildren();
}

function switchView(showList) {
  clearSearch();
  setConnecting(false);
  inspect(null);
  if (showList) setExpanded(false);
  setView(showList);
  fit();
}
$("#diagram-graph-toggle").addEventListener("click",() => switchView(false));
$("#diagram-list-toggle").addEventListener("click",() => switchView(true));

function setExpanded(open) {
  workspace.classList.toggle("expanded",open);
  const button = $("#diagram-expand");
  button.setAttribute("aria-pressed",String(open));
  button.title = open ? "ย่อพื้นที่แผนผัง" : "ขยายพื้นที่แผนผัง";
  button.setAttribute("aria-label",button.title);
  button.innerHTML = diagramIcon(open ? "collapse" : "expand");
}
$("#diagram-expand").addEventListener("click",() => setExpanded(!workspace.classList.contains("expanded")));

function setConnecting(active,source = null) {
  connectFromId = source;
  connect.setAttribute("aria-pressed",String(active));
  $("#diagram-prompt").hidden = !active;
  $("#diagram-prompt span").textContent = source
    ? `จาก ${title(people.get(source))} · เลือกปลายทาง` : "เลือกตัวละครต้นทาง";
  if (active) {
    inspect(null);
    selectNode(source);
  } else if (!selectedId) selectNode(null);
}
connect.addEventListener("click",() => {
  const active = $("#diagram-prompt").hidden;
  if (!list.hidden) switchView(false);
  setConnecting(active);
});
$("#cancel-connect").addEventListener("click",() => setConnecting(false));
function choose(id,center = false) {
  clearSearch();
  if ($("#diagram-prompt").hidden) {
    inspect(id===selectedId && !center ? null : id,center);
  } else if (!connectFromId) {
    setConnecting(true,id);
  } else if (id === connectFromId) {
    setConnecting(true);
  } else {
    const from = connectFromId;
    setConnecting(false);
    const match = edges.find(e => e.from===from && e.to===id);
    openEdge(match || {from,to:id,label:"",details:""});
  }
}

document.addEventListener("keydown",event => {
  if (event.key!=="Escape" || !page.classList.contains("active") || document.querySelector("dialog[open]")) return;
  if (!results.hidden) clearSearch();
  else if (!$("#diagram-menu").hidden) showMenu(false);
  else if (!$("#diagram-prompt").hidden) setConnecting(false);
  else if (selectedId) inspect(null);
  else if (workspace.classList.contains("expanded")) setExpanded(false);
});
board.addEventListener("click",event => {
  const node = event.target.closest("[data-character]");
  const edge = event.target.closest("[data-edge-group]");
  if (node) choose(node.dataset.character);
  else if (event.target.closest("#add-character-bottom")) openCharacter();
  else if (edge && $("#diagram-prompt").hidden) openEdge(edges.find(e => e.id===edge.dataset.edgeGroup));
  else if (selectedId) inspect(null);
});
workspace.addEventListener("click",event => {
  const button = event.target.closest("button");
  if (!button) return;
  const action = button.dataset;
  if (action.findPerson) choose(action.findPerson,true);
  if (action.editEdge) openEdge(edges.find(e => e.id===action.editEdge));
  if (action.viewProfile != null) viewProfile(selectedId);
  if (action.editPerson != null) openCharacter(selectedId);
  if (action.startLink != null && !connect.disabled) setConnecting(true,selectedId);
  if (button.id==="diagram-dismiss") inspect(null);
  if (action.group) {
    filter.value = filter.value===action.group ? "" : action.group;
    filter.dispatchEvent(new Event("change"));
  }
});

filter.addEventListener("change",() => {
  setConnecting(false);
  inspect(null);
  clearSearch();
  applyGroup();
  updateSearch();
});
diagramSelect.addEventListener("change",() => {
  maps.set(data,diagramSelect.value);
  selectedId = null;
  clearSearch();
  renderCharacters(true);
});

$("#reflow-diagram").addEventListener("click",() => {
  const map = currentCharacterMap();
  requestDeleteConfirmation(
    "จัดตำแหน่งตัวละครทั้งหมดในแผนผังนี้ใหม่ รวมถึงตัวละครที่ซ่อนอยู่ และคืนแนวเส้นอัตโนมัติ ข้อความความสัมพันธ์จะยังอยู่ครบ",
    () => {
      if (map !== currentCharacterMap()) return;
      map.positions = {};
      map.edges.forEach(edge => edge.curve = null);
      filter.value = "";
      save();
      renderCharacters(true);
    }, "จัดตำแหน่งใหม่ทั้งแผนผัง?", "จัดใหม่"
  );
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
      maps.set(data,data.characterMaps[0].id);
      save();
      renderCharacters(true);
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
    maps.set(data,map.id);
    filter.value = "";
    selectedId = null;
  }
  save();
  diagramDialog.close();
  renderCharacters(true);
});

const edgeDialog = $("#edge-dialog");

function openEdge(edge) {
  if (!edge) return;
  edgeDraft = {map:currentCharacterMap(),edge};
  $("#edge-direction").value = `${title(people.get(edge.from))}  →  ${title(people.get(edge.to))}`;
  $("#edge-label").value = edge.label || "";
  $("#edge-details").value = edge.details || "";
  $("#delete-edge").hidden = !edge.id;
  edgeDialog.showModal();
  $("#edge-label").focus();
}

$("#close-edge-dialog").addEventListener("click",() => edgeDialog.close());
$("#cancel-edge-dialog").addEventListener("click",() => edgeDialog.close());
edgeDialog.addEventListener("close",() => {
  if (!edgeDialog.open) edgeDraft = null;
});

$("#edge-form").addEventListener("submit",event => {
  event.preventDefault();
  if (!edgeDraft || edgeDraft.map!==currentCharacterMap()) return;
  const {map,edge} = edgeDraft;
  const added = !edge.id;
  edge.label = $("#edge-label").value.trim();
  edge.details = $("#edge-details").value.trim();
  if (added) {
    edge.id = `edge-${Date.now()}-${Math.random().toString(36).slice(2,7)}`;
    map.edges.push(edge);
  }
  save();
  edgeDialog.close();
  renderCharacters(added);
});

$("#delete-edge").addEventListener("click",() => {
  if (!edgeDraft || !edgeDraft.edge.id) return;
  const {map,edge} = edgeDraft;
  requestDeleteConfirmation(
    `ลบความสัมพันธ์ “${$("#edge-direction").value}”${edge.label ? " ("+edge.label+")" : ""} หรือไม่?`,
    () => {
      if (map !== currentCharacterMap()) return;
      map.edges = map.edges.filter(item => item !== edge);
      save();
      edgeDialog.close();
      renderCharacters(true);
    },
    "ลบความสัมพันธ์?", "ลบความสัมพันธ์"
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
});

function openCharacter(id = "", profileMode = false) {
  const person = data.characters.find(item => item.id === id);
  const selectedColor = person?.color || colorFor(data.characters.length);
  $("#dialog-title").textContent = person ? "แก้ไขตัวละคร" : "เพิ่มตัวละคร";
  $("#character-id").value = person?.id || "";
  $("#character-name").setCustomValidity("");
  $("#character-name").value = person?.name || "";
  $("#character-role").value = person?.role || "";
  $("#character-group").value = person?.group || "";
  const groups = [...new Set(data.characters.map(item => item.group).filter(Boolean))].sort((a,b) => a.localeCompare(b,"th"));
  $("#character-group-options").replaceChildren(new Option("ไม่ระบุกลุ่ม",""), ...groups.map(group => new Option(group,group)));
  renderCharacterColorPicker(selectedColor);
  characterColorPicker.dataset.originalColor = selectedColor;
  $("#delete-character").style.display = person && !profileMode ? "inline-block" : "none";
  $("#open-character-record").style.display = person && !profileMode ? "inline-block" : "none";
  $("#save-character-profile").hidden = false;
  $("#save-character-profile").textContent = person ? "บันทึก" : "สร้างตัวละคร";
  characterDialog.showModal();
  $("#character-name").focus();
}

$("#add-character").addEventListener("click", () => openCharacter());

$("#close-dialog").addEventListener("click", () => characterDialog.close());

function saveCharacterRecord() {
  if (!data) return null;
  const id = $("#character-id").value;
  const existingPerson = data.characters.find(item => item.id === id);
  const name = $("#character-name").value.trim();
  if (!name) return null;
  const group = $("#character-group").value.trim();
  const selectedColor =
    characterColorPicker.querySelector('[aria-pressed="true"]')?.dataset.color || characterColorPicker.dataset.originalColor;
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
  }
  if (group)
    data.characters.forEach(item => {
      if (item.group === group) item.color = person.color;
    });
  save();
  return person;
}

$("#character-name").addEventListener("input", event => event.target.setCustomValidity(""));

$("#character-form").addEventListener("submit", event => {
  event.preventDefault();
  const person = saveCharacterRecord();
  if (!person) {
    $("#character-name").setCustomValidity("กรุณาระบุชื่อตัวละคร");
    $("#character-name").reportValidity();
    return;
  }
  characterDialog.close();
  if (!page.classList.contains("active")) return openProfiles(person.id);
  if (event.submitter?.id === "open-character-record") return viewProfile(person.id);
  if (filter.value !== person.group) filter.value = "";
  switchView(false);
  renderCharacters(true);
  inspect(person.id);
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
