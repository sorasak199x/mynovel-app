import { showPage } from "../app/router.js";
import { data } from "../app/session.js";
import { sectionSaver } from "../data/save.js";
import { requestDeleteConfirmation } from "../ui/dialogs.js";
import { $, escapeHTML } from "../ui/dom.js";
import { selectTreatmentEpisode, showTreatment } from "./treatment.js";
import { dial, timeIcon } from "./timeline-art.js";
import {
  episodeChips, episodeOptions, eventEditor, eventFields, eventTitle,
  overview, rail, railText, spans,
} from "./timeline-view.js";

export { leaveTreatment } from "./treatment.js";

const save = sectionSaver("treatment");
const page = $("#timeline");
const list = $("#timeline-list");
const path = $("#timeline-rail");
const search = $("#timeline-search");
const browse = $("#timeline-browse");
const summary = $("#timeline-summary");
const mode = $("#timeline-overview-toggle");
const picker = $("#timeline-select");
const nameInput = $("#timeline-name");
const deleteDialog = $("#delete-timeline-dialog");
const compact = matchMedia("(max-width: 900px)");
const selected = new WeakMap();
let active = 0;
let editingName;
let deleting;
let filterTimer;

page.querySelectorAll("[data-time-icon]").forEach(node => node.outerHTML = timeIcon(node.dataset.timeIcon));

function currentTimeline() {
  const treatment = data?.treatment;
  return treatment?.timelines.find(item => item.id === treatment.activeTimelineId) || treatment?.timelines[0];
}

export function renderTreatment() {
  showTreatment((timelineId, eventId) => {
    const timeline = data?.treatment.timelines.find(item => item.id === timelineId);
    if (!timeline?.events.some(item => item.id === eventId)) return;
    selected.set(timeline, eventId);
    if (data.treatment.activeTimelineId !== timelineId) {
      data.treatment.activeTimelineId = timelineId;
      save();
    }
    showPage("timeline");
  });
}

function selectEvent(timeline, index) {
  active = index;
  selected.set(timeline, timeline.events[index]?.id);
}

function revealPoint() {
  const point = path.querySelector('[aria-current="true"]');
  if (!point || !path.clientHeight) return;
  const offset = point.getBoundingClientRect().top - path.getBoundingClientRect().top;
  if (offset < 0 || offset + point.offsetHeight > path.clientHeight) {
    path.scrollTop += offset - (path.clientHeight - point.offsetHeight) / 2;
  }
}

function drawRail() {
  clearTimeout(filterTimer);
  const events = currentTimeline().events;
  const groups = spans(events, search.value);
  path.innerHTML = rail(groups, active);
  const count = groups.reduce((sum, group) => sum + group.items.length, 0);
  $("#timeline-no-match").hidden = !!count;
  $("#timeline-count").textContent = `${count === events.length ? "" : count + " / "}${events.length} เหตุการณ์`;
  if (!search.value) revealPoint();
}

function queueFilter() {
  clearTimeout(filterTimer);
  filterTimer = setTimeout(drawRail, 120);
}

function setOutline(open) {
  const narrow = compact.matches;
  browse.setAttribute("aria-expanded", String(open && narrow));
  $("#timeline-outline").hidden = narrow && !open;
  list.hidden = narrow && open;
  revealPoint();
}

function setOverview(open) {
  mode.setAttribute("aria-pressed", String(open));
  $("#timeline-overview").hidden = !open;
  $("#timeline-workspace").hidden = open;
  summary.replaceChildren();
  if (!open) {
    setOutline(false);
    return;
  }
  summary.innerHTML = overview(currentTimeline().events, active);
  const point = summary.querySelector('[aria-current="true"]');
  if (point) {
    summary.scrollLeft = 0;
    const x = point.getBoundingClientRect().left - summary.getBoundingClientRect().left;
    if (x + point.offsetWidth > summary.clientWidth) {
      summary.scrollLeft = x - (summary.clientWidth - point.offsetWidth) / 2;
    }
  }
  updatePan();
}

function updatePan() {
  $('[data-pan="-1"]').disabled = summary.scrollLeft < 1;
  $('[data-pan="1"]').disabled = summary.scrollLeft + summary.clientWidth >= summary.scrollWidth - 1;
}

function fit(textarea) {
  if (CSS.supports("field-sizing","content") || !textarea.clientWidth) return;
  textarea.style.height = "auto";
  textarea.style.height = textarea.scrollHeight + 2 + "px";
}

function drawEditor() {
  const { events } = currentTimeline();
  list.innerHTML = eventEditor(events, active, data.treatment.episodes);
  list.querySelectorAll("textarea").forEach(input => {
    input.value = events[active][input.dataset.eventKey] || "";
    fit(input);
  });
  list.scrollTop = 0;
}

function choose(index) {
  const timeline = currentTimeline();
  if (!timeline?.events[index]) return;
  const changed = index !== active;
  selectEvent(timeline, index);
  setOverview(false);
  if (!path.querySelector(`[data-pick-event="${index}"]`)) {
    search.value = "";
    drawRail();
  } else {
    path.querySelector('[aria-current="true"]')?.setAttribute("aria-current", "false");
    path.querySelector(`[data-pick-event="${index}"]`).setAttribute("aria-current", "true");
    revealPoint();
  }
  if (changed) drawEditor();
}

function renderWorkspace() {
  const timeline = currentTimeline();
  const empty = !timeline.events.length;
  const previous = selected.get(timeline);
  selectEvent(timeline, Math.max(0, timeline.events.findIndex(event => event.id === previous)));
  search.value = "";
  clearTimeout(filterTimer);
  setOverview(false);
  list.replaceChildren();
  $("#timeline-empty").hidden = !empty;
  $("#timeline-empty .chronicle-art")?.remove();
  $("#timeline-workspace").hidden = empty;
  mode.hidden = empty;
  browse.hidden = empty;
  drawRail();
  if (empty) $("#timeline-empty").insertAdjacentHTML("afterbegin", dial);
  else drawEditor();
}

function renderPicker() {
  const timelines = data.treatment.timelines;
  picker.innerHTML = timelines.map((item, i) =>
    `<option value="${escapeHTML(item.id)}">${escapeHTML(item.name || "ไทม์ไลน์ " + (i + 1))}</option>`
  ).join("");
  picker.value = currentTimeline().id;
  picker.hidden = false;
  nameInput.hidden = true;
  $("#delete-timeline").disabled = timelines.length <= 1;
}

export function renderTimeline() {
  if (!data) return;
  const { timelines } = data.treatment;
  if (!timelines.length) timelines.push({ id: `timeline-${Date.now()}-main`, name: "ไทม์ไลน์หลัก", events: [] });
  data.treatment.activeTimelineId = currentTimeline().id;
  renderPicker();
  renderWorkspace();
}

export function leaveTimeline() {
  clearTimeout(filterTimer);
  editingName = undefined;
  deleting = undefined;
  if (deleteDialog.open) deleteDialog.close();
  closeMenus();
  search.value = "";
  nameInput.value = "";
  [list, path, summary, picker].forEach(node => node.replaceChildren());
  $("#timeline-overview").hidden = true;
  $("#timeline-workspace").hidden = true;
  $("#timeline-empty").hidden = true;
}

function closeMenus() {
  page.querySelectorAll('.chronicle-menu:not([hidden])').forEach(menu => {
    menu.hidden = true;
    page.querySelector(`[aria-controls="${menu.id}"]`).setAttribute("aria-expanded","false");
  });
}

function toggleMenu(trigger) {
  const menu = document.getElementById(trigger.getAttribute("aria-controls"));
  const open = menu.hidden;
  closeMenus();
  menu.hidden = !open;
  trigger.setAttribute("aria-expanded", String(open));
}

document.addEventListener("click", e => {
  if (page.classList.contains("active") && !e.target.closest("#timeline-event-more,#timeline-manage")) closeMenus();
});
page.addEventListener("keydown", e => {
  if (e.key !== "Escape" || e.isComposing) return;
  const menu = page.querySelector(".chronicle-menu:not([hidden])");
  if (menu) {
    closeMenus();
    page.querySelector(`[aria-controls="${menu.id}"]`).focus();
  } else if ($("#timeline-pair-panel:not([hidden])")) {
    $("#timeline-pair").click();
    $("#timeline-pair").focus();
  }
});

picker.addEventListener("change", () => {
  if (!data || !data.treatment.timelines.some(item => item.id === picker.value)) return;
  data.treatment.activeTimelineId = picker.value;
  save();
  renderTimeline();
});

$("#timeline-manage").addEventListener("click", e => toggleMenu(e.currentTarget));
function rename() {
  editingName = currentTimeline();
  picker.hidden = true;
  nameInput.value = editingName.name;
  nameInput.hidden = false;
  nameInput.focus();
  nameInput.select();
}
$("#edit-timeline-name").addEventListener("click", rename);
nameInput.addEventListener("keydown", e => {
  if (e.isComposing || !["Enter","Escape"].includes(e.key)) return;
  e.preventDefault();
  if (e.key === "Escape") nameInput.value = editingName.name;
  nameInput.blur();
});
nameInput.addEventListener("blur", () => {
  if (!editingName || currentTimeline() !== editingName) return;
  const name = nameInput.value.trim();
  if (name && name !== editingName.name) {
    editingName.name = name;
    save();
  }
  editingName = undefined;
  renderPicker();
});

$("#add-timeline").addEventListener("click", () => {
  const timelines = data.treatment.timelines;
  const id = `timeline-${Date.now()}-${Math.random().toString(36).slice(2,7)}`;
  timelines.push({ id, name: `ไทม์ไลน์ ${timelines.length + 1}`, events: [] });
  data.treatment.activeTimelineId = id;
  save();
  renderTimeline();
  rename();
});
$("#delete-timeline").addEventListener("click", () => {
  if (!data || data.treatment.timelines.length <= 1) return;
  deleting = currentTimeline();
  $("#delete-timeline-message").textContent =
    `ลบ “${deleting.name}” และเหตุการณ์ทั้งหมด ${deleting.events.length} รายการหรือไม่? ตอนในทรีตเมนต์จะยังอยู่`;
  deleteDialog.showModal();
});
for (const id of ["#close-delete-timeline-dialog","#cancel-delete-timeline"]) {
  $(id).addEventListener("click", () => deleteDialog.close());
}
deleteDialog.addEventListener("close", () => { deleting = undefined; });
$("#confirm-delete-timeline").addEventListener("click", () => {
  const timeline = deleting;
  deleteDialog.close();
  if (!timeline || currentTimeline() !== timeline || data.treatment.timelines.length <= 1) return;
  data.treatment.timelines = data.treatment.timelines.filter(item => item !== timeline);
  data.treatment.activeTimelineId = data.treatment.timelines[0].id;
  save();
  renderTimeline();
});

search.addEventListener("input", queueFilter);
$("#timeline-clear").addEventListener("click", () => {
  search.value = "";
  drawRail();
  search.focus();
});
compact.addEventListener("change", () => setOutline(false));
browse.addEventListener("click", () => {
  if (!$("#timeline-overview").hidden) setOverview(false);
  setOutline(browse.getAttribute("aria-expanded") !== "true");
});
path.addEventListener("click", e => {
  const point = e.target.closest("[data-pick-event]");
  if (point) choose(Number(point.dataset.pickEvent));
});
mode.addEventListener("click", () => {
  setOutline(false);
  setOverview($("#timeline-overview").hidden);
});
summary.addEventListener("click", e => {
  const point = e.target.closest("[data-summary-event-index]");
  if (point) choose(Number(point.dataset.summaryEventIndex));
});
summary.addEventListener("scroll", updatePan);
new ResizeObserver(updatePan).observe(summary);
page.querySelectorAll("[data-pan]").forEach(button => button.addEventListener("click", () => {
  summary.scrollBy({ left: Number(button.dataset.pan) * summary.clientWidth * .8,
    behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
}));

function addEvent(index) {
  const timeline = currentTimeline();
  const item = {
    id: `event-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,
    title: "", date: "", when: "", era: "", cast: "", details: "", notes: "", treatmentEpisodeIds: [],
  };
  timeline.events.splice(index, 0, item);
  selectEvent(timeline, index);
  save();
  renderWorkspace();
  $(".chronicle-title").focus();
}
for (const id of ["#add-event","#add-event-bottom"]) {
  $(id).addEventListener("click", () => addEvent(currentTimeline().events.length));
}

function removeEvent(timeline, item) {
  requestDeleteConfirmation(
    `ลบเหตุการณ์ “${eventTitle(item)}” จากไทม์ไลน์ “${timeline.name}” หรือไม่? ตอนในทรีตเมนต์จะยังอยู่`,
    () => {
      if (currentTimeline() !== timeline || timeline.events[active] !== item) return;
      timeline.events.splice(active, 1);
      selectEvent(timeline, Math.max(0, Math.min(active, timeline.events.length - 1)));
      save();
      renderWorkspace();
    }, "ลบเหตุการณ์?", "ลบเหตุการณ์"
  );
}

function updatePoint(item) {
  if (search.value) return queueFilter();
  const point = path.querySelector(`[data-pick-event="${active}"]`);
  if (point) point.innerHTML = railText(item, active);
}

function renderPairList() {
  $("#timeline-pair-list").innerHTML = episodeOptions(currentTimeline().events[active],
    data.treatment.episodes, $("#timeline-pair-search").value);
}

list.addEventListener("input", e => {
  const input = e.target;
  if (input.id === "timeline-pair-search") return renderPairList();
  const key = input.dataset.eventKey;
  if (!eventFields.includes(key)) return;
  const item = currentTimeline()?.events[active];
  if (!item || active !== Number(input.dataset.eventIndex)) return;
  item[key] = input.value;
  if (input.tagName === "TEXTAREA") fit(input);
  if (search.value || key === "era") queueFilter();
  else if (key === "title" || key === "date" || key === "when" || (key === "details" && !item.title)) updatePoint(item);
  save();
});
list.addEventListener("keydown", e => {
  if (!e.isComposing && e.key === "Enter" && e.target.dataset.eventKey === "title") {
    e.preventDefault();
    list.querySelector('[data-event-key="details"]').focus();
  }
});
list.addEventListener("toggle", e => {
  if (e.target.id === "timeline-notes" && e.target.open) fit(e.target.querySelector("textarea"));
}, true);
if (!CSS.supports("field-sizing", "content")) {
  new ResizeObserver(() => list.querySelectorAll("textarea").forEach(fit)).observe(list);
}

list.addEventListener("change", e => {
  const input = e.target.closest("[data-pair-episode]");
  if (!input || !data) return;
  const item = currentTimeline().events[active];
  const episode = data.treatment.episodes[Number(input.dataset.pairEpisode)];
  if (!episode || !item) return;
  const ids = new Set(item.treatmentEpisodeIds);
  if (input.checked) ids.add(episode.id);
  else ids.delete(episode.id);
  item.treatmentEpisodeIds = [...ids];
  save();
  $("#timeline-chips").innerHTML = episodeChips(item, data.treatment.episodes);
  updatePoint(item);
});

list.addEventListener("click", e => {
  const button = e.target.closest("button");
  if (!button || !data) return;
  const timeline = currentTimeline();
  const events = timeline.events;
  const action = button.dataset;
  if (button.id === "timeline-event-more") return toggleMenu(button);
  if (action.stepEvent) return choose(active + Number(action.stepEvent));
  if (action.insertEvent != null) return addEvent(active + 1);
  if (action.deleteEvent != null) return removeEvent(timeline, events[active]);
  if (action.moveEvent != null) {
    const next = active + Number(action.direction);
    if (!events[next]) return;
    [events[active], events[next]] = [events[next], events[active]];
    save();
    renderWorkspace();
    $("#timeline-event-more").focus();
  } else if (action.goEpisode != null) {
    const target = data.treatment.episodes[Number(action.goEpisode)];
    if (!target) return;
    selectTreatmentEpisode(target.id);
    showPage("treatment");
  } else if (button.id === "timeline-pair") {
    const panel = $("#timeline-pair-panel");
    panel.hidden = !panel.hidden;
    button.setAttribute("aria-expanded", String(!panel.hidden));
    if (!panel.hidden) {
      $("#timeline-pair-search").value = "";
      renderPairList();
      panel.scrollIntoView({block:"nearest"});
    }
  }
});
