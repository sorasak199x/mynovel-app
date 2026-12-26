import { authenticatedUser, authGeneration } from "../app/session.js";
import { refreshCustomSelect } from "../ui/selects.js";
import { sections, books, activeBookId, exportFile, previewFile, previewUndo, applyPreview } from "../data/ai-exchange.js";
import { exportWorkspace, restoreWorkspace } from "./backup.js";

const el = id => document.getElementById("ai-" + id);
const dialog = el("dialog");
const menu = el("menu");
const tabs = dialog.querySelector(".ai-modes");
const backupFile = document.getElementById("import-workspace-file");
const project = el("project");
const status = el("status");
const modes = ["export", "import", "undo"];
const pageSize = 8;
let mode, preview, generation, busy = false;

function node(tag, text) {
  const item = document.createElement(tag);
  item.textContent = text;
  return item;
}

const boxes = sections.map(({ key, label, hint }, i) => {
  const item = document.createElement("label");
  const box = document.createElement("input");
  box.type = "checkbox";
  box.value = key;
  box.defaultChecked = i < 3;
  const caption = document.createElement("span");
  caption.append(node("strong", label), node("small", hint));
  item.append(box, caption);
  el("sections").append(item);
  return box;
});

function message(text, error = false) {
  status.textContent = text;
  status.classList.toggle("is-error", error);
}

function showSelection() {
  const n = boxes.filter(input => input.checked).length;
  el("count").textContent = "ส่งออก " + n + " จาก " + boxes.length + " หมวด";
  el("toggle-all").textContent = n === boxes.length ? "ล้างที่เลือก" : "เลือกทั้งหมด";
  el("export").disabled = !n || !project.value;
}

function clearPreview() {
  preview = null;
  el("preview").hidden = el("apply").hidden = true;
  el("changes").replaceChildren();
  el("file").value = "";
  el("filename").textContent = "ใช้ไฟล์ JSON ที่ส่งออกเฉพาะเรื่องนี้";
  message("");
}

function switchMode(next) {
  mode = next;
  clearPreview();
  for (const name of modes) {
    el(name + "-tab").setAttribute("aria-pressed", String(name === mode));
    el(name + "-panel").hidden = name !== mode || !project.value;
  }
  el("export").hidden = mode !== "export" || !project.value;
  if (!project.value) message("สร้างนิยายในชั้นหนังสือก่อนส่งออกหรือนำเข้าข้อมูลรายเรื่อง");
  el("body").scrollTop = 0;
  showSelection();
}

function showMenu() {
  clearPreview();
  mode = null;
  el("heading").textContent = "ส่งออก / นำเข้า";
  el("back").hidden = tabs.hidden = el("body").hidden = el("export").hidden = true;
  menu.hidden = false;
  menu.scrollTop = 0;
  if (dialog.open) el("single").focus();
}

function loadBooks(id) {
  const entries = books();
  project.replaceChildren(...entries.map(book => new Option(book.title || "ยังไม่มีชื่อ", book.id)));
  if (entries.some(book => book.id === id)) project.value = id;
  refreshCustomSelect(project);
}

function current() {
  return dialog.open && generation === authGeneration && authenticatedUser;
}

function setBusy(value) {
  busy = value;
  dialog.setAttribute("aria-busy", String(value));
  menu.inert = el("body").inert = tabs.inert = value;
  el("close").disabled = el("back").disabled = el("apply").disabled = value;
  if (value) el("export").disabled = true;
  else showSelection();
}

async function run(note, work, done) {
  if (!current() || busy || (menu.hidden && !project.value)) return;
  setBusy(true);
  message(note);
  try {
    const result = await work();
    if (current()) {
      setBusy(false);
      message("");
      done(result);
    }
  } catch (error) {
    if (current()) {
      clearPreview();
      message(error.message || "ทำรายการไม่สำเร็จ กรุณาลองอีกครั้ง", true);
    }
  } finally {
    if (busy) setBusy(false);
  }
}

function renderPage(page) {
  const list = preview.changes;
  const rows = list.slice(page * pageSize, (page + 1) * pageSize).map(change => {
    const row = document.createElement("article");
    row.className = "ai-change" + (change.conflict ? " is-conflict" : "");
    const title = sections.find(s => s.key === change.section)?.label || change.section;
    row.append(node("small", (change.conflict ? "ข้าม · " : "") + title), node("strong", change.label));
    const diff = document.createElement("div");
    for (const [label, text] of [["ปัจจุบัน", change.before], [mode === "undo" ? "ในสำเนา" : "ในไฟล์", change.after]]) {
      const block = document.createElement("div");
      block.append(node("small", label), node("p", text || "ไม่มีข้อมูล"));
      diff.append(block);
    }
    row.append(diff);
    return row;
  });
  el("changes").replaceChildren(...rows);
  const pages = Math.ceil(list.length / pageSize);
  el("pager").hidden = pages <= 1;
  el("page").textContent = "หน้า " + (page + 1) + " / " + pages;
  el("prev").disabled = page === 0;
  el("next").disabled = page + 1 === pages;
  el("prev").onclick = () => renderPage(page - 1);
  el("next").onclick = () => renderPage(page + 1);
  el("summary").focus({ preventScroll: true });
  el("body").scrollTop = el("summary").offsetTop - 10;
}

function showPreview(result) {
  preview = result;
  const count = result.changes.length;
  if (!count) return message("ไม่มีข้อมูลที่เปลี่ยนแปลง");
  const skipped = result.changes.filter(change => change.conflict).length;
  el("summary").textContent = project.selectedOptions[0].text + " · ตรวจสอบ " + count + " รายการ";
  el("conflicts").hidden = !skipped;
  el("conflicts").textContent = "ข้าม " + skipped + " รายการที่มีข้อมูลขัดแย้งกัน เพื่อเก็บข้อมูลปัจจุบันไว้";
  el("apply").hidden = count === skipped;
  el("apply").textContent = (mode === "undo" ? "ยืนยันย้อนกลับ " : "ยืนยันนำเข้า ") + (count - skipped) + " รายการ";
  el("preview").hidden = false;
  renderPage(0);
  message(count === skipped ? "ไม่มีรายการที่นำมาใช้ได้"
    : count > pageSize ? "ตรวจให้ครบทุกหน้าก่อนยืนยัน" : "ตรวจรายการก่อนยืนยัน");
}

el("open").addEventListener("click", () => {
  if (busy || !authenticatedUser) return;
  generation = authGeneration;
  showMenu();
  dialog.showModal();
});
el("back").addEventListener("click", showMenu);
el("single").addEventListener("click", () => {
  menu.hidden = true;
  el("heading").textContent = "เฉพาะเรื่อง";
  el("back").hidden = tabs.hidden = el("body").hidden = false;
  loadBooks(activeBookId());
  for (const input of boxes) input.checked = input.defaultChecked;
  el("export-panel").querySelector("details").open = false;
  switchMode("export");
  el("export-tab").focus();
});
el("close").addEventListener("click", () => dialog.close());
dialog.addEventListener("cancel", event => { if (busy) event.preventDefault(); });
dialog.addEventListener("close", () => {
  clearPreview();
  project.replaceChildren();
});
const accountObserver = new MutationObserver(() => {
  if (dialog.open && !current()) dialog.close();
});
accountObserver.observe(document.body, { attributeFilter: ["class"] });
accountObserver.observe(document.getElementById("account-name"), { childList: true });

for (const name of modes) el(name + "-tab").addEventListener("click", () => switchMode(name));
project.addEventListener("change", () => switchMode(mode));
el("sections").addEventListener("change", () => { message(""); showSelection(); });
el("toggle-all").addEventListener("click", () => {
  const check = boxes.some(input => !input.checked);
  for (const input of boxes) input.checked = check;
  message("");
  showSelection();
});
el("copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(el("prompt").textContent);
    message("คัดลอกคำสั่งแล้ว");
  } catch {
    message("กรุณาเลือกข้อความแล้วคัดลอกด้วยตัวเอง", true);
  }
});

function download({ blob, filename }) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  message("เตรียมไฟล์เรียบร้อยแล้ว · " + filename);
}

document.getElementById("export-workspace").addEventListener("click", () => {
  run("กำลังสำรองทั้งคลัง…", exportWorkspace, download);
});
document.getElementById("import-workspace").addEventListener("click", () => backupFile.click());
backupFile.addEventListener("change", () => {
  const file = backupFile.files[0];
  backupFile.value = "";
  if (!file || menu.hidden) return;
  run("กำลังคืนข้อมูลสำรอง…", () => restoreWorkspace(file), count => {
    message("คืนข้อมูลนิยาย " + count + " เรื่องแล้ว");
  });
});

el("export").addEventListener("click", () => {
  const keys = boxes.filter(input => input.checked).map(input => input.value);
  run("กำลังเตรียมไฟล์…", () => exportFile(project.value, keys), download);
});

el("choose").addEventListener("click", () => el("file").click());
el("file").addEventListener("change", event => {
  const file = event.target.files[0];
  if (!file || busy || mode !== "import") return;
  clearPreview();
  el("filename").textContent = file.name;
  run("กำลังเทียบข้อมูลกับนิยาย…", () => previewFile(project.value, file), showPreview);
});
el("undo").addEventListener("click", () => {
  clearPreview();
  run("กำลังตรวจสำเนาล่าสุด…", () => previewUndo(project.value), showPreview);
});
el("apply").addEventListener("click", () => {
  if (!preview) return;
  const id = project.value;
  const undo = mode === "undo";
  run("กำลังบันทึก…", () => applyPreview(preview), () => {
    loadBooks(id);
    switchMode(mode);
    message(undo ? "คืนข้อมูลจากสำเนาแล้ว" : "นำเข้าแล้ว · หากต้องการคืนข้อมูล เลือกย้อนกลับ");
  });
});
