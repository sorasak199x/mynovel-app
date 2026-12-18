import { libraryStore, workspace } from "../app/session.js";
import { persistProjectSectionChange } from "../data/save.js";
import { requestDeleteConfirmation } from "../ui/dialogs.js";
import { $, escapeHTML, localDateKey } from "../ui/dom.js";

let checkinProjectId = workspace.projects[0]?.id || null;
export const checkinProjectCache = new Map();
const checkinProjectLoads = new Map();
let selectedCheckinDate = localDateKey(new Date());
let calendarMonth = new Date();

calendarMonth.setDate(1);

function currentCheckinProject() {
  const summary =
    workspace.projects.find(project => project.id === checkinProjectId) || workspace.projects[0] || null;
  if (!summary) return null;
  const cached = checkinProjectCache.get(summary.id);
  return {
    ...summary,
    ...(cached || {}),
    checkins: cached?.checkins || summary.checkins || {},
    chapters: summary.chapterIndex || cached?.chapters || [],
  };
}

async function loadCheckinProject(projectId) {
  const project = workspace.projects.find(item => item.id === projectId);
  if (!project) return null;
  const store = libraryStore;
  if (store) await store.hydrate(project, ["checkins"]);
  if (store && (!store.current() || !workspace.projects.includes(project))) return null;
  const state = { checkins: project.checkins || {}, chapters: project.chapterIndex || project.chapters || [] };
  checkinProjectCache.set(projectId, state);
  return { ...project, ...state };
}

const weekdayLabels = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];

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
    const hasEntry = entry && (entry.notes || entry.words || entry.mood || entry.chapterId);
    const today = key === localDateKey(new Date());
    cells.push(
      `<button type="button" class="calendar-day ${outside ? "outside" : ""} ${key === selectedCheckinDate ? "selected" : ""} ${today ? "today" : ""} ${hasEntry ? "has-entry" : ""}" data-calendar-date="${key}" aria-label="${date.toLocaleDateString("th-TH")}">${date.getDate()}</button>`
    );
  }
  $("#calendar-grid").innerHTML = cells.join("");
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
  if (project && !checkinProjectCache.has(project.id)) {
    $("#checkin-save-status").textContent = "กำลังโหลดบันทึกความคืบหน้า…";
    ["checkin-chapter", "checkin-words", "checkin-mood", "checkin-notes", "clear-checkin"].forEach(id => {
      $(`#${id}`).disabled = true;
    });
    if (!checkinProjectLoads.has(project.id)) {
      const projectId = project.id;
      const load = loadCheckinProject(projectId)
        .then(() => {
          if (checkinProjectId === projectId || (!checkinProjectId && workspace.projects[0]?.id === projectId))
            renderCheckins();
        })
        .catch(error => {
          console.error("Could not load check-in data:", error);
          if (checkinProjectId === projectId)
            $("#checkin-save-status").textContent = `โหลดบันทึกไม่สำเร็จ: ${error.message || "กรุณาลองใหม่"}`;
        })
        .finally(() => checkinProjectLoads.delete(projectId));
      checkinProjectLoads.set(projectId, load);
    }
    return;
  }
  const entry = project?.checkins?.[selectedCheckinDate] || {};
  $("#checkin-date-label").textContent = new Date(`${selectedCheckinDate}T12:00:00`).toLocaleDateString("th-TH", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  $("#checkin-chapter").innerHTML =
    `<option value="">ยังไม่ระบุ</option>${(project?.chapters || []).map((chapter, index) => `<option value="${escapeHTML(chapter.id)}">${escapeHTML(chapter.title || `ตอนที่ ${index + 1}`)}</option>`).join("")}`;
  $("#checkin-chapter").value = entry.chapterId || "";
  $("#checkin-words").value = entry.words ?? "";
  $("#checkin-mood").value = entry.mood || "";
  $("#checkin-notes").value = entry.notes || "";
  $("#checkin-save-status").textContent = entry.updatedAt
    ? `บันทึกล่าสุด ${new Date(entry.updatedAt).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" })}`
    : "ยังไม่มีบันทึกของวันนี้";
  ["checkin-chapter", "checkin-words", "checkin-mood", "checkin-notes", "clear-checkin"].forEach(id => {
    $(`#${id}`).disabled = !project;
  });
}

function updateCheckin(field, value) {
  const project = currentCheckinProject();
  if (!project) return;
  const entry = project.checkins[selectedCheckinDate] || { chapterId: "", words: "", mood: "", notes: "" };
  entry[field] = value;
  entry.updatedAt = new Date().toISOString();
  project.checkins[selectedCheckinDate] = entry;
  $("#checkin-save-status").textContent = "บันทึกแล้ว";
  const day = $("#calendar-grid").querySelector(`[data-calendar-date="${selectedCheckinDate}"]`);
  day?.classList.toggle("has-entry", Boolean(entry.notes || entry.words || entry.mood || entry.chapterId));
  persistProjectSectionChange(project.id, "checkins", { checkins: project.checkins });
}

$("#checkin-project").addEventListener("change", event => {
  checkinProjectId = event.target.value || null;
  renderCheckins();
});

$("#calendar-grid").addEventListener("click", event => {
  const button = event.target.closest("[data-calendar-date]");
  if (!button) return;
  selectedCheckinDate = button.dataset.calendarDate;
  renderCheckins();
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
  if (!project || !project.checkins[selectedCheckinDate]) return;
  requestDeleteConfirmation(
    `ลบบันทึกความคืบหน้าของวันที่ ${selectedCheckinDate} ในนิยาย “${project.title || "นิยายไม่มีชื่อ"}” หรือไม่?`,
    () => {
      delete project.checkins[selectedCheckinDate];
      renderCheckins();
      persistProjectSectionChange(project.id, "checkins", { checkins: project.checkins });
    },
    "ลบบันทึกเช็คอิน?",
    "ลบบันทึก"
  );
});

export function resetCheckinSelection(deletedId) {
  if (checkinProjectId === deletedId) checkinProjectId = workspace.projects[0]?.id || null;
}
