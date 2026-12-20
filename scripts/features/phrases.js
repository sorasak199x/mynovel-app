import { data } from "../app/session.js";
import { parsePhraseTags } from "../data/models.js";
import { sectionSaver } from "../data/save.js";
import { requestDeleteConfirmation } from "../ui/dialogs.js";
import { $, escapeHTML } from "../ui/dom.js";
import { refreshCustomSelect } from "../ui/selects.js";

const save = sectionSaver("phrases");

let activePhraseCategoryId = null;
let phraseSearchCacheQuery = null;
let phraseSearchMatches = [];
let phraseSearchVisibleCount = 40;
let phraseRenderedEntryIds = new Set();
let phraseRenderGeneration = 0;
let phraseRenderTask = 0;
let phraseRenderTaskIsIdle = false;
let phraseSearchTimer = 0;

export function renderPhraseLibrary() {
  if (!data) return;
  phraseSearchCacheQuery = null;
  const categories = data.phraseLibrary.categories;
  if (!categories.some(category => category.id === activePhraseCategoryId))
    activePhraseCategoryId = categories[0]?.id || null;
  const activeCategory = categories.find(category => category.id === activePhraseCategoryId) || null;
  const categorySelect = $("#phrase-category-select");
  categorySelect.innerHTML = categories.length
    ? categories
        .map(
          category =>
            `<option value="${escapeHTML(category.id)}">${escapeHTML(category.name || "หมวดที่ยังไม่มีชื่อ")}</option>`
        )
        .join("")
    : `<option value="">ยังไม่มีหมวดหมู่</option>`;
  categorySelect.value = activeCategory?.id || "";
  categorySelect.disabled = !activeCategory;
  refreshCustomSelect(categorySelect);
  const categoryOptions = $("#phrase-category-options");
  categoryOptions.hidden = !activeCategory;
  categoryOptions.open = false;
  const categoryLabel = activeCategory?.name || "หมวดที่ยังไม่มีชื่อ";
  const categoryMenuTrigger = $("#phrase-category-menu-trigger");
  categoryMenuTrigger.setAttribute("aria-label", activeCategory ? `จัดการหมวด ${categoryLabel}` : "จัดการหมวดสำนวน");
  categoryMenuTrigger.title = activeCategory ? `จัดการหมวด ${categoryLabel}` : "จัดการหมวดสำนวน";
  $("#rename-phrase-category").dataset.renamePhraseCategory = activeCategory?.id || "";
  $("#delete-phrase-category").dataset.deletePhraseCategory = activeCategory?.id || "";
  $("#add-phrase-entry").disabled = !activeCategory;
  $("#add-phrase-entry-floating").disabled = !activeCategory;
  renderPhraseLibraryEntries();
}

function resizePhraseEntry(textarea) {
  textarea.style.height = "auto";
  textarea.style.height = `${Math.max(textarea.scrollHeight, 40)}px`;
}

function resizePhraseEntries(root = $("#phrase-entry-list")) {
  root.querySelectorAll(".phrase-entry-text").forEach(resizePhraseEntry);
}

export function cancelPhraseRenderQueue() {
  phraseRenderGeneration++;
  if (!phraseRenderTask) return;
  if (phraseRenderTaskIsIdle && typeof window.cancelIdleCallback === "function")
    window.cancelIdleCallback(phraseRenderTask);
  else window.clearTimeout(phraseRenderTask);
  phraseRenderTask = 0;
}

function schedulePhraseRender(generation) {
  if (phraseRenderTask) return;
  const renderNextBatch = () => {
    phraseRenderTask = 0;
    if (generation !== phraseRenderGeneration) return;
    renderPhraseLibraryEntries(false);
  };
  if (typeof window.requestIdleCallback === "function") {
    phraseRenderTaskIsIdle = true;
    phraseRenderTask = window.requestIdleCallback(renderNextBatch, { timeout: 250 });
  } else {
    phraseRenderTaskIsIdle = false;
    phraseRenderTask = window.setTimeout(renderNextBatch, 50);
  }
}

function phraseEntryCardHTML(category, entry, index, showCategory) {
  return `<article class="phrase-entry-card">
        <div class="phrase-entry-heading"><span>${showCategory ? `${escapeHTML(category.name || "หมวดที่ยังไม่มีชื่อ")} · ` : ""}สำนวน ${index + 1}</span><input type="text" class="phrase-entry-tags" data-phrase-entry-tags="${escapeHTML(entry.id)}" data-phrase-category="${escapeHTML(category.id)}" maxlength="300" aria-label="แท็กสำนวนที่ ${index + 1}" placeholder="แท็ก" value="${escapeHTML((entry.tags || []).join(", "))}"><button type="button" class="phrase-entry-delete" data-delete-phrase-entry="${escapeHTML(entry.id)}" aria-label="ลบสำนวนที่ ${index + 1}">ลบสำนวน</button></div>
        <textarea class="phrase-entry-text" rows="1" data-phrase-entry="${escapeHTML(entry.id)}" data-phrase-category="${escapeHTML(category.id)}" maxlength="4000" aria-label="ข้อความสำนวนที่ ${index + 1}" placeholder="พิมพ์สำนวนหรือข้อความที่อยากเก็บไว้เป็นเรฟ">${escapeHTML(entry.text)}</textarea>
      </article>`;
}

function phraseEntriesForCurrentView(query, categories, activeCategory) {
  if (query) {
    if (phraseSearchCacheQuery !== query) {
      phraseSearchCacheQuery = query;
      phraseSearchMatches = categories.flatMap(category =>
        category.entries
          .map((entry, index) => ({ category, entry, index }))
          .filter(({ category, entry }) =>
            `${category.name} ${entry.text} ${(entry.tags || []).join(" ")}`.toLocaleLowerCase().includes(query)
          )
      );
    }
    return phraseSearchMatches;
  }
  phraseSearchCacheQuery = null;
  return activeCategory
    ? activeCategory.entries.map((entry, index) => ({ category: activeCategory, entry, index }))
    : null;
}

function renderPhraseLibraryEntries(reset = true) {
  if (!data) return;
  const categories = data.phraseLibrary.categories;
  const query = $("#phrase-search").value.trim().toLocaleLowerCase();
  const activeCategory = categories.find(category => category.id === activePhraseCategoryId) || null;
  const list = $("#phrase-entry-list");
  const status = $("#phrase-search-status");
  const entries = phraseEntriesForCurrentView(query, categories, activeCategory);
  if (query) {
    status.hidden = false;
    status.textContent = `${entries.length} รายการ`;
  } else status.hidden = true;
  if (reset) {
    cancelPhraseRenderQueue();
    phraseSearchVisibleCount = 0;
    phraseRenderedEntryIds = new Set();
    list.replaceChildren();
  }
  if (!entries) {
    if (reset) list.innerHTML = `<div class="phrase-empty-state">เลือกหรือสร้างหมวดหมู่เพื่อดูสำนวนที่บันทึกไว้</div>`;
    return;
  }
  if (!entries.length) {
    if (reset)
      list.innerHTML = query
        ? `<div class="phrase-empty-state">ไม่พบสำนวนที่ตรงกับ “${escapeHTML(query)}”</div>`
        : `<div class="phrase-empty-state">หมวด “${escapeHTML(activeCategory.name || "หมวดที่ยังไม่มีชื่อ")}” ยังไม่มีสำนวน<br>กด “เพิ่มสำนวน” เพื่อเก็บข้อความแรก</div>`;
    return;
  }
  const start = phraseSearchVisibleCount;
  const end = Math.min(start + (reset ? 40 : 20), entries.length);
  const batch = entries.slice(start, end).filter(({ entry }) => !phraseRenderedEntryIds.has(entry.id));
  if (batch.length) {
    const wrapper = document.createElement("div");
    wrapper.innerHTML = batch
      .map(({ category, entry, index }) => phraseEntryCardHTML(category, entry, index, Boolean(query)))
      .join("");
    const cards = [...wrapper.children];
    const fragment = document.createDocumentFragment();
    cards.forEach(card => fragment.append(card));
    const pending = list.querySelector("[data-phrase-entry-pending]");
    list.insertBefore(fragment, pending || null);
    batch.forEach(({ entry }) => phraseRenderedEntryIds.add(entry.id));
    cards.forEach(resizePhraseEntries);
  }
  phraseSearchVisibleCount = end;
  if (end < entries.length) schedulePhraseRender(phraseRenderGeneration);
}

const phraseCategoryDialog = $("#phrase-category-dialog");
const closePhraseCategoryDialog = () => phraseCategoryDialog.close();

$("#add-phrase-category").addEventListener("click", () => {
  $("#phrase-category-form").reset();
  phraseCategoryDialog.dataset.categoryId = "";
  $("#phrase-category-dialog-title").textContent = "เพิ่มหมวดสำนวน";
  $("#save-phrase-category").textContent = "เพิ่มหมวด";
  phraseCategoryDialog.showModal();
  $("#phrase-category-name").focus();
});

$("#close-phrase-category-dialog").addEventListener("click", closePhraseCategoryDialog);

$("#cancel-phrase-category-dialog").addEventListener("click", closePhraseCategoryDialog);

$("#phrase-category-form").addEventListener("submit", event => {
  event.preventDefault();
  if (!data) return;
  const name = $("#phrase-category-name").value.trim();
  if (!name) return;
  const categoryId = phraseCategoryDialog.dataset.categoryId;
  const existing = data.phraseLibrary.categories.find(category => category.id === categoryId);
  if (existing) existing.name = name;
  else {
    const category = {
      id: `phrase-category-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name,
      entries: [],
    };
    data.phraseLibrary.categories.push(category);
    activePhraseCategoryId = category.id;
  }
  $("#phrase-search").value = "";
  save();
  closePhraseCategoryDialog();
  renderPhraseLibrary();
});

const phraseEntryDialog = $("#phrase-entry-dialog");
const phraseEntryText = $("#phrase-entry-text");
const closePhraseEntryDialog = () => phraseEntryDialog.close();
const openPhraseEntryDialog = () => {
  if (!data?.phraseLibrary.categories.some(category => category.id === activePhraseCategoryId)) return;
  $("#phrase-entry-form").reset();
  resizePhraseEntry(phraseEntryText);
  phraseEntryDialog.showModal();
  phraseEntryText.focus();
};

$("#add-phrase-entry").addEventListener("click", openPhraseEntryDialog);

$("#add-phrase-entry-floating").addEventListener("click", openPhraseEntryDialog);

phraseEntryText.addEventListener("input", () => resizePhraseEntry(phraseEntryText));

$("#close-phrase-entry-dialog").addEventListener("click", closePhraseEntryDialog);

$("#cancel-phrase-entry-dialog").addEventListener("click", closePhraseEntryDialog);

$("#phrase-entry-form").addEventListener("submit", event => {
  event.preventDefault();
  if (!data) return;
  const category = data.phraseLibrary.categories.find(item => item.id === activePhraseCategoryId);
  const text = $("#phrase-entry-text").value;
  const tags = parsePhraseTags($("#phrase-entry-tags").value);
  if (!category || !text.trim()) return;
  const wasSearching = Boolean($("#phrase-search").value.trim());
  const entry = { id: `phrase-entry-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, text, tags };
  category.entries.push(entry);
  $("#phrase-search").value = "";
  phraseSearchCacheQuery = null;
  save();
  closePhraseEntryDialog();
  if (wasSearching) renderPhraseLibrary();
  if (!phraseRenderedEntryIds.has(entry.id)) {
    const entryHTML = phraseEntryCardHTML(category, entry, category.entries.length - 1, false);
    const wrapper = document.createElement("div");
    wrapper.innerHTML = entryHTML;
    const card = wrapper.firstElementChild;
    card.dataset.phraseEntryPending = "";
    $("#phrase-entry-list").querySelector(".phrase-empty-state")?.remove();
    const list = $("#phrase-entry-list");
    const pending = list.querySelector("[data-phrase-entry-pending]");
    list.insertBefore(card, pending || null);
    phraseRenderedEntryIds.add(entry.id);
    resizePhraseEntries(card);
    if (phraseSearchVisibleCount < category.entries.length) schedulePhraseRender(phraseRenderGeneration);
  }
  $(`[data-phrase-entry="${entry.id}"]`)?.focus();
});

$("#phrase-category-select").addEventListener("change", event => {
  const category = data?.phraseLibrary.categories.find(item => item.id === event.target.value);
  if (!category) return;
  activePhraseCategoryId = category.id;
  $("#phrase-search").value = "";
  renderPhraseLibrary();
});

$("#phrase-category-control").addEventListener("click", event => {
  if (!data) return;
  const rename = event.target.closest("[data-rename-phrase-category]");
  if (rename) {
    const category = data.phraseLibrary.categories.find(item => item.id === rename.dataset.renamePhraseCategory);
    if (!category) return;
    rename.closest("details").open = false;
    phraseCategoryDialog.dataset.categoryId = category.id;
    $("#phrase-category-dialog-title").textContent = "เปลี่ยนชื่อหมวด";
    $("#save-phrase-category").textContent = "บันทึกชื่อ";
    $("#phrase-category-name").value = category.name;
    phraseCategoryDialog.showModal();
    $("#phrase-category-name").focus();
    return;
  }
  const remove = event.target.closest("[data-delete-phrase-category]");
  if (remove) {
    const category = data.phraseLibrary.categories.find(item => item.id === remove.dataset.deletePhraseCategory);
    if (!category) return;
    remove.closest("details").open = false;
    requestDeleteConfirmation(
      `เมื่อลบหมวด “${category.name || "หมวดที่ยังไม่มีชื่อ"}” สำนวน ${category.entries.length} รายการในหมวดนี้จะถูกลบไปด้วย และไม่สามารถกู้คืนได้`,
      () => {
        data.phraseLibrary.categories = data.phraseLibrary.categories.filter(item => item.id !== category.id);
        if (activePhraseCategoryId === category.id) activePhraseCategoryId = null;
        save();
        renderPhraseLibrary();
      },
      "ลบหมวดสำนวน?",
      "ลบหมวดและสำนวน"
    );
  }
});

let phraseSearchFrame = 0;

$("#phrase-search").addEventListener("input", () => {
  if (phraseSearchFrame) cancelAnimationFrame(phraseSearchFrame);
  window.clearTimeout(phraseSearchTimer);
  cancelPhraseRenderQueue();
  phraseSearchTimer = window.setTimeout(() => {
    phraseSearchFrame = requestAnimationFrame(() => {
      phraseSearchFrame = 0;
      renderPhraseLibraryEntries();
    });
  }, 160);
});

$("#phrase-entry-list").addEventListener("input", event => {
  const tagsInput = event.target.closest("[data-phrase-entry-tags]");
  if (tagsInput) {
    const category = data?.phraseLibrary.categories.find(item => item.id === tagsInput.dataset.phraseCategory);
    const entry = category?.entries.find(item => item.id === tagsInput.dataset.phraseEntryTags);
    if (!entry) return;
    entry.tags = parsePhraseTags(tagsInput.value);
    phraseSearchCacheQuery = null;
    save(800);
    return;
  }
  const input = event.target.closest("[data-phrase-entry]");
  if (!(input instanceof HTMLTextAreaElement)) return;
  resizePhraseEntry(input);
  const category = data?.phraseLibrary.categories.find(item => item.id === input?.dataset.phraseCategory);
  const entry = category?.entries.find(item => item.id === input?.dataset.phraseEntry);
  if (!entry) return;
  entry.text = input.value;
  phraseSearchCacheQuery = null;
  save(800);
});

$("#phrase-entry-list").addEventListener("change", event => {
  if (event.target.closest("[data-phrase-entry],[data-phrase-entry-tags]")) save();
});

$("#phrase-entry-list").addEventListener("click", event => {
  const remove = event.target.closest("[data-delete-phrase-entry]");
  const category = data?.phraseLibrary.categories.find(item =>
    item.entries.some(entry => entry.id === remove?.dataset.deletePhraseEntry)
  );
  const entry = category?.entries.find(item => item.id === remove?.dataset.deletePhraseEntry);
  if (!entry) return;
  requestDeleteConfirmation(
    "ลบสำนวนนี้ออกจากคลังหรือไม่?",
    () => {
      category.entries = category.entries.filter(item => item.id !== entry.id);
      save();
      renderPhraseLibrary();
    },
    "ลบสำนวน?",
    "ลบสำนวน"
  );
});
