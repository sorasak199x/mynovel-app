import { libraryStore, workspace } from "../app/session.js";
import { persistProjectSectionChange } from "../data/save.js";
import { requestDeleteConfirmation } from "../ui/dialogs.js";
import { $, escapeHTML, localDateKey } from "../ui/dom.js";

let checkinProjectId = workspace.projects[0]?.id || null;
// Deduplicate in-flight reads only. The project in the store owns the loaded
// section and may be replaced (with the same ID) by release() or apply().
export const checkinProjectCache = new Map();
const checkinSaves = new WeakMap();
let selectedCheckinDate = localDateKey(new Date());
let calendarMonth = new Date();

calendarMonth.setDate(1);

function currentCheckinProject() {
  return workspace.projects.find(project => project.id === checkinProjectId) || workspace.projects[0] || null;
}

function checkinsReady(project) {
  if (!project || (libraryStore && !libraryStore.current())) return false;
  const row = libraryStore?.rows.get(project);
  return !row || row.loaded.has("checkins");
}

// A release can also happen before the local write completes. Carry the
// status across it only for the same account, project, date and edit.
function checkinSave(project, date) {
  if (!project) return;
  const pending = checkinSaves.get(libraryStore || project)?.get(`${project.id}/${date}`);
  if (pending && pending.updatedAt === project.checkins?.[date]?.updatedAt) return pending;
}

async function loadCheckinProject(project) {
  const store = libraryStore;
  const pending = checkinProjectCache.get(project.id);
  if (!store?.current() || (pending?.project === project && pending.store === store)) return;
  const request = { project, store };
  checkinProjectCache.set(project.id, request);
  const current = () =>
    store.current() && checkinProjectCache.get(project.id) === request && currentCheckinProject() === project;
  try {
    await store.hydrate(project, ["checkins"]);
    if (current() && checkinsReady(project)) renderCheckins();
  } catch (error) {
    if (current()) {
      console.error("Could not load check-in data:", error);
      $("#checkin-save-status").textContent = `โหลดบันทึกไม่สำเร็จ: ${error.message || "กรุณาลองใหม่"}`;
    }
  } finally {
    if (checkinProjectCache.get(project.id) === request) checkinProjectCache.delete(project.id);
  }
}

const weekdayLabels = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];

function hasWritingEntry(entry) {
  return Boolean(entry && (entry.notes || entry.words || entry.mood || entry.chapterId));
}

function updateMonthSummary(project) {
  const summary = $("#journal-total");
  if (!checkinsReady(project)) {
    summary.textContent = "";
    return;
  }
  const year = calendarMonth.getFullYear();
  const month = calendarMonth.getMonth();
  const last = new Date(year, month + 1, 0).getDate();
  let days = 0, words = 0;
  for (let day = 1; day <= last; day++) {
    const entry = project.checkins?.[localDateKey(new Date(year, month, day))];
    if (!hasWritingEntry(entry)) continue;
    days++;
    words += Number(entry.words) || 0;
  }
  summary.textContent = `บันทึก ${days} วัน · ${words.toLocaleString("th-TH")} คำ`;
}

function renderCalendar() {
  const project = currentCheckinProject();
  const year = calendarMonth.getFullYear(),
    month = calendarMonth.getMonth();
  $("#calendar-month-label").textContent = new Intl.DateTimeFormat("th-TH", {
    month: "long",
    year: "numeric",
  }).format(calendarMonth);
  const firstWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const daysInPrevious = new Date(year, month, 0).getDate();
  const cells = weekdayLabels.map(label => `<div class="calendar-weekday">${label}</div>`);
  const todayKey = localDateKey(new Date());
  const dateLabel = new Intl.DateTimeFormat("th-TH", { dateStyle: "full" });
  for (let index = 0; index < 42; index++) {
    const dayNumber = index - firstWeekday + 1;
    let date,
      outside = false;
    if (dayNumber < 1) {
      date = new Date(year, month - 1, daysInPrevious + dayNumber);
      outside = true;
    } else if (dayNumber > daysInMonth) {
      date = new Date(year, month + 1, dayNumber - daysInMonth);
      outside = true;
    } else date = new Date(year, month, dayNumber);
    const key = localDateKey(date);
    const entry = project?.checkins?.[key];
    const hasEntry = hasWritingEntry(entry);
    const today = key === todayKey;
    cells.push(
      `<button type="button" class="calendar-day ${outside ? "outside" : ""} ${key === selectedCheckinDate ? "selected" : ""} ${today ? "today" : ""} ${hasEntry ? "has-entry" : ""}" data-calendar-date="${key}" aria-pressed="${key === selectedCheckinDate}" ${today ? 'aria-current="date"' : ""} aria-label="${dateLabel.format(date)}" aria-description="${hasEntry ? "มีบันทึก" : ""}"><span>${date.getDate()}</span></button>`
    );
  }
  $("#calendar-grid").innerHTML = cells.join("");
  updateMonthSummary(project);
}

export function renderCheckins() {
  renderCalendar();
  const project = currentCheckinProject();
  $("#checkin-project").innerHTML = workspace.projects.length
    ? workspace.projects
        .map(item => `<option value="${escapeHTML(item.id)}">${escapeHTML(item.title || "นิยายไม่มีชื่อ")}</option>`)
        .join("")
    : `<option value="">ยังไม่มีนิยาย</option>`;
  $("#checkin-project").value = project?.id || "";
  $("#checkin-project").disabled = !project;
  const ready = checkinsReady(project);
  const entry = (ready && project.checkins?.[selectedCheckinDate]) || {};
  $("#checkin-date-label").textContent = new Date(`${selectedCheckinDate}T12:00:00`).toLocaleDateString("th-TH", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const chapters = project?.chapterIndex || project?.chapters || [];
  $("#checkin-chapter").innerHTML =
    `<option value="">ยังไม่ระบุ</option>${chapters.map((chapter, index) => `<option value="${escapeHTML(chapter.id)}">${escapeHTML(chapter.title || `ตอนที่ ${index + 1}`)}</option>`).join("")}`;
  $("#checkin-chapter").value = entry.chapterId || "";
  $("#checkin-words").value = entry.words ?? "";
  $("#checkin-mood").value = entry.mood || "";
  $("#checkin-notes").value = entry.notes || "";
  ["checkin-chapter", "checkin-words", "checkin-mood", "checkin-notes", "clear-checkin"].forEach(id => {
    $(`#${id}`).disabled = !ready;
  });
  $("#clear-checkin").hidden = !hasWritingEntry(entry);
  if (project && !ready) {
    $("#checkin-save-status").textContent = "กำลังโหลดบันทึกความคืบหน้า…";
    void loadCheckinProject(project);
    return;
  }
  $("#checkin-save-status").textContent =
    checkinSave(project, selectedCheckinDate)?.message ||
    (entry.updatedAt
      ? `บันทึกล่าสุด ${new Date(entry.updatedAt).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" })}`
      : project ? "บันทึกอัตโนมัติเมื่อแก้ไข" : "สร้างนิยายเพื่อเริ่มบันทึก");
}

async function saveCheckins(project, date) {
  const scope = libraryStore || project;
  if (!checkinSaves.has(scope)) checkinSaves.set(scope, new Map());
  const saves = checkinSaves.get(scope);
  const key = `${project.id}/${date}`;
  const pending = { message: "กำลังบันทึกในเครื่อง…", updatedAt: project.checkins[date]?.updatedAt };
  saves.set(key, pending);
  $("#checkin-save-status").textContent = pending.message;
  let saved = false;
  try {
    saved = await persistProjectSectionChange(project.id, "checkins", { checkins: project.checkins });
  } catch (error) {
    console.error("Could not save check-in data:", error);
  }
  if (saves.get(key) !== pending) return;
  pending.message = saved ? "บันทึกในเครื่องแล้ว" : "บันทึกในเครื่องไม่สำเร็จ กรุณาลองใหม่";
  const current = currentCheckinProject();
  if (selectedCheckinDate === date && checkinsReady(current) && checkinSave(current, date) === pending)
    $("#checkin-save-status").textContent = pending.message;
  if (saved) saves.delete(key);
}

function updateCheckin(field, value) {
  const project = currentCheckinProject();
  if (!checkinsReady(project)) return;
  project.checkins ||= {};
  const hadEntry = hasWritingEntry(project.checkins[selectedCheckinDate]);
  const entry = {
    ...(project.checkins[selectedCheckinDate] || { chapterId: "", words: "", mood: "", notes: "" }),
    [field]: value,
    updatedAt: new Date().toISOString(),
  };
  project.checkins[selectedCheckinDate] = entry;
  const day = $("#calendar-grid").querySelector(`[data-calendar-date="${selectedCheckinDate}"]`);
  const hasEntry = hasWritingEntry(entry);
  if (hadEntry !== hasEntry) {
    day?.classList.toggle("has-entry", hasEntry);
    day?.setAttribute("aria-description", hasEntry ? "มีบันทึก" : "");
    $("#clear-checkin").hidden = !hasEntry;
  }
  if (field === "words" || hadEntry !== hasEntry) updateMonthSummary(project);
  void saveCheckins(project, selectedCheckinDate);
}

$("#checkin-project").addEventListener("change", event => {
  checkinProjectId = event.target.value || null;
  renderCheckins();
});

$("#calendar-grid").addEventListener("click", event => {
  const button = event.target.closest("[data-calendar-date]");
  if (!button) return;
  selectedCheckinDate = button.dataset.calendarDate;
  calendarMonth = new Date(selectedCheckinDate.slice(0, 7) + "-01T12:00:00");
  renderCheckins();
  $("#calendar-grid").querySelector(".selected")?.focus({ preventScroll: true });
});

$("#calendar-prev").addEventListener("click", () => {
  calendarMonth.setMonth(calendarMonth.getMonth() - 1);
  renderCalendar();
});

$("#calendar-next").addEventListener("click", () => {
  calendarMonth.setMonth(calendarMonth.getMonth() + 1);
  renderCalendar();
});

$("#calendar-today").addEventListener("click", () => {
  const today = new Date();
  selectedCheckinDate = localDateKey(today);
  calendarMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  renderCheckins();
});

$("#checkin-chapter").addEventListener("change", event => updateCheckin("chapterId", event.target.value));

$("#checkin-words").addEventListener("input", event => updateCheckin("words", event.target.value));

$("#checkin-mood").addEventListener("change", event => updateCheckin("mood", event.target.value));

$("#checkin-notes").addEventListener("input", event => updateCheckin("notes", event.target.value));

$("#clear-checkin").addEventListener("click", () => {
  const project = currentCheckinProject();
  const date = selectedCheckinDate;
  const entry = project?.checkins?.[date];
  if (!checkinsReady(project) || !entry) return;
  requestDeleteConfirmation(
    `ลบบันทึกความคืบหน้าของวันที่ ${date} ในนิยาย “${project.title || "นิยายไม่มีชื่อ"}” หรือไม่?`,
    () => {
      if (currentCheckinProject() !== project || date !== selectedCheckinDate || project.checkins?.[date] !== entry)
        return;
      delete project.checkins[date];
      renderCheckins();
      void saveCheckins(project, date);
    },
    "ลบบันทึกเช็คอิน?",
    "ลบบันทึก"
  );
});

export function resetCheckinSelection(deletedId) {
  if (checkinProjectId === deletedId) checkinProjectId = workspace.projects[0]?.id || null;
}
