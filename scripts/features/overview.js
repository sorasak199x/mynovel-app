import { syncActiveNovelFolder } from "./word/drive.js";
import { renderStoryCover } from "./covers.js";
import { data } from "../app/session.js";
import { genreCategories } from "../data/models.js";
import { sectionSaver } from "../data/save.js";
import { checklistStatus, renderLibrary } from "./library.js";
import { requestDeleteConfirmation } from "../ui/dialogs.js";
import { $, escapeHTML } from "../ui/dom.js";

const save = sectionSaver("overview");

function updateProgress() {
  if (!data) return;
  const items = data.checklist.items;
  const count = items.filter(item => item.done).length;
  const percent = items.length ? Math.round((count / items.length) * 100) : 0;
  const current =
    items.find(item => item.id === data.checklist.currentId && !item.done) ||
    items.find(item => !item.done) ||
    null;
  data.checklist.currentId = current?.id ?? null;
  if (data.status !== "เขียนจบแล้ว") data.status = checklistStatus(data);
  $("#progress-count").textContent = `${count} จาก ${items.length} รายการ`;
  $("#progress-percent").textContent = `${percent}%`;
  $("#progress-fill").style.setProperty("--progress", `${percent}%`);
  const label = current
    ? `กำลังทำ · ${current.title?.trim() || "รายการที่ยังไม่มีชื่อ"}`
    : items.length ? "ทำครบทุกข้อแล้ว" : "ยังไม่มีรายการ";
  $("#current-progress").textContent = label;
  const status = $("#status");
  if (status) {
    status.innerHTML = `<option value="__checklist__">${escapeHTML(label)}</option><option value="เขียนจบแล้ว">เขียนจบแล้ว</option>`;
    status.value = data.status === "เขียนจบแล้ว" ? "เขียนจบแล้ว" : "__checklist__";
  }
}

function renderGenreCategories() {
  const selected = new Set(
    $("#genre")
      .value.split("·")
      .map(genre => genre.trim())
      .filter(Boolean)
  );
  const menu = $("#genre-category-menu");
  if (!menu.hasChildNodes()) {
    menu.innerHTML = genreCategories
      .map(
        genre =>
          `<button type="button" class="genre-category" role="option" data-genre-category="${escapeHTML(genre)}" aria-selected="false">${escapeHTML(genre)}<span class="genre-category-check" aria-hidden="true"></span></button>`
      )
      .join("");
  }
  menu.querySelectorAll("[data-genre-category]").forEach(button => {
    const isSelected = selected.has(button.dataset.genreCategory);
    button.classList.toggle("selected", isSelected);
    button.setAttribute("aria-selected", String(isSelected));
    button.querySelector(".genre-category-check").textContent = isSelected ? "✓" : "";
  });
}

function renderChecklist() {
  if (!data) return;
  updateProgress();
  $("#checklist").innerHTML = data.checklist.items.length
    ? data.checklist.items
        .map(
          (item, index) => `
        <div class="checklist-row ${item.done ? "is-done" : ""} ${item.id === data.checklist.currentId ? "is-current" : ""}" data-checklist-row="${escapeHTML(item.id)}">
          <input type="checkbox" aria-label="ทำ ${escapeHTML(item.title)} เสร็จแล้ว" data-checklist-done="${escapeHTML(item.id)}" ${item.done ? "checked" : ""}>
          <input class="checklist-title" aria-label="ชื่อรายการที่ ${index + 1}" data-checklist-title="${escapeHTML(item.id)}" value="${escapeHTML(item.title)}" placeholder="ตั้งชื่อความคืบหน้าหรือตอน">
          <button type="button" ${item.done ? "hidden" : ""} class="current-pill ${item.id === data.checklist.currentId ? "selected" : ""}" data-checklist-current="${escapeHTML(item.id)}">${item.id === data.checklist.currentId ? "กำลังทำ" : "ตั้งเป็นปัจจุบัน"}</button>
          <button type="button" class="checklist-remove" data-checklist-delete="${escapeHTML(item.id)}" aria-label="ลบรายการ">×</button>
        </div>`
        )
        .join("")
    : `<div class="empty-note">เริ่มจากเป้าหมายเล็ก ๆ เช่น วางโครงเรื่อง<br>หรือเขียนตอนแรกให้จบ</div>`;
}

function updateStoryPreview() {
  $("#novel-heading").textContent = data.title || "นิยายไม่มีชื่อ";
  $("#story-genre").textContent = data.genre || "ยังไม่ได้ระบุแนวเรื่อง";
  $("#tagline-count").textContent = `${$("#tagline").value.length} / 300`;
}

export function syncFields() {
  if (!data) return;
  document.querySelectorAll("[data-key]").forEach(input => {
    input.value = data[input.dataset.key] || "";
  });
  renderGenreCategories();
  $("#status").value = data.status === "เขียนจบแล้ว" ? "เขียนจบแล้ว" : "__checklist__";
  renderStoryCover();
  updateStoryPreview();
  renderChecklist();
}

document.querySelectorAll("[data-key]").forEach(input =>
  input.addEventListener("input", () => {
    if (!data) return;
    data[input.dataset.key] = input.value;
    if (input.dataset.key !== "synopsis") updateStoryPreview();
    if (input.dataset.key === "genre") renderGenreCategories();
    if (input.dataset.key === "title") {
      $("#crumb-page").textContent = `${input.value || "นิยายไม่มีชื่อ"} / หน้าหลัก`;
    }
    save();
  })
);

// Coalesce keystrokes, then flush on blur even if the user immediately navigates away.
let folderTimer;
function flushFolderTitle() {
  if (!folderTimer) return;
  clearTimeout(folderTimer);
  folderTimer = null;
  void syncActiveNovelFolder();
}
$("#title").addEventListener("input", () => {
  clearTimeout(folderTimer);
  const project = data;
  folderTimer = setTimeout(() => {
    if (project === data) flushFolderTitle();
    else folderTimer = null;
  }, 900);
});
$("#title").addEventListener("change", flushFolderTitle);

$("#genre-picker-toggle").addEventListener("click", () => {
  const picker = $("#genre-picker");
  const menu = $("#genre-category-menu");
  const expanded = $("#genre-picker-toggle").getAttribute("aria-expanded") === "true";
  $("#genre-picker-toggle").setAttribute("aria-expanded", String(!expanded));
  picker.classList.toggle("open", !expanded);
  menu.hidden = expanded;
});

$("#genre-category-menu").addEventListener("click", event => {
  const button = event.target.closest("[data-genre-category]");
  if (!button) return;
  const genres = $("#genre")
    .value.split("·")
    .map(genre => genre.trim())
    .filter(Boolean);
  const selected = button.dataset.genreCategory;
  const updated = genres.includes(selected) ? genres.filter(genre => genre !== selected) : [...genres, selected];
  $("#genre").value = updated.join(" · ");
  $("#genre").dispatchEvent(new Event("input", { bubbles: true }));
});

document.addEventListener("click", event => {
  if (event.target.closest("#genre-picker")) return;
  $("#genre-picker").classList.remove("open");
  $("#genre-category-menu").hidden = true;
  $("#genre-picker-toggle").setAttribute("aria-expanded", "false");
});

$("#status").addEventListener("change", () => {
  if (!data) return;
  data.status = $("#status").value === "เขียนจบแล้ว" ? "เขียนจบแล้ว" : checklistStatus({ ...data, status: "" });
  updateProgress();
  renderLibrary();
  save();
});

$("#checklist").addEventListener("input", event => {
  const input = event.target.closest("[data-checklist-title]");
  if (!input || !data) return;
  const item = data.checklist.items.find(entry => entry.id === input.dataset.checklistTitle);
  if (!item) return;
  item.title = input.value;
  input.closest(".checklist-row").querySelector("input[type=checkbox]").setAttribute("aria-label", `ทำ ${item.title} เสร็จแล้ว`);
  updateProgress();
  save();
});

$("#checklist").addEventListener("change", event => {
  const checkbox = event.target.closest("[data-checklist-done]");
  if (!checkbox || !data) return;
  const item = data.checklist.items.find(entry => entry.id === checkbox.dataset.checklistDone);
  if (!item) return;
  item.done = checkbox.checked;
  renderChecklist();
  save();
});

$("#checklist").addEventListener("click", event => {
  if (!data) return;
  const currentButton = event.target.closest("[data-checklist-current]");
  const deleteButton = event.target.closest("[data-checklist-delete]");
  if (currentButton) data.checklist.currentId = currentButton.dataset.checklistCurrent;
  if (deleteButton) {
    const id = deleteButton.dataset.checklistDelete;
    const item = data.checklist.items.find(entry => entry.id === id);
    if (!item) return;
    requestDeleteConfirmation(
      `ลบรายการ “${item.title || "รายการที่ยังไม่มีชื่อ"}” ออกจากเช็กลิสต์หรือไม่?`,
      () => {
        data.checklist.items = data.checklist.items.filter(entry => entry.id !== id);
        if (data.checklist.currentId === id) data.checklist.currentId = data.checklist.items[0]?.id || null;
        renderChecklist();
        save();
      },
      "ลบรายการเช็กลิสต์?",
      "ลบรายการ"
    );
  }
  if (currentButton) {
    renderChecklist();
    save();
  }
});

$("#add-checklist-item").addEventListener("click", () => {
  if (!data) return;
  const item = { id: `task-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, title: "", done: false };
  data.checklist.items.push(item);
  if (!data.checklist.currentId) data.checklist.currentId = item.id;
  renderChecklist();
  save();
  $(`[data-checklist-title="${item.id}"]`)?.focus();
});
