import { data } from "../app/session.js";
import { sectionSaver } from "../data/save.js";
import { requestDeleteConfirmation } from "../ui/dialogs.js";
import { $ } from "../ui/dom.js";
import { icon, landscape } from "./treatment-art.js";
import {
  editor, episodeLinks, eventLabel, eventOption, matchesEpisode, outlineRow, readEntry, rowText,
} from "./treatment-view.js";

const save = sectionSaver("treatment");
const page = $("#treatment");
const rows = $("#treatment-rows");
const list = $("#treatment-list");
const search = $("#treatment-search");
const browse = $("#treatment-browse");
const compact = matchMedia("(max-width: 900px)");
const selections = new WeakMap();
let active = 0;
let reading = false;
let links = new Map();
let openTimeline;
let replaceLink;
let options = [];
let searchTimer;
let scrollFrame;

page.querySelectorAll("[data-story-icon]").forEach(node => node.outerHTML = icon(node.dataset.storyIcon));

function setOutline(open) {
  browse.setAttribute("aria-expanded", String(open));
  $("#treatment-outline").hidden = compact.matches && !open;
  list.hidden = compact.matches && open;
  if (!list.hidden) list.querySelectorAll("textarea").forEach(fit);
  if (open || !compact.matches) revealRow();
}

function revealRow() {
  const row = rows.children[active];
  if (!row || row.hidden || !rows.clientHeight) return;
  const y = row.offsetTop - rows.scrollTop;
  if (y < 0 || y + row.offsetHeight > rows.clientHeight) {
    rows.scrollTop = row.offsetTop - (rows.clientHeight - row.offsetHeight) / 2;
  }
}

function filterOutline() {
  clearTimeout(searchTimer);
  const episodes = data.treatment.episodes;
  const query = search.value.trim().toLocaleLowerCase();
  let visible = 0;
  episodes.forEach((episode, index) => {
    const match = matchesEpisode(episode, index, query);
    if (match) visible++;
    rows.children[index].hidden = !match;
  });
  $("#treatment-no-match").hidden = !!visible;
  $("#treatment-count").textContent = query ? `${visible} / ${episodes.length} ตอน` : `${episodes.length} ตอน`;
  if (!query) revealRow();
}

function scheduleSearch() {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(filterOutline, 100);
}

function select(index) {
  rows.children[active]?.setAttribute("aria-current", "false");
  active = index;
  rows.children[index]?.setAttribute("aria-current", "true");
  selections.set(data, data.treatment.episodes[index]?.id);
  revealRow();
}

function fit(input) {
  if (CSS.supports("field-sizing", "content") || input.tagName !== "TEXTAREA" || !input.clientWidth) return;
  input.style.height = "auto";
  input.style.height = input.scrollHeight + 2 + "px";
}

if (!CSS.supports("field-sizing", "content")) {
  // Recalculate line wraps for browsers without native textarea auto-sizing.
  new ResizeObserver(() => list.querySelectorAll("textarea").forEach(fit)).observe(list);
}

function renderPage() {
  cancelAnimationFrame(scrollFrame);
  replaceLink = undefined;
  options = [];
  const episodes = data.treatment.episodes;
  const episode = episodes[active];
  $("#treatment-write").setAttribute("aria-pressed", String(!reading));
  $("#treatment-read").setAttribute("aria-pressed", String(reading));
  setOutline(false);
  if (reading) {
    list.innerHTML = episodes.map((item, i) => readEntry(item, i, links.get(item.id))).join("");
    list.scrollTop = list.children[active].offsetTop;
    return;
  }
  list.innerHTML = editor(episode, active, episodes.length, links.get(episode.id) || []);
  list.querySelectorAll("textarea").forEach(input => {
    input.value = episode[input.dataset.treatmentEpisodeKey] || "";
    fit(input);
  });
  list.scrollTop = 0;
}

function renderWorkspace() {
  clearTimeout(searchTimer);
  const { episodes, timelines } = data.treatment;
  const empty = episodes.length === 0;
  const blank = $("#treatment-empty");
  blank.hidden = !empty;
  blank.querySelector(".story-landscape")?.remove();
  $("#treatment-workspace").hidden = empty;
  $(".treatment-modes").hidden = empty;
  browse.hidden = empty;
  $("#add-treatment-episode").hidden = empty;
  rows.replaceChildren();
  list.replaceChildren();
  links = episodeLinks(timelines);
  if (empty) {
    blank.insertAdjacentHTML("afterbegin", landscape);
    return;
  }
  rows.innerHTML = episodes.map((episode, i) => outlineRow(episode, i, i === active, links.has(episode.id))).join("");
  select(active);
  filterOutline();
  renderPage();
}

export function selectTreatmentEpisode(episodeId) {
  if (data) selections.set(data, episodeId);
}

export function showTreatment(openEvent) {
  openTimeline = openEvent;
  active = Math.max(0, data.treatment.episodes.findIndex(item => item.id === selections.get(data)));
  renderWorkspace();
}

export function leaveTreatment() {
  clearTimeout(searchTimer);
  cancelAnimationFrame(scrollFrame);
  search.value = "";
  reading = false;
  links.clear();
  options = [];
  replaceLink = undefined;
  rows.replaceChildren();
  list.replaceChildren();
  $("#treatment-empty").hidden = true;
  $("#treatment-workspace").hidden = true;
}

function addEpisode(index) {
  if (!data) return;
  const episode = {
    id: `treatment-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: "", timeSpan: "", details: "", notes: "",
  };
  data.treatment.episodes.splice(index, 0, episode);
  save();
  active = index;
  reading = false;
  search.value = "";
  renderWorkspace();
  $(".episode-title").focus();
}

function deleteEpisode(episode) {
  const project = data;
  requestDeleteConfirmation(
    `ลบตอน “${episode.title || "ยังไม่ได้ตั้งชื่อ"}” และนำการเชื่อมกับไทม์ไลน์ออกหรือไม่? เหตุการณ์ในไทม์ไลน์จะยังอยู่`,
    () => {
      if (project !== data || data.treatment.episodes[active] !== episode) return;
      for (const { event } of links.get(episode.id) || []) {
        event.treatmentEpisodeIds = event.treatmentEpisodeIds.filter(id => id !== episode.id);
      }
      data.treatment.episodes.splice(active, 1);
      active = Math.max(0, Math.min(active, data.treatment.episodes.length - 1));
      search.value = "";
      save();
      renderWorkspace();
    }, "ลบตอนทรีตเมนต์?", "ลบตอน"
  );
}

function choose(index, write = false) {
  if (!data.treatment.episodes[index]) return;
  if (!reading && index === active) {
    setOutline(false);
    return;
  }
  select(index);
  setOutline(false);
  if (write) reading = false;
  if (reading) list.scrollTop = list.children[index].offsetTop;
  else renderPage();
}

compact.addEventListener("change", () => setOutline(false));
browse.addEventListener("click", () => setOutline(browse.getAttribute("aria-expanded") !== "true"));
$("#add-treatment-episode").addEventListener("click", () => addEpisode(data.treatment.episodes.length));
$("#treatment-start").addEventListener("click", () => addEpisode(0));
$("#treatment-write").addEventListener("click", () => {
  if (reading) choose(active, true);
  else setOutline(false);
});
$("#treatment-read").addEventListener("click", () => {
  if (!reading) {
    reading = true;
    renderPage();
  } else setOutline(false);
});
search.addEventListener("input", scheduleSearch);
$("#treatment-clear").addEventListener("click", () => {
  search.value = "";
  filterOutline();
  search.focus();
});
rows.addEventListener("click", event => {
  const row = event.target.closest("[data-index]");
  if (row) choose(Number(row.dataset.index));
});

list.addEventListener("scroll", () => {
  if (!reading) return;
  cancelAnimationFrame(scrollFrame);
  scrollFrame = requestAnimationFrame(() => {
    if (!reading || !list.clientHeight) return;
    // Find the episode at the reading edge even when a floating chat covers it.
    let low = 0, high = list.children.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (list.children[middle].offsetTop <= list.scrollTop + 40) low = middle;
      else high = middle - 1;
    }
    if (low !== active) select(low);
  });
});

list.addEventListener("input", event => {
  const input = event.target;
  if (input.id === "event-query") return filterEvents();
  const key = input.dataset.treatmentEpisodeKey;
  if (!data || !["title", "timeSpan", "details", "notes"].includes(key)) return;
  const episode = data.treatment.episodes[active];
  if (episode.id !== input.dataset.treatmentEpisodeId) return;
  episode[key] = input.value;
  fit(input);
  if (key === "details") $("#episode-length").textContent = `${input.value.length.toLocaleString("th-TH")} ตัวอักษร`;
  if (key !== "notes") {
    const label = rows.children[active].querySelector(".episode-excerpt");
    const text = rowText(episode);
    if (label.innerHTML !== text) label.innerHTML = text;
  }
  if (search.value) scheduleSearch();
  if (key === "timeSpan") {
    $("#event-query").value = input.value;
    if (data.treatment.timelines.some(t => t.events.length)) showLinks(true);
  }
  save();
});

list.addEventListener("toggle", event => {
  if (event.target.id === "treatment-notes" && event.target.open) fit(event.target.querySelector("textarea"));
}, true);

function menu(open) {
  $("#episode-menu").hidden = !open;
  $("#treatment-more").setAttribute("aria-expanded", String(open));
}
document.addEventListener("click", event => {
  if ($("#episode-menu:not([hidden])") && !event.target.closest(".episode-controls")) menu(false);
});

list.addEventListener("click", event => {
  const button = event.target.closest("button");
  if (!button || !data) return;
  const action = button.dataset;
  const episodes = data.treatment.episodes;
  const episode = episodes[active];
  if (action.editIndex != null) return choose(Number(action.editIndex), true);
  if (button.id === "treatment-more") return menu($("#episode-menu").hidden);
  if (action.step) return choose(active + Number(action.step));
  if (action.insert != null) return addEpisode(active + 1);
  if (action.direction) {
    const next = active + Number(action.direction);
    if (!episodes[next]) return;
    [episodes[active], episodes[next]] = [episodes[next], episode];
    active = next;
    save();
    renderWorkspace();
    $("#treatment-more").focus();
    return;
  }
  if (action.deleteTreatmentEpisode) {
    menu(false);
    return deleteEpisode(episode);
  }
  handleLink(button, episode);
});

function showLinks(open) {
  $("#episode-links-toggle").setAttribute("aria-expanded", String(open));
  $("#episode-links").hidden = !open;
  replaceLink = undefined;
  list.querySelector(".episode-link.replacing")?.classList.remove("replacing");
  $("#event-cancel").hidden = true;
  if (open) filterEvents();
  else options = [];
}

function filterEvents() {
  const query = $("#event-query").value.trim().toLocaleLowerCase();
  const episode = data.treatment.episodes[active];
  const items = [];
  options = [];
  for (const timeline of data.treatment.timelines) {
    for (const event of timeline.events) {
      if (event.treatmentEpisodeIds?.includes(episode.id)) continue;
      const link = { timeline, event };
      const item = eventOption(link, options.length, query);
      if (!item) continue;
      items.push(item);
      options.push(link);
    }
  }
  $("#event-options").innerHTML = items.join("") || "<span>ไม่พบเหตุการณ์อื่นที่ตรงกัน</span>";
}

function detach(episode, link) {
  link.event.treatmentEpisodeIds = link.event.treatmentEpisodeIds.filter(id => id !== episode.id);
}

function connect(episode, link) {
  if (replaceLink) detach(episode, replaceLink);
  const event = link.event;
  event.treatmentEpisodeIds ||= [];
  if (!event.treatmentEpisodeIds.includes(episode.id)) event.treatmentEpisodeIds.push(episode.id);
  if (replaceLink ? episode.timeSpan === replaceLink.event.date : !links.has(episode.id)) {
    episode.timeSpan = event.date || "";
  }
  save();
  renderWorkspace();
}

function handleLink(button, episode) {
  const action = button.dataset;
  const current = links.get(episode.id) || [];
  if (button.id === "episode-links-toggle") {
    $("#event-query").value = "";
    showLinks($("#episode-links").hidden);
  } else if (action.openLink != null) {
    const { timeline, event } = current[action.openLink];
    openTimeline(timeline.id, event.id);
  } else if (action.replaceLink != null || button.id === "event-cancel") {
    replaceLink = current[action.replaceLink];
    $("#event-cancel").hidden = !replaceLink;
    list.querySelectorAll(".episode-link").forEach((row, index) =>
      row.classList.toggle("replacing", current[index] === replaceLink)
    );
    $("#event-query").value = "";
    filterEvents();
    $("#event-query").focus();
  } else if (action.unlink != null) {
    const link = current[action.unlink];
    const project = data;
    requestDeleteConfirmation(
      `ยกเลิกการเชื่อม “${eventLabel(link)}” กับตอนนี้หรือไม่? ข้อมูลทั้งสองส่วนจะยังคงอยู่`,
      () => {
        if (project !== data || data.treatment.episodes[active] !== episode) return;
        detach(episode, link);
        save();
        renderWorkspace();
      }, "ยกเลิกการเชื่อม?", "ยกเลิกการเชื่อม"
    );
  } else if (action.eventIndex != null) {
    connect(episode, options[action.eventIndex]);
  } else if (button.id === "event-create") {
    const { timelines, activeTimelineId } = data.treatment;
    const timeline = timelines.find(item => item.id === activeTimelineId) || timelines[0];
    if (!timeline) return;
    const event = {
      id: `event-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      date: episode.timeSpan || "", when: "", title: episode.title, era: "", cast: "", details: "",
    };
    timeline.events.push(event);
    connect(episode, { timeline, event });
    openTimeline(timeline.id, event.id);
  }
}

list.addEventListener("keydown", event => {
  if (event.isComposing) return;
  const input = event.target;
  if (input.classList.contains("episode-title") && event.key === "Enter") {
    event.preventDefault();
    $(".episode-details").focus();
  }
  if (event.key === "Escape" && $("#episode-menu:not([hidden])")) {
    menu(false);
    $("#treatment-more").focus();
  } else if (event.key === "Escape" && $("#episode-links:not([hidden])")) {
    showLinks(false);
    $("#episode-links-toggle").focus();
  } else if (["ArrowDown", "ArrowUp"].includes(event.key) && input.matches("#event-query, [data-event-index], [data-treatment-episode-key='timeSpan']")) {
    if ($("#episode-links").hidden) showLinks(true);
    const index = Number(input.dataset.eventIndex ?? -1);
    const target = event.key === "ArrowDown" ? $("#event-options").children[index + 1]
      : index > 0 ? $("#event-options").children[index - 1] : $("#event-query");
    if (target) {
      event.preventDefault();
      target.focus();
    }
  }
});
