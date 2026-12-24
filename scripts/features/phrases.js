import { data } from "../app/session.js";
import { parsePhraseTags, tagSeparator } from "../data/models.js";
import { sectionSaver } from "../data/save.js";
import { requestDeleteConfirmation } from "../ui/dialogs.js";
import { $, escapeHTML } from "../ui/dom.js";
import { refreshCustomSelect } from "../ui/selects.js";
import { copyEntry, lexIcon, pagedList } from "../ui/lexicon.js";
import { phraseMatches, searchKey } from "./lexicon-utils.js";

const save = sectionSaver("phrases");
const search = $("#phrase-search");
const categorySelect = $("#phrase-category-select");
const categoryDialog = $("#phrase-category-dialog");
const entryDialog = $("#phrase-entry-dialog");
const destination = $("#phrase-destination");
const list = $("#phrase-entry-list");
const results = pagedList(list, $("#phrase-more"), phraseHTML);
const categories = () => data?.phraseLibrary.categories || [];
const findCategory = id => categories().find(category => category.id === id);
const categoryName = category => category.name || "หมวดที่ยังไม่มีชื่อ";
let active = "", owner = null, searchTimer;

function phraseHTML({ category, entry, color }) {
  const tags = (entry.tags || []).map(tag =>
    `<button class="lex-tag" data-tag="${escapeHTML(tag)}">#${escapeHTML(tag)}</button>`
  ).join("");
  return `<article class="lex-phrase" data-color="${color}" data-category="${escapeHTML(category.id)}">
    <div class="lex-phrase-heading">
      <span class="lex-quote" aria-hidden="true">“</span>
      <button data-folder="${escapeHTML(category.id)}">${escapeHTML(categoryName(category))}</button>
      <button data-copy title="คัดลอกสำนวน" aria-label="คัดลอกสำนวน">${lexIcon("copy")}</button>
      <button data-edit-phrase title="แก้ไขสำนวน หมวด และแท็ก" aria-label="แก้ไขสำนวน หมวด และแท็ก">${lexIcon("edit")}</button>
    </div>
    <textarea data-phrase-entry="${escapeHTML(entry.id)}" rows="2" maxlength="4000" aria-label="ข้อความสำนวน" placeholder="พิมพ์สำนวน">
${escapeHTML(entry.text)}</textarea>
    <div class="lex-tags">${tags || '<button data-edit-phrase>+ เพิ่มแท็ก</button>'}</div>
  </article>`;
}

function emptyState(query, category) {
  let title = "เก็บถ้อยคำที่อยากใช้ในเรื่องนี้", hint = "สร้างหมวดแรก เช่น บทสนทนา อารมณ์ หรือบรรยากาศ";
  let action = "เพิ่มหมวดแรก", target = "add-phrase-category";
  if (query) {
    title = "ไม่พบสำนวนที่ค้นหา";
    hint = "ลองใช้คำสั้นลง หรือค้นหาด้วยชื่อหมวดและแท็ก";
    action = "ล้างการค้นหา";
    target = "clear-phrase-search";
  } else if (categories().length) {
    title = category ? "หมวดนี้ยังไม่มีสำนวน" : "ยังไม่มีสำนวน";
    hint = "บันทึกถ้อยคำที่ชอบ แล้วใส่แท็กไว้ค้นหาครั้งหน้า";
    action = "เพิ่มสำนวนแรก";
    target = "add-phrase-entry";
  }
  return `<div class="lex-empty">${lexIcon(query ? "search" : "folderPlus")}<strong>${title}</strong>
    <span>${hint}</span><button class="lex-action" data-empty-action="${target}">${action}</button></div>`;
}

function showResults() {
  clearTimeout(searchTimer);
  const query = searchKey(search.value);
  const category = query ? null : findCategory(active);
  const rows = [];
  categories().forEach((group, index) => {
    if (category && group !== category) return;
    for (let i = group.entries.length - 1; i >= 0; i--) {
      const entry = group.entries[i];
      if (phraseMatches(group, entry, query)) rows.push({ category: group, entry, color: index % 5 });
    }
  });
  $("#phrase-results-title").textContent = query ? "ผลการค้นหาทุกหมวด" : category ? categoryName(category) : "สำนวนทั้งหมด";
  $("#phrase-search-status").textContent = rows.length + " รายการ";
  $("#clear-phrase-search").hidden = !query;
  $("#phrase-category-control").hidden = !category;
  const selected = category?.id || "";
  for (const button of $("#phrase-folders").children)
    button.setAttribute("aria-pressed", String(button.dataset.folder === selected));
  if (categorySelect.value !== selected) {
    categorySelect.value = selected;
    refreshCustomSelect(categorySelect);
  }
  results.show(rows, emptyState(query, category));
}

export function renderPhraseLibrary() {
  if (!data) return;
  if (owner !== data.id) {
    owner = data.id;
    search.value = "";
    active = "";
  }
  if (!findCategory(active)) active = "";
  const groups = categories();
  const count = groups.reduce((total, category) => total + category.entries.length, 0);
  $("#phrase-total").textContent = count + " สำนวน";
  $("#phrase-category-count").textContent = groups.length;
  $("#add-phrase-entry").disabled = !groups.length;
  const folders = [{ id: "", name: "ทั้งหมด", count }, ...groups.map(category => ({
    id: category.id, name: categoryName(category), count: category.entries.length,
  }))];
  $("#phrase-folders").innerHTML = folders.map(({ id, name, count }, i) =>
    `<button data-folder="${escapeHTML(id)}" data-color="${(i - 1) % 5}" title="${escapeHTML(name)}">
      ${lexIcon(i ? "folder" : "grid")}<span>${escapeHTML(name)}</span><small>${count}</small>
    </button>`
  ).join("");
  categorySelect.replaceChildren(...folders.map(({ name, id }) => new Option(name, id)));
  categorySelect.disabled = !groups.length;
  showResults();
}

export function cancelPhraseRenderQueue() {
  clearTimeout(searchTimer);
  results.clear();
  categoryDialog.close();
  entryDialog.close();
}

function chooseFolder(id) {
  active = id;
  search.value = "";
  showResults();
}

$("#phrase-folders").addEventListener("click", event => {
  const folder = event.target.closest("[data-folder]");
  if (folder) chooseFolder(folder.dataset.folder);
});
categorySelect.addEventListener("change", () => chooseFolder(categorySelect.value));
$("#clear-phrase-search").addEventListener("click", () => chooseFolder(active));
search.addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(showResults, 120);
});

$(".lex-views").addEventListener("click", event => {
  const choice = event.target.closest("[data-view]");
  if (!choice) return;
  list.dataset.layout = choice.dataset.view;
  for (const button of choice.parentElement.children) button.setAttribute("aria-pressed", String(choice === button));
});

function editCategory(category) {
  categoryDialog.dataset.id = category?.id || "";
  $("#phrase-category-dialog-title").textContent = category ? "เปลี่ยนชื่อหมวด" : "เพิ่มหมวดสำนวน";
  $("#save-phrase-category").textContent = category ? "บันทึกชื่อ" : "เพิ่มหมวด";
  $("#phrase-category-name").value = category?.name || "";
  categoryDialog.showModal();
  $("#phrase-category-name").focus();
}
$("#add-phrase-category").onclick = () => editCategory();
$("#rename-phrase-category").onclick = () => editCategory(findCategory(active));
$("#close-phrase-category-dialog").onclick = $("#cancel-phrase-category-dialog").onclick = () => categoryDialog.close();

$("#phrase-category-form").addEventListener("submit", event => {
  event.preventDefault();
  const name = $("#phrase-category-name").value.trim();
  if (!data || !name) return;
  const existing = findCategory(categoryDialog.dataset.id);
  if (existing) existing.name = name;
  else {
    active = "phrase-category-" + crypto.randomUUID();
    categories().push({ id: active, name, entries: [] });
  }
  search.value = "";
  save();
  categoryDialog.close();
  renderPhraseLibrary();
});

$("#delete-phrase-category").onclick = () => {
  const category = findCategory(active);
  if (!category) return;
  requestDeleteConfirmation(
    `ลบหมวด “${categoryName(category)}” พร้อมสำนวน ${category.entries.length} รายการในหมวดนี้อย่างถาวรหรือไม่?`,
    () => {
      if (!categories().includes(category)) return;
      data.phraseLibrary.categories = categories().filter(item => item !== category);
      active = "";
      save();
      renderPhraseLibrary();
    },
    "ลบหมวดสำนวน?", "ลบหมวดและสำนวน"
  );
};

const tagInput = $("#phrase-entry-tags");
const suggestions = $("#phrase-tag-options");
let tagPool = new Map();
let highlighted = -1;

function prepareTags() {
  tagPool.clear();
  for (const category of categories()) {
    for (const entry of category.entries) {
      for (const tag of entry.tags || []) tagPool.set(searchKey(tag), tag);
    }
  }
  hideSuggestions();
}

function hideSuggestions() {
  highlighted = -1;
  suggestions.replaceChildren();
  suggestions.hidden = true;
  tagInput.setAttribute("aria-expanded", "false");
  tagInput.removeAttribute("aria-activedescendant");
}

function currentTag() {
  const value = tagInput.value;
  let start = tagInput.selectionStart, end = tagInput.selectionEnd;
  while (start && !tagSeparator.test(value[start - 1])) start--;
  while (end < value.length && !tagSeparator.test(value[end])) end++;
  return { start, end, prefix: searchKey(value.slice(start, tagInput.selectionStart)) };
}

function suggestTags() {
  hideSuggestions();
  const { start, end, prefix } = currentTag();
  const value = tagInput.value;
  const used = new Set(parsePhraseTags(value.slice(0, start) + " " + value.slice(end)).map(searchKey));
  for (const [key, tag] of tagPool) {
    if (!key.startsWith(prefix) || used.has(key) || key === prefix) continue;
    const replacement = tag + (end === value.length ? " " : "");
    if (value.length - (end - start) + replacement.length > tagInput.maxLength) continue;
    const option = document.createElement("button");
    option.type = "button";
    option.tabIndex = -1;
    option.id = "phrase-option-" + suggestions.childElementCount;
    option.setAttribute("role", "option");
    option.setAttribute("aria-selected", "false");
    option.textContent = tag;
    option.onmousedown = event => event.preventDefault();
    option.onclick = () => {
      tagInput.setRangeText(replacement, start, end, "end");
      tagInput.focus();
      hideSuggestions();
    };
    suggestions.append(option);
    if (suggestions.childElementCount === 6) break;
  }
  suggestions.hidden = !suggestions.childElementCount;
  tagInput.setAttribute("aria-expanded", String(!suggestions.hidden));
}

tagInput.addEventListener("focus", suggestTags);
tagInput.addEventListener("click", suggestTags);
tagInput.addEventListener("input", event => { if (!event.isComposing) suggestTags(); });
tagInput.addEventListener("compositionend", suggestTags);
tagInput.addEventListener("keyup", event => {
  if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) suggestTags();
});
tagInput.addEventListener("blur", event => {
  if (!suggestions.contains(event.relatedTarget)) hideSuggestions();
});
tagInput.addEventListener("keydown", event => {
  if (event.isComposing || suggestions.hidden) return;
  const options = suggestions.children;
  if (event.key === "Escape") {
    event.preventDefault();
    hideSuggestions();
  } else if (event.key === "Enter" && highlighted >= 0) {
    event.preventDefault();
    options[highlighted].click();
  } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    const step = event.key === "ArrowDown" ? 1 : -1;
    highlighted = ((highlighted < 0 && step < 0 ? 0 : highlighted) + step + options.length) % options.length;
    for (const option of options) option.setAttribute("aria-selected", String(option === options[highlighted]));
    tagInput.setAttribute("aria-activedescendant", options[highlighted].id);
    options[highlighted].scrollIntoView({ block: "nearest" });
  }
});

function editPhrase(category, entry) {
  if (!categories().length) return;
  entryDialog.dataset.category = category?.id || "";
  entryDialog.dataset.entry = entry?.id || "";
  $("#phrase-entry-dialog-title").textContent = entry ? "แก้ไขสำนวน" : "เพิ่มสำนวน";
  $("#delete-phrase-entry").hidden = !entry;
  const selected = category?.id || active || categories()[0].id;
  destination.replaceChildren(...categories().map(group =>
    new Option(categoryName(group), group.id, false, selected === group.id)
  ));
  $("#phrase-entry-text").value = entry?.text || "";
  prepareTags();
  tagInput.value = (entry?.tags || []).join(" ");
  entryDialog.showModal();
  $("#phrase-entry-text").focus();
}
$("#add-phrase-entry").onclick = () => editPhrase();
$("#close-phrase-entry-dialog").onclick = $("#cancel-phrase-entry-dialog").onclick = () => entryDialog.close();

$("#phrase-entry-form").addEventListener("submit", event => {
  event.preventDefault();
  const target = findCategory(destination.value);
  const text = $("#phrase-entry-text").value;
  if (!target || !text.trim()) return;
  const source = findCategory(entryDialog.dataset.category);
  const entry = source?.entries.find(item => item.id === entryDialog.dataset.entry);
  if (entryDialog.dataset.entry && !entry) return;
  const saved = entry || { id: "phrase-entry-" + crypto.randomUUID() };
  saved.text = text;
  saved.tags = parsePhraseTags(tagInput.value);
  if (source !== target) {
    if (source) source.entries.splice(source.entries.indexOf(entry), 1);
    target.entries.push(saved);
    active = target.id;
    search.value = "";
  }
  save();
  entryDialog.close();
  // Editing a card in place should not jump back to the first page of a large collection.
  if (entry && source === target && phraseMatches(source, entry, searchKey(search.value))) {
    const field = [...list.querySelectorAll("[data-phrase-entry]")].find(el =>
      el.dataset.phraseEntry === entry.id && el.closest("article").dataset.category === source.id
    );
    if (field) {
      field.closest("article").outerHTML = phraseHTML({ category: source, entry, color: categories().indexOf(source) % 5 });
      return;
    }
  }
  renderPhraseLibrary();
});

$("#delete-phrase-entry").onclick = () => {
  const group = findCategory(entryDialog.dataset.category);
  const entry = group?.entries.find(item => item.id === entryDialog.dataset.entry);
  if (!entry) return;
  requestDeleteConfirmation("ลบสำนวนนี้ออกจากคลังหรือไม่?", () => {
    if (!categories().includes(group)) return;
    group.entries = group.entries.filter(item => item !== entry);
    save();
    entryDialog.close();
    renderPhraseLibrary();
  }, "ลบสำนวน?", "ลบสำนวน");
};

function entryFor(field) {
  const category = findCategory(field.closest("article").dataset.category);
  const entry = category?.entries.find(item => item.id === field.dataset.phraseEntry);
  return { category, entry };
}

list.addEventListener("input", event => {
  const field = event.target.closest("[data-phrase-entry]");
  if (!field) return;
  const { entry } = entryFor(field);
  if (!entry) return;
  entry.text = field.value;
  save(800);
});
list.addEventListener("change", event => {
  if (event.target.matches("[data-phrase-entry]")) save();
});

list.addEventListener("click", event => {
  const button = event.target.closest("button");
  if (!button) return;
  const { tag, folder, emptyAction } = button.dataset;
  if (emptyAction) return document.getElementById(emptyAction).click();
  if (folder) return chooseFolder(folder);
  if (tag) {
    search.value = "#" + tag;
    return showResults();
  }
  const field = button.closest("article").querySelector("textarea");
  if (button.hasAttribute("data-copy")) return copyEntry(button, field, "#phrases");
  const { category, entry } = entryFor(field);
  if (entry) editPhrase(category, entry);
});
