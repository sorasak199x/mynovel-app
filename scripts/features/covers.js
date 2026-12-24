import { authGeneration, data, libraryStore, workspace } from "../app/session.js";
import { coverIndex, coverPresets, isCoverPhoto } from "../data/covers.js";
import { save } from "../data/save.js";
import { clearCrop, croppedPhoto, readCoverFile, showCrop, toggleCrop } from "../ui/cover-crop.js";
import { $ } from "../ui/dom.js";

const dialog = $("#cover-dialog");
const apply = $("#apply-cover");
const message = $("#cover-message");
const preview = $("#cover-preview");
const jobs = new WeakMap();
let editing;
let revision = 0;

function preset(node, index) {
  jobs.delete(node);
  node.style.setProperty("--jacket", index);
  node.replaceChildren();
}

function photo(node, src) {
  const image = new Image();
  image.alt = "";
  image.decoding = "async";
  image.onerror = () => image.remove();
  image.src = src;
  node.replaceChildren(image);
}

async function loadPhoto(node) {
  const job = jobs.get(node);
  if (!job) return;
  const { store, ref } = job;
  try {
    const src = await store.read(ref);
    if (jobs.get(node) !== job || !store.current() || !node.isConnected) return;
    if (!isCoverPhoto(src)) throw new Error();
    photo(node, src);
  } catch {
    // A missing photo must not block access to the novel.
    if (jobs.get(node) === job && store.current() && node === preview && dialog.open) {
      message.textContent = "โหลดรูปปกเดิมไม่ได้ ลองเปิดอีกครั้งหรือเลือกปกใหม่";
    }
  }
}

const shelf = new IntersectionObserver(entries => {
  for (const { target, isIntersecting } of entries) {
    if (!isIntersecting) continue;
    shelf.unobserve(target);
    void loadPhoto(target);
  }
}, { rootMargin: "180px" });

function renderCover(node, project, index, lazy = false) {
  preset(node, coverIndex(project.cover, index));
  if (isCoverPhoto(project.cover)) {
    photo(node, project.cover);
    return;
  }
  const ref = libraryStore?.coverRef(project);
  if (!ref) return;
  jobs.set(node, { store: libraryStore, ref });
  if (lazy) shelf.observe(node);
  else void loadPhoto(node);
}

export function renderShelfCovers(cards) {
  shelf.disconnect();
  $("#novel-grid").querySelectorAll(".book-jacket").forEach((node, index) => {
    renderCover(node, cards[index], index, true);
  });
}

export function renderStoryCover() {
  if (data) renderCover($("#story-cover"), data, workspace.projects.indexOf(data));
}

$("#cover-presets").innerHTML = coverPresets.map(({ id, name }, index) => `
  <label>
    <input type="radio" name="novel-cover" value="${id}">
    <span class="book-jacket" style="--jacket:${index}" aria-hidden="true"></span>
    <span>${name}</span>
  </label>`).join("");
const choices = Array.from(dialog.querySelectorAll('[name="novel-cover"]'));

function openPicker(project, trigger) {
  if (!project || dialog.open) return;
  const index = workspace.projects.indexOf(project);
  const hasPhoto = isCoverPhoto(project.cover) || libraryStore?.coverRef(project);
  editing = { project, generation: authGeneration, trigger, hasPhoto, changed: false };
  const selected = hasPhoto ? -1 : coverIndex(project.cover, index);
  choices.forEach((choice, i) => { choice.checked = i === selected; });
  $("#cover-book").textContent = project.title || "นิยายไม่มีชื่อ";
  $("#cover-caption").textContent = "ปกปัจจุบัน";
  message.textContent = "";
  apply.disabled = true;
  renderCover(preview, project, index);
  dialog.showModal();
}

function clearPicker() {
  revision++;
  editing = null;
  jobs.delete(preview);
  clearCrop();
  preview.replaceChildren();
  $("#cover-book").textContent = "";
  $("#cover-file").value = "";
  dialog.close();
}

export function resetCovers() {
  clearPicker();
  shelf.disconnect();
  preset($("#story-cover"), 0);
  $("#novel-grid").querySelectorAll(".book-jacket").forEach(node => preset(node, 0));
}

$("#edit-story-cover").addEventListener("click", event => openPicker(data, event.currentTarget));
$("#novel-grid").addEventListener("click", event => {
  const button = event.target.closest("[data-edit-cover]");
  if (!button) return;
  const menu = button.closest("details");
  menu.open = false;
  openPicker(workspace.projects.find(p => p.id === button.dataset.editCover), menu.querySelector("summary"));
});

function cancel() {
  const trigger = editing?.trigger;
  clearPicker();
  trigger?.focus({ preventScroll: true });
}

$("#cancel-cover").addEventListener("click", cancel);
$("#close-cover").addEventListener("click", cancel);
dialog.addEventListener("cancel", event => {
  event.preventDefault();
  cancel();
});

function selectionChanged() {
  editing.changed = true;
  message.textContent = editing.hasPhoto ? "เมื่อบันทึก ปกใหม่จะแทนที่รูปเดิมของเรื่องนี้" : "";
  apply.disabled = false;
}

choices.forEach((choice, index) => {
  choice.addEventListener("click", () => {
    revision++;
    toggleCrop(false);
    preset(preview, index);
    $("#cover-caption").textContent = coverPresets[index].name;
    selectionChanged();
  });
});

function selectPhoto(image) {
  jobs.delete(preview);
  choices.forEach(choice => { choice.checked = false; });
  if (image) showCrop(image);
  else toggleCrop(true);
  $("#cover-caption").textContent = "ลากหรือใช้ปุ่มลูกศรเพื่อจัดรูป";
  selectionChanged();
}

$("#restore-crop").addEventListener("click", () => {
  revision++;
  selectPhoto();
  $("#cover-crop").focus({ preventScroll: true });
});

$("#upload-cover").addEventListener("click", () => $("#cover-file").click());
$("#cover-file").addEventListener("change", async event => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file || !editing) return;
  const request = ++revision;
  message.textContent = "กำลังเตรียมรูป…";
  apply.disabled = true;
  try {
    const image = await readCoverFile(file);
    if (request !== revision) {
      image.close();
      return;
    }
    selectPhoto(image);
  } catch (error) {
    if (request !== revision) return;
    message.textContent = error.message;
    apply.disabled = !editing.changed;
  }
});

apply.addEventListener("click", () => {
  if (!editing) return;
  const { project, generation } = editing;
  if (generation !== authGeneration || !workspace.projects.includes(project)) {
    message.textContent = "ข้อมูลนิยายเปลี่ยนไป กรุณาปิดแล้วเลือกปกอีกครั้ง";
    apply.disabled = true;
    return;
  }
  try {
    const cover = choices.find(choice => choice.checked)?.value || croppedPhoto();
    if (!cover) return;
    project.cover = cover;
    save(0, "catalog");
    renderStoryCover();
    if ($("#library").classList.contains("active")) {
      const index = workspace.projects.indexOf(project);
      const node = $("#novel-grid").querySelectorAll(".book-jacket")[index];
      if (node) renderCover(node, project, index);
    }
    cancel();
  } catch (error) {
    message.textContent = error.message;
  }
});
