import { data } from "../app/session.js";
import { projectChapterOptions } from "../data/models.js";
import { sectionSaver } from "../data/save.js";
import { requestDeleteConfirmation } from "../ui/dialogs.js";
import { $, escapeHTML as html } from "../ui/dom.js";
import { castIcon, emblem, emblems, flora } from "./cast-art.js";
import { castRow, chapterTitle, emblemButtons, matchesProfile, profile, renderFields } from "./cast-view.js";

const save = sectionSaver("characters");
const page = $("#character-info");
const workspace = $("#cast-workspace");
const editor = $("#character-record-list");
const rows = $("#cast-rows");
const gallery = $("#cast-gallery");
const search = $("#cast-search");
const group = $("#cast-group");
const browse = $("#cast-browse");
const compact = matchMedia("(max-width: 900px)");
const fieldDialog = $("#character-field-dialog");
const fieldName = $("#new-character-field-name");
const deleteDialog = $("#delete-character-record-dialog");
const selection = new WeakMap();
let actions;
let labels = new Map();
let chapters = new Map();
let searchTimer;
let renaming;
let deleting;
let editing;

const selected = () => data?.characters?.find(item => item.id === selection.get(data));
page.querySelectorAll("[data-cast-icon]").forEach(node => node.outerHTML = castIcon(node.dataset.castIcon));

export function initProfiles(callbacks) {
  actions = callbacks;
}

function revealRow() {
  const row = rows.querySelector('[aria-current="true"]');
  if (!row || !rows.clientHeight) return;
  const y = row.offsetTop - rows.scrollTop;
  if (y < 0 || y + row.offsetHeight > rows.clientHeight) {
    rows.scrollTop = row.offsetTop - (rows.clientHeight - row.offsetHeight) / 2;
  }
}

function setDirectory(open) {
  browse.setAttribute("aria-expanded", String(compact.matches && open));
  $("#cast-directory").hidden = compact.matches && !open && gallery.hidden;
  editor.hidden = !gallery.hidden || (compact.matches && open);
  if (open || !compact.matches) revealRow();
}

function renderDirectory() {
  clearTimeout(searchTimer);
  if (!data || !page.classList.contains("active")) return;
  const query = search.value.trim().toLocaleLowerCase();
  const active = selection.get(data);
  const list = [];
  data.characters.forEach((person,index) => {
    if (group.value && person.group !== group.value) return;
    if (matchesProfile(person,query,labels,chapters)) list.push(castRow(person,index,active,!gallery.hidden));
  });
  $("#cast-count").textContent = `${list.length === data.characters.length ? "" : list.length + " / "}${data.characters.length} คน`;
  $("#cast-no-results").hidden = !!list.length;
  (gallery.hidden ? rows : gallery).innerHTML = list.join("");
  if (!query && !group.value) revealRow();
}

function queueSearch() {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(renderDirectory,100);
}

function clearFilters() {
  search.value = "";
  group.value = "";
  group.dispatchEvent(new Event("change"));
}

function fit(input) {
  if (CSS.supports("field-sizing","content") || !input.clientWidth) return;
  input.style.height = "auto";
  input.style.height = input.scrollHeight + 2 + "px";
}
if (!CSS.supports("field-sizing","content")) {
  new ResizeObserver(() => editor.querySelectorAll("textarea").forEach(fit)).observe(editor);
}

function fillFields(person) {
  editor.querySelectorAll("[data-field-index]").forEach(input => {
    input.value = person.customFields[input.dataset.fieldIndex].value || "";
    fit(input);
  });
}

function renderProfile() {
  const person = selected();
  if (!person) return;
  editor.innerHTML = profile(data,person,projectChapterOptions(),labels);
  const details = editor.querySelector('[data-character-field="details"]');
  details.value = person.details || "";
  fit(details);
  fillFields(person);
  editor.scrollTop = 0;
}

function setGallery(open) {
  gallery.hidden = !open;
  rows.hidden = open;
  browse.hidden = open;
  workspace.classList.toggle("show-gallery",open);
  $("#cast-profile-toggle").setAttribute("aria-pressed",String(!open));
  $("#cast-gallery-toggle").setAttribute("aria-pressed",String(open));
  setDirectory(false);
  if (open) editor.replaceChildren();
  else gallery.replaceChildren();
}

function choose(index) {
  const person = data.characters[index];
  if (!person) return;
  const fromGallery = !gallery.hidden;
  const wasActive = selected() === person && !fromGallery;
  selection.set(data,person.id);
  setGallery(false);
  if (fromGallery || !rows.querySelector(`[data-pick-character="${index}"]`)) {
    renderDirectory();
    if (!rows.querySelector(`[data-pick-character="${index}"]`)) clearFilters();
  }
  rows.querySelector('[aria-current="true"]')?.setAttribute("aria-current","false");
  rows.querySelector(`[data-pick-character="${index}"]`)?.setAttribute("aria-current","true");
  revealRow();
  if (!wasActive) renderProfile();
}

export function openProfiles(personId = null) {
  if (!data) return;
  const nav = $("#project-nav");
  const currentTab = nav.querySelector('[data-page="character-info"]');
  if (currentTab && nav.scrollWidth > nav.clientWidth) {
    nav.scrollLeft += currentTab.getBoundingClientRect().left - nav.getBoundingClientRect().left
      - (nav.clientWidth - currentTab.offsetWidth) / 2;
  }
  const empty = !data.characters.length;
  const chosen = data.characters.find(p => p.id === personId) || selected() || data.characters[0];
  selection.set(data,chosen?.id);
  labels = new Map(data.characterFieldDefinitions.map(field => [field.id,field.label]));
  chapters = new Map(projectChapterOptions().map((chapter,i) => [chapter.id,chapter.title || "ตอนที่ " + (i+1)]));
  const groups = [...new Set(data.characters.map(person => person.group).filter(Boolean))].sort((a,b) => a.localeCompare(b,"th"));
  group.innerHTML = '<option value="">ทุกกลุ่ม</option>' + groups.map(value =>
    `<option value="${html(value)}">${html(value)}</option>`).join("");
  group.hidden = !groups.length;
  search.value = "";
  workspace.hidden = empty;
  $("#cast-empty").hidden = !empty;
  $("#cast-empty .cast-flora")?.remove();
  $("#add-character-record").hidden = empty;
  $(".cast-modes").hidden = empty;
  setGallery(false);
  browse.hidden = empty;
  if (empty) {
    editor.replaceChildren();
    rows.replaceChildren();
    $("#cast-empty").insertAdjacentHTML("afterbegin",flora);
    return;
  }
  renderDirectory();
  renderProfile();
  // The router may keep the workspace hidden until the current render finishes.
  requestAnimationFrame(revealRow);
}

export function leaveProfiles() {
  clearTimeout(searchTimer);
  editing = deleting = renaming = undefined;
  labels.clear();
  chapters.clear();
  if (fieldDialog.open) fieldDialog.close();
  if (deleteDialog.open) deleteDialog.close();
  search.value = "";
  fieldName.value = "";
  [editor,rows,gallery,group,$("#cast-field-choices")].forEach(el => el.replaceChildren());
  workspace.hidden = true;
  $("#cast-empty").hidden = true;
}

compact.addEventListener("change", () => setDirectory(false));
browse.addEventListener("click", () => setDirectory(browse.getAttribute("aria-expanded") !== "true"));
search.addEventListener("input",queueSearch);
group.addEventListener("change",renderDirectory);
$("#cast-clear").addEventListener("click", () => {
  clearFilters();
  search.focus();
});
$("#cast-gallery-toggle").addEventListener("click", () => {
  if (!gallery.hidden) return;
  setGallery(true);
  renderDirectory();
  gallery.scrollTop = 0;
});
$("#cast-profile-toggle").addEventListener("click", () => choose(data.characters.indexOf(selected())));
for (const id of ["#add-character-record","#add-character-record-bottom"]) {
  $(id).addEventListener("click", () => actions.edit());
}
workspace.addEventListener("click", event => {
  const row = event.target.closest("[data-pick-character]");
  if (row) choose(Number(row.dataset.pickCharacter));
});

function refreshRow(person) {
  if (group.value || search.value) return queueSearch();
  const index = data.characters.indexOf(person);
  const row = rows.querySelector(`[data-pick-character="${index}"]`);
  if (row) row.outerHTML = castRow(person,index,person.id);
}

// Reuse previously entered values without limiting custom fields to one line.
function suggest(input) {
  clearSuggestions();
  if (!data || document.activeElement !== input) return;
  const field = selected()?.customFields[input.dataset.fieldIndex];
  if (!field) return;
  const query = input.value.trim().toLocaleLowerCase();
  const choices = new Set();
  for (const person of data.characters) {
    const value = person.customFields.find(other => other.fieldId === field.fieldId)?.value;
    if (value && value !== input.value && value.toLocaleLowerCase().includes(query)) choices.add(value);
    if (choices.size === 8) break;
  }
  if (!choices.size) return;
  const menu = document.createElement("div");
  menu.id = "cast-suggestions";
  for (const value of choices) {
    const item = document.createElement("button");
    item.type = "button";
    item.textContent = value;
    item.addEventListener("mousedown", e => e.preventDefault());
    item.addEventListener("click", () => {
      input.focus();
      input.value = value;
      input.dispatchEvent(new Event("input",{bubbles:true}));
      clearSuggestions();
    });
    menu.append(item);
  }
  input.after(menu);
}
function clearSuggestions() {
  $("#cast-suggestions")?.remove();
}
editor.addEventListener("focusin", e => {
  if (e.target.matches("[data-field-index]")) suggest(e.target);
});
editor.addEventListener("focusout", e => {
  if (!e.target.closest(".cast-fact")?.contains(e.relatedTarget)) clearSuggestions();
});

editor.addEventListener("input", e => {
  const input = e.target;
  const key = input.dataset.characterField;
  const person = selected();
  if (!person || !key || input.tagName === "SELECT") return;
  if (key === "custom-value") {
    person.customFields[input.dataset.fieldIndex].value = input.value;
    suggest(input);
  } else {
    if (!["name","role","sex","details","firstAppearance"].includes(key)) return;
    person[key] = input.value;
    if (key === "firstAppearance") person.firstAppearanceChapterId = "";
    if (key === "name") {
      $("#cast-seal .cast-badge").innerHTML = emblem(person);
      editor.querySelectorAll("[data-profile-name]").forEach(node => {
        node.textContent = person.name.trim() || "ตัวละครไม่มีชื่อ";
      });
    }
  }
  if (input.tagName === "TEXTAREA") fit(input);
  if (key === "name" || key === "role") refreshRow(person);
  else if (search.value) queueSearch();
  save();
});

editor.addEventListener("change", e => {
  const select = e.target;
  const person = selected();
  if (select.dataset.characterField !== "firstAppearanceChapterId" || !person) return;
  if (select.selectedOptions[0].hasAttribute("data-manual")) {
    $(".cast-chapters").hidden = true;
    $(".cast-manual").hidden = false;
    const input = $(".cast-manual input");
    input.value = chapters.get(person.firstAppearanceChapterId) || person.firstAppearance || "";
    input.focus();
    input.select();
    return;
  }
  person.firstAppearanceChapterId = select.value;
  person.firstAppearance = chapterTitle(projectChapterOptions(),select.value);
  if (search.value) queueSearch();
  save();
});

function closePopover() {
  const open = editor.querySelector(".cast-popover:not([hidden])");
  if (!open) return;
  open.hidden = true;
  const trigger = editor.querySelector(`[aria-controls="${open.id}"]`);
  trigger.setAttribute("aria-expanded","false");
  return trigger;
}
document.addEventListener("click", e => {
  if (page.classList.contains("active") && !e.target.closest("#cast-more,#cast-seal")) closePopover();
});
editor.addEventListener("keydown", e => {
  if (e.isComposing) return;
  if (e.key === "Escape") {
    closePopover()?.focus();
    clearSuggestions();
  } else if (e.key === "ArrowDown" && e.target.matches("[data-field-index]") && $("#cast-suggestions")) {
    e.preventDefault();
    $("#cast-suggestions button").focus();
  }
});

function fieldChoices() {
  const query = fieldName.value.trim().toLocaleLowerCase();
  const choices = data.characterFieldDefinitions.filter(def =>
    !editing.customFields.some(field => field.fieldId === def.id) && def.label.toLocaleLowerCase().includes(query)
  );
  $("#cast-field-choices").innerHTML = choices.map(def =>
    `<button type="button" data-existing-label="${html(def.label)}">${html(def.label)}</button>`).join("");
}

function openField(person, index) {
  editing = person;
  renaming = person.customFields[index]?.fieldId;
  fieldName.value = labels.get(renaming) || "";
  fieldName.setCustomValidity("");
  $("#character-field-dialog-title").textContent = renaming ? "เปลี่ยนชื่อหัวข้อ" : "เพิ่มหัวข้อข้อมูล";
  $("#character-field-hint").textContent = renaming
    ? "ชื่อใหม่จะเปลี่ยนให้ตัวละครทุกคนในนิยายที่ใช้หัวข้อนี้"
    : "เลือกหัวข้อที่เคยใช้ หรือพิมพ์ชื่อใหม่เพื่อใช้ร่วมกับตัวละครอื่นในเรื่องนี้";
  $("#cast-submit-field").textContent = renaming ? "เปลี่ยนชื่อ" : "เพิ่มหัวข้อ";
  $("#cast-field-choices").replaceChildren();
  if (!renaming) fieldChoices();
  fieldDialog.showModal();
  fieldName.focus();
  fieldName.select();
}

function refreshFields(person) {
  labels = new Map(data.characterFieldDefinitions.map(field => [field.id,field.label]));
  $("#cast-facts").innerHTML = renderFields(person,labels);
  fillFields(person);
  if (search.value) queueSearch();
  save();
}

fieldName.addEventListener("input", () => {
  fieldName.setCustomValidity("");
  if (editing && !renaming) fieldChoices();
});
$("#cast-field-choices").addEventListener("click", e => {
  const item = e.target.closest("[data-existing-label]");
  if (!item) return;
  fieldName.value = item.dataset.existingLabel;
  fieldName.setCustomValidity("");
  $("#character-field-form").requestSubmit();
});
for (const id of ["#close-character-field-dialog","#cancel-character-field-dialog"]) {
  $(id).addEventListener("click", () => fieldDialog.close());
}

$("#character-field-form").addEventListener("submit", e => {
  e.preventDefault();
  const person = selected();
  if (!person || person !== editing) return;
  const label = fieldName.value.trim();
  let definition = data.characterFieldDefinitions.find(def => def.label.toLocaleLowerCase() === label.toLocaleLowerCase());
  if (!label || (renaming && definition && definition.id !== renaming)) {
    fieldName.setCustomValidity(label ? "ชื่อหัวข้อนี้ถูกใช้แล้ว" : "กรุณาระบุชื่อหัวข้อ");
    fieldName.reportValidity();
    return;
  }
  if (renaming) {
    definition = data.characterFieldDefinitions.find(def => def.id === renaming);
    definition.label = label;
  } else {
    if (!definition) {
      definition = { id: `character-field-${Date.now()}-${Math.random().toString(36).slice(2,7)}`, label };
      data.characterFieldDefinitions.push(definition);
    }
    if (!person.customFields.some(field => field.fieldId === definition.id)) {
      person.customFields.push({fieldId:definition.id,value:""});
    }
  }
  fieldDialog.close();
  refreshFields(person);
  const index = person.customFields.findIndex(field => field.fieldId === definition.id);
  editor.querySelector(`[data-field-index="${index}"]`)?.focus();
});

function removeField(person,index) {
  const field = person.customFields[index];
  requestDeleteConfirmation(
    `นำ “${labels.get(field.fieldId)}” และข้อมูลในหัวข้อนี้ออกจากประวัติของ ${person.name} หรือไม่?`,
    () => {
      if (selected() !== person || field !== person.customFields[index]) return;
      person.customFields.splice(index,1);
      actions.prune();
      refreshFields(person);
    }, "นำหัวข้อออกจากตัวละคร?", "นำออก"
  );
}

for (const id of ["#close-delete-character-record-dialog","#cancel-delete-character-record"]) {
  $(id).addEventListener("click", () => deleteDialog.close());
}
$("#confirm-delete-character-record").addEventListener("click", () => {
  const person = selected();
  deleteDialog.close();
  if (!person || deleting !== person) return;
  const index = data.characters.indexOf(person);
  actions.remove(person.id);
  openProfiles(data.characters[Math.min(index,data.characters.length-1)]?.id);
});

editor.addEventListener("click", e => {
  const person = selected();
  const button = e.target.closest("button");
  if (!button || !person) return;
  const action = button.dataset;
  if (button.id === "cast-more" || button.id === "cast-seal") {
    const menu = document.getElementById(button.getAttribute("aria-controls"));
    const open = menu.hidden;
    closePopover();
    if (button.id === "cast-seal") menu.querySelector("div").innerHTML = emblemButtons(person);
    menu.hidden = !open;
    button.setAttribute("aria-expanded",String(open));
  } else if (action.emblem && Object.hasOwn(emblems,action.emblem)) {
    person.emblem = action.emblem;
    $("#cast-seal .cast-badge").innerHTML = emblem(person);
    closePopover()?.focus();
    refreshRow(person);
    save();
  } else if (action.related != null) {
    choose(Number(action.related));
  } else if (action.focusCharacter != null) {
    const map = action.focusCharacter ? data.characterMaps[Number(action.focusCharacter)] : null;
    actions.graph(person.id,map?.id);
  } else if (action.editProfile != null) {
    actions.edit(person.id);
  } else if (action.chooseChapter != null) {
    $(".cast-manual").hidden = true;
    $(".cast-chapters").hidden = false;
    $(".cast-chapters .custom-select-trigger")?.focus();
  } else if (button.id === "cast-new-field" || action.renameField != null) {
    openField(person,action.renameField);
  } else if (action.removeField != null) {
    removeField(person,Number(action.removeField));
  } else if (action.deleteProfile != null) {
    deleting = person;
    $("#delete-character-record-message").textContent =
      `ลบ “${person.name || "ตัวละครไม่มีชื่อ"}” และความสัมพันธ์ในแผนผังทั้งหมดหรือไม่?`;
    deleteDialog.showModal();
  }
});
