import { showPage } from "../app/router.js";
import { data } from "../app/session.js";
import { sectionSaver } from "../data/save.js";
import { requestDeleteConfirmation } from "../ui/dialogs.js";
import { $, arrowIcon, escapeHTML } from "../ui/dom.js";
import { showTreatment } from "./treatment.js";
export { leaveTreatment } from "./treatment.js";

const save = sectionSaver("treatment");

let pendingTimelineFocusId = null;
let timelineNameBeforeEdit = "";
let timelineSummaryTimer = null;
let pendingTimelineSummary = null;

export function renderTreatment() {
  showTreatment(openTimelineEvent);
}

function currentTimeline() {
  if (!data) return null;
  const timelines = data.treatment.timelines;
  return timelines.find(item => item.id === data.treatment.activeTimelineId) || timelines[0] || null;
}

function openTimelineEvent(timelineId, eventId) {
  if (!data || !data.treatment.timelines.some(item => item.id === timelineId)) return;
  data.treatment.activeTimelineId = timelineId;
  pendingTimelineFocusId = eventId;
  save();
  showPage("timeline");
  window.setTimeout(() => {
    const target = [...$("#timeline-list").querySelectorAll("[data-timeline-event-id]")].find(
      item => item.dataset.timelineEventId === eventId
    );
    if (!target) return;
    target.scrollIntoView({ behavior: "smooth", block: "center" });
    target.classList.add("is-linked-target");
    window.setTimeout(() => target.classList.remove("is-linked-target"), 2200);
    pendingTimelineFocusId = null;
  }, 50);
}

export function renderTimeline() {
  if (!data) return;
  if (timelineSummaryTimer !== null) window.clearTimeout(timelineSummaryTimer);
  timelineSummaryTimer = null;
  pendingTimelineSummary = null;
  const timelines = data.treatment.timelines;
  if (!timelines.length) timelines.push({ id: `timeline-${Date.now()}-main`, name: "ไทม์ไลน์หลัก", events: [] });
  if (!timelines.some(item => item.id === data.treatment.activeTimelineId))
    data.treatment.activeTimelineId = timelines[0].id;
  $("#timeline-select").innerHTML = timelines
    .map(
      (item, index) =>
        `<option value="${escapeHTML(item.id)}">${escapeHTML(item.name || `ไทม์ไลน์ ${index + 1}`)}</option>`
    )
    .join("");
  $("#timeline-select").value = data.treatment.activeTimelineId;
  const timeline = currentTimeline();
  timeline.events.forEach(item => {
    if (typeof item.era !== "string") item.era = "";
  });
  $("#timeline-name").value = timeline.name || "";
  $("#timeline-select").hidden = false;
  $("#timeline-name").hidden = true;
  $("#edit-timeline-name").hidden = false;
  $("#delete-timeline").disabled = timelines.length <= 1;
  const events = currentTimeline().events;
  $("#timeline-count").textContent = `${events.length} เหตุการณ์`;
  $("#timeline-list").innerHTML = events.length
    ? events
        .map(
          (item, index) => `
        <article class="timeline-item ${pendingTimelineFocusId === item.id ? "is-linked-target" : ""}" data-timeline-event-id="${escapeHTML(item.id)}">
          <div class="timeline-marker">${String(index + 1).padStart(2, "0")}</div>
          <div class="timeline-date-fields">
            <label>วันที่
              <input type="text" aria-label="วันที่ ${index + 1}" data-event-index="${index}" data-event-key="date" placeholder="เช่น 12 มีนาคม ปีที่ 4" value="${escapeHTML(item.date)}">
            </label>
            <label>ช่วงเวลาของเหตุการณ์
              <div class="treatment-time-control">
                <input type="text" class="timeline-era-input" aria-label="ช่วงเวลาของเหตุการณ์ ${index + 1}" aria-autocomplete="list" aria-expanded="false" aria-controls="timeline-era-suggestions-${index}" data-event-index="${index}" data-event-key="era" placeholder="เช่น ยุคก่อนล่มสลาย" value="${escapeHTML(item.era || "")}" autocomplete="off">
                <button type="button" class="treatment-time-toggle" data-toggle-timeline-era="${index}" aria-label="เลือกช่วงเวลาที่เคยใช้" aria-expanded="false" aria-controls="timeline-era-suggestions-${index}">${arrowIcon()}</button>
                <div class="treatment-time-suggestions" id="timeline-era-suggestions-${index}" role="listbox" aria-label="ช่วงเวลาที่เคยใช้"></div>
              </div>
            </label>
          </div>
          <div class="timeline-item-actions" aria-label="จัดการเหตุการณ์ ${index + 1}">
            <button type="button" class="icon-button" data-move-event="${index}" data-direction="-1" aria-label="เลื่อนเหตุการณ์ขึ้น" ${index === 0 ? "disabled" : ""}>${arrowIcon("up")}</button>
            <button type="button" class="icon-button" data-move-event="${index}" data-direction="1" aria-label="เลื่อนเหตุการณ์ลง" ${index === events.length - 1 ? "disabled" : ""}>${arrowIcon()}</button>
            <button type="button" class="icon-button delete-button" data-delete-event="${index}">ลบ</button>
          </div>
          <div class="timeline-card">
            <textarea aria-label="รายละเอียดเหตุการณ์ ${index + 1}" data-event-index="${index}" data-event-key="details" placeholder="รายละเอียดเหตุการณ์"></textarea>
            <textarea aria-label="หมายเหตุเหตุการณ์ ${index + 1}" data-event-index="${index}" data-event-key="notes" placeholder="หมายเหตุ"></textarea>
          </div>
        </article>`
        )
        .join("")
    : `<div class="timeline-empty">ยังไม่มีเหตุการณ์ในเรื่อง<br>เพิ่มจุดเริ่มต้น จุดพลิกผัน หรือเหตุการณ์สำคัญเพื่อวางลำดับเรื่อง</div>`;
  $("#timeline-list")
    .querySelectorAll('[data-event-key="details"]')
    .forEach((textarea, index) => {
      textarea.value = events[index].details;
    });
  $("#timeline-list")
    .querySelectorAll('[data-event-key="notes"]')
    .forEach((textarea, index) => {
      textarea.value = events[index].notes || "";
    });
  renderTimelineSummary(timeline, events);
}

function renderTimelineEraOptions(timeline, events, forceOpen = false, targetInput = null) {
  const inputs = targetInput ? [targetInput] : $("#timeline-list").querySelectorAll(".timeline-era-input");
  inputs.forEach(input => {
    const eventIndex = Number(input.dataset.eventIndex);
    const values = [
      ...new Set(
        events
          .filter((item, index) => index !== eventIndex)
          .map(item => (item.era || "").trim())
          .filter(Boolean)
      ),
    ];
    const panel = input.closest(".treatment-time-control").querySelector(".treatment-time-suggestions");
    const options = [...panel.querySelectorAll("[data-timeline-era-option]")];
    if (
      !panel.querySelector(".treatment-time-suggestion-empty") ||
      options.length !== values.length ||
      options.some((option, index) => option.dataset.eraValue !== values[index])
    ) {
      panel.innerHTML = `${values
        .map(
          value =>
            `<button type="button" class="treatment-time-suggestion" role="option" data-timeline-era-option data-era-value="${escapeHTML(value)}">${escapeHTML(value)}</button>`
        )
        .join("")}<div class="treatment-time-suggestion-empty"></div>`;
    }
    filterTimelineEraOptions(input);
    const isOpen = forceOpen || document.activeElement === input;
    panel.classList.toggle("open", isOpen);
    input.setAttribute("aria-expanded", String(isOpen));
    input
      .closest(".treatment-time-control")
      .querySelector(".treatment-time-toggle")
      .setAttribute("aria-expanded", String(isOpen));
  });
}

function filterTimelineEraOptions(input) {
  const query = input.value.trim().toLocaleLowerCase();
  const panel = input.closest(".treatment-time-control").querySelector(".treatment-time-suggestions");
  const options = panel.querySelectorAll("[data-timeline-era-option]");
  let matchCount = 0;
  options.forEach(option => {
    option.hidden = !option.dataset.eraValue.toLocaleLowerCase().includes(query);
    if (!option.hidden) matchCount++;
  });
  const empty = panel.querySelector(".treatment-time-suggestion-empty");
  if (empty) {
    empty.hidden = matchCount > 0;
    empty.textContent = options.length ? "ไม่พบช่วงเวลาที่ตรงกัน" : "ยังไม่มีช่วงเวลาที่เคยใช้";
  }
}

function renderTimelineSummary(timeline, events) {
  if (!events.length) {
    $("#timeline-summary").innerHTML =
      `<div class="timeline-summary-empty">เพิ่มเหตุการณ์เพื่อดูภาพรวมตามลำดับในเรื่อง</div>`;
    return;
  }
  const groups = [];
  events.forEach((item, index) => {
    const era = (item.era || "").trim();
    let group = groups[groups.length - 1];
    if (!group || group.era !== era) groups.push((group = { era, events: [] }));
    group.events.push({ item, index });
  });
  $("#timeline-summary").innerHTML = groups
    .map(group => {
      const dates = group.events.map(({ item }) => (item.date || "").trim()).filter(Boolean);
      const firstDate = dates[0] || "";
      const lastDate = dates[dates.length - 1] || "";
      const range = firstDate && lastDate && firstDate !== lastDate ? `${firstDate} – ${lastDate}` : firstDate;
      const items = group.events
        .map(({ item, index }) => {
          const summary = timelineEventSummary(item.details);
          const date = item.date || "ยังไม่ระบุวันที่";
          return `<button type="button" class="timeline-summary-item" data-summary-event-index="${index}" data-summary-event-id="${escapeHTML(item.id)}" data-summary-timeline-id="${escapeHTML(timeline.id)}" aria-label="เหตุการณ์ที่ ${index + 1}: ${escapeHTML(summary)} วันที่ ${escapeHTML(date)}">
            <span class="timeline-summary-detail">${escapeHTML(summary)}</span>
            <span class="timeline-summary-dot" aria-hidden="true"></span>
            <span class="timeline-summary-date">${escapeHTML(date)}</span>
          </button>`;
        })
        .join("");
      return `<div class="timeline-summary-group" style="--event-count:${group.events.length}">
          <div class="timeline-summary-era ${group.era ? "has-era" : ""}"><strong>${escapeHTML(group.era || "")}</strong><span class="timeline-summary-era-range">${escapeHTML(group.era ? range : "")}</span></div>
          ${items}
        </div>`;
    })
    .join("");
}

function scheduleTimelineSummary(timeline, events) {
  if (
    !pendingTimelineSummary ||
    pendingTimelineSummary.timeline !== timeline ||
    pendingTimelineSummary.events !== events
  ) {
    pendingTimelineSummary = { timeline, events, refreshAll: false, dateIndexes: new Set() };
  }
  pendingTimelineSummary.refreshAll = true;
  if (timelineSummaryTimer !== null) window.clearTimeout(timelineSummaryTimer);
  timelineSummaryTimer = window.setTimeout(flushTimelineSummary, 300);
}

function scheduleTimelineDateSummary(timeline, events, index) {
  if (
    !pendingTimelineSummary ||
    pendingTimelineSummary.timeline !== timeline ||
    pendingTimelineSummary.events !== events
  ) {
    pendingTimelineSummary = { timeline, events, refreshAll: false, dateIndexes: new Set() };
  }
  pendingTimelineSummary.dateIndexes.add(index);
  if (timelineSummaryTimer !== null) window.clearTimeout(timelineSummaryTimer);
  timelineSummaryTimer = window.setTimeout(flushTimelineSummary, 150);
}

function flushTimelineSummary() {
  if (timelineSummaryTimer !== null) window.clearTimeout(timelineSummaryTimer);
  timelineSummaryTimer = null;
  const pending = pendingTimelineSummary;
  pendingTimelineSummary = null;
  if (pending && data && currentTimeline() === pending.timeline && pending.timeline.events === pending.events) {
    if (pending.refreshAll) renderTimelineSummary(pending.timeline, pending.events);
    else
      pending.dateIndexes.forEach(index =>
        updateTimelineDateSummary(pending.events[index], index, pending.events)
      );
  }
}

function timelineEventSummary(details) {
  const description = (details || "").trim();
  if (!description) return "ยังไม่มีรายละเอียด";
  let summary = "";
  let count = 0;
  for (const character of description) {
    if (count === 84) return `${summary}…`;
    summary += character;
    count++;
  }
  return summary;
}

function updateTimelineEventSummary(event, index) {
  const summary = timelineEventSummary(event.details);
  const item = $("#timeline-summary").querySelector(`[data-summary-event-index="${index}"]`);
  if (!item) return;
  item.querySelector(".timeline-summary-detail").textContent = summary;
  item.setAttribute("aria-label", `เหตุการณ์ที่ ${index + 1}: ${summary} วันที่ ${event.date || "ยังไม่ระบุวันที่"}`);
}

function updateTimelineDateSummary(event, index, events) {
  const summaryItem = $("#timeline-summary").querySelector(`[data-summary-event-index="${index}"]`);
  if (!summaryItem) return;
  const date = event.date || "ยังไม่ระบุวันที่";
  summaryItem.querySelector(".timeline-summary-date").textContent = date;
  summaryItem.setAttribute(
    "aria-label",
    `เหตุการณ์ที่ ${index + 1}: ${summaryItem.querySelector(".timeline-summary-detail").textContent} วันที่ ${date}`
  );
  const group = summaryItem.closest(".timeline-summary-group");
  const eraHeader = group?.querySelector(".timeline-summary-era.has-era .timeline-summary-era-range");
  if (!eraHeader) return;
  const dates = [...group.querySelectorAll("[data-summary-event-index]")]
    .map(item => events[Number(item.dataset.summaryEventIndex)]?.date?.trim() || "")
    .filter(Boolean);
  const firstDate = dates[0] || "";
  const lastDate = dates[dates.length - 1] || "";
  eraHeader.textContent =
    firstDate && lastDate && firstDate !== lastDate ? `${firstDate} – ${lastDate}` : firstDate;
}

$("#timeline-summary").addEventListener("click", event => {
  const item = event.target.closest("[data-summary-event-id]");
  if (!item) return;
  openTimelineEvent(item.dataset.summaryTimelineId, item.dataset.summaryEventId);
});

$("#timeline-select").addEventListener("change", event => {
  if (!data) return;
  data.treatment.activeTimelineId = event.target.value;
  save();
  renderTimeline();
});

$("#edit-timeline-name").addEventListener("click", () => {
  if (!data) return;
  const timeline = currentTimeline();
  if (!timeline) return;
  timelineNameBeforeEdit = timeline.name || "";
  $("#timeline-select").hidden = true;
  $("#edit-timeline-name").hidden = true;
  $("#timeline-name").value = timelineNameBeforeEdit;
  $("#timeline-name").hidden = false;
  $("#timeline-name").focus();
  $("#timeline-name").select();
});

$("#timeline-name").addEventListener("keydown", event => {
  if (event.key === "Enter") {
    event.preventDefault();
    event.target.blur();
  } else if (event.key === "Escape") {
    event.preventDefault();
    event.target.value = timelineNameBeforeEdit;
    event.target.dataset.cancelRename = "true";
    event.target.blur();
  }
});

$("#timeline-name").addEventListener("blur", event => {
  if (!data) return;
  const input = event.target;
  if (input.dataset.cancelRename) {
    delete input.dataset.cancelRename;
    renderTimeline();
    return;
  }
  const timeline = currentTimeline();
  if (!timeline) return;
  timeline.name = input.value.trim() || timelineNameBeforeEdit || "ไทม์ไลน์ไม่มีชื่อ";
  save();
  renderTimeline();
});

$("#add-timeline").addEventListener("click", () => {
  if (!data) return;
  const number = data.treatment.timelines.length + 1;
  const timeline = {
    id: `timeline-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: `ไทม์ไลน์ ${number}`,
    events: [],
  };
  data.treatment.timelines.push(timeline);
  data.treatment.activeTimelineId = timeline.id;
  save();
  renderTimeline();
});

$("#delete-timeline").addEventListener("click", () => {
  if (!data) return;
  const timelines = data.treatment.timelines;
  const timeline = currentTimeline();
  if (timelines.length <= 1 || !timeline) return;
  const dialog = $("#delete-timeline-dialog");
  dialog.dataset.timelineId = timeline.id;
  $("#delete-timeline-message").textContent =
    `“${timeline.name || "ไม่มีชื่อ"}” มีเหตุการณ์ ${timeline.events.length} รายการ ข้อมูลในไทม์ไลน์นี้จะถูกลบถาวร`;
  dialog.showModal();
});

const deleteTimelineDialog = $("#delete-timeline-dialog");
const closeDeleteTimelineDialog = () => deleteTimelineDialog.close();

$("#close-delete-timeline-dialog").addEventListener("click", closeDeleteTimelineDialog);

$("#cancel-delete-timeline").addEventListener("click", closeDeleteTimelineDialog);

$("#confirm-delete-timeline").addEventListener("click", () => {
  if (!data) return;
  const timelineId = deleteTimelineDialog.dataset.timelineId;
  const timelines = data.treatment.timelines;
  if (timelines.length <= 1 || !timelines.some(item => item.id === timelineId)) {
    closeDeleteTimelineDialog();
    return;
  }
  data.treatment.timelines = timelines.filter(item => item.id !== timelineId);
  data.treatment.activeTimelineId = data.treatment.timelines[0].id;
  pendingTimelineFocusId = null;
  save();
  closeDeleteTimelineDialog();
  renderTimeline();
});

$("#timeline-list").addEventListener("input", event => {
  const input = event.target.closest("[data-event-index]");
  if (!input || !data) return;
  const timeline = currentTimeline();
  const eventIndex = Number(input.dataset.eventIndex);
  const item = timeline.events[eventIndex];
  if (!item) return;
  item[input.dataset.eventKey] = input.value;
  save(800);
  if (input.dataset.eventKey === "details") updateTimelineEventSummary(item, eventIndex);
  else if (input.dataset.eventKey === "date") scheduleTimelineDateSummary(timeline, timeline.events, eventIndex);
  else if (input.dataset.eventKey === "era") scheduleTimelineSummary(timeline, timeline.events);
  if (input.dataset.eventKey === "era") filterTimelineEraOptions(input);
});

$("#timeline-list").addEventListener("focusin", event => {
  const input = event.target.closest(".timeline-era-input");
  if (input && data) renderTimelineEraOptions(currentTimeline(), currentTimeline().events, true, input);
});

$("#timeline-list").addEventListener("focusout", event => {
  const input = event.target.closest("[data-event-index]");
  if (!input) return;
  window.setTimeout(() => {
    const control = input.dataset.eventKey === "era" ? input.closest(".treatment-time-control") : null;
    if (control?.contains(document.activeElement)) return;
    flushTimelineSummary();
    save();
    if (control) {
      control.querySelector(".treatment-time-suggestions").classList.remove("open");
      input.setAttribute("aria-expanded", "false");
      control.querySelector(".treatment-time-toggle").setAttribute("aria-expanded", "false");
    }
  }, 120);
});

$("#timeline-list").addEventListener("keydown", event => {
  const option = event.target.closest("[data-timeline-era-option]");
  if (option) {
    const options = [
      ...option
        .closest(".treatment-time-suggestions")
        .querySelectorAll("[data-timeline-era-option]:not([hidden])"),
    ];
    const index = options.indexOf(option);
    if (event.key === "ArrowDown") {
      event.preventDefault();
      options[index + 1]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (index > 0) options[index - 1].focus();
      else option.closest(".treatment-time-control").querySelector(".timeline-era-input").focus();
    } else if (event.key === "Escape") {
      const control = option.closest(".treatment-time-control");
      const input = control.querySelector(".timeline-era-input");
      input.focus();
      control.querySelector(".treatment-time-suggestions").classList.remove("open");
      input.setAttribute("aria-expanded", "false");
      control.querySelector(".treatment-time-toggle").setAttribute("aria-expanded", "false");
    }
    return;
  }
  const input = event.target.closest(".timeline-era-input");
  if (!input) return;
  const control = input.closest(".treatment-time-control");
  const panel = control.querySelector(".treatment-time-suggestions");
  if (event.key === "ArrowDown") {
    event.preventDefault();
    if (!panel.classList.contains("open"))
      renderTimelineEraOptions(currentTimeline(), currentTimeline().events, true, input);
    panel.querySelector(".treatment-time-suggestion:not([hidden])")?.focus();
  } else if (event.key === "Escape" && panel.classList.contains("open")) {
    event.preventDefault();
    panel.classList.remove("open");
    input.setAttribute("aria-expanded", "false");
    control.querySelector(".treatment-time-toggle").setAttribute("aria-expanded", "false");
  }
});

$("#timeline-list").addEventListener("mousedown", event => {
  if (event.target.closest("[data-timeline-era-option]")) event.preventDefault();
});

$("#timeline-list").addEventListener("click", event => {
  const toggle = event.target.closest("[data-toggle-timeline-era]");
  const eraOption = event.target.closest("[data-timeline-era-option]");
  if (toggle) {
    const control = toggle.closest(".treatment-time-control");
    const input = control.querySelector(".timeline-era-input");
    const panel = control.querySelector(".treatment-time-suggestions");
    if (panel.classList.contains("open")) {
      panel.classList.remove("open");
      input.setAttribute("aria-expanded", "false");
      toggle.setAttribute("aria-expanded", "false");
    } else {
      input.focus();
      renderTimelineEraOptions(currentTimeline(), currentTimeline().events, true, input);
    }
    return;
  }
  if (eraOption) {
    const control = eraOption.closest(".treatment-time-control");
    const input = control.querySelector(".timeline-era-input");
    input.value = eraOption.dataset.eraValue;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.focus();
    control.querySelector(".treatment-time-suggestions").classList.remove("open");
    input.setAttribute("aria-expanded", "false");
    control.querySelector(".treatment-time-toggle").setAttribute("aria-expanded", "false");
    return;
  }
  const deleteButton = event.target.closest("[data-delete-event]");
  const moveButton = event.target.closest("[data-move-event]");
  if (!data) return;
  const events = currentTimeline().events;
  if (deleteButton) {
    const index = Number(deleteButton.dataset.deleteEvent);
    const timeline = currentTimeline();
    const item = events[index];
    if (!item) return;
    requestDeleteConfirmation(
      `ลบเหตุการณ์ “${item.when || item.details || "เหตุการณ์ที่ยังไม่มีชื่อ"}” จากไทม์ไลน์ “${timeline.name || "ไทม์ไลน์ไม่มีชื่อ"}” หรือไม่?`,
      () => {
        timeline.events.splice(index, 1);
        save();
        renderTimeline();
      },
      "ลบเหตุการณ์?",
      "ลบเหตุการณ์"
    );
    return;
  }
  if (moveButton) {
    const index = Number(moveButton.dataset.moveEvent),
      target = index + Number(moveButton.dataset.direction);
    if (target >= 0 && target < events.length) [events[index], events[target]] = [events[target], events[index]];
  }
  if (deleteButton || moveButton) {
    save();
    renderTimeline();
  }
});

function addTimelineEvent() {
  if (!data) return;
  currentTimeline().events.push({
    id: `event-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    date: "",
    era: "",
    when: "",
    title: "",
    cast: "",
    details: "",
    notes: "",
    treatmentEpisodeIds: [],
  });
  save();
  renderTimeline();
  $("#timeline-list .timeline-item:last-child textarea[data-event-key='details']")?.focus();
}

$("#add-event").addEventListener("click", addTimelineEvent);

$("#add-event-bottom").addEventListener("click", addTimelineEvent);
