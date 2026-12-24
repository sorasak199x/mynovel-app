import { authenticatedUser, data, libraryStore, setActiveProject, workspace } from "./session.js";
import { prepareProjectPage } from "../data/projects.js";
import { $ } from "../ui/dom.js";
import { showProjectLoadError } from "../ui/feedback.js";

const pageLabels = {
  overview: "หน้าหลัก",
  characters: "แผนผังตัวละคร",
  "character-info": "ข้อมูลตัวละคร",
  worldbuilding: "สารานุกรม",
  maps: "แผนที่",
  treatment: "ทรีตเมนต์",
  timeline: "ไทม์ไลน์",
  chapters: "เนื้อหารายตอน",
  vocabulary: "คลังคำศัพท์",
  phrases: "คลังสำนวน",
  assistant: "ปรึกษานิยาย",
};

let views;
let onNavigate;
let activePage;
let navigation = 0;

// In the horizontal menu, reveal a tab opened from a shortcut without
// scrolling the editor or disturbing a tab that is already in view.
function revealActiveTool() {
  const nav = $("#project-nav");
  if (nav.hidden || nav.scrollWidth <= nav.clientWidth) return;
  const tab = nav.querySelector("button.active");
  if (!tab) return;
  const strip = nav.getBoundingClientRect();
  const item = tab.getBoundingClientRect();
  if (item.left < strip.left || item.right > strip.right - 14) {
    nav.scrollLeft += item.left - strip.left - (strip.width - item.width) / 2;
  }
}

function updateNavigation(page) {
  document.querySelectorAll(".page").forEach(section => section.classList.toggle("active", section.id === page));
  $("#library-link").classList.toggle("active", page === "library");
  document.querySelectorAll("#project-nav [data-page]").forEach(button => {
    button.classList.toggle("active", button.dataset.page === page);
  });
  $("#project-nav").hidden = !data;
  $("#project-nav-label").hidden = !data;
  $("#save-state").hidden = !authenticatedUser;
  $("#crumb-separator").hidden = page === "library";
  $("#crumb-page").textContent =
    page === "library" ? "" : `${data.title || "นิยายไม่มีชื่อ"} / ${pageLabels[page] || ""}`;
  onNavigate(page);
  if (data) requestAnimationFrame(revealActiveTool);
}

export function showPage(page) {
  if (!data) page = "library";
  const view = views[page];
  const request = ++navigation;
  if (activePage) {
    document.getElementById(activePage)?.removeAttribute("aria-busy");
    if (activePage !== page) views[activePage].leave?.();
  }
  activePage = page;
  updateNavigation(page);

  const container = document.getElementById(page);
  const project = data;
  const render = () => {
    container?.querySelector(".project-data-load-error")?.remove();
    view.render(page);
  };

  // Fetch page code and project sections in parallel. An older response must
  // never redraw a revisited page or clear the new visit's loading indicator.
  const sections = prepareProjectPage(page);
  const feature = view.prepare?.();
  if (!sections && !feature) {
    render();
    return;
  }
  container?.setAttribute("aria-busy", "true");
  void Promise.all([sections, feature])
    .then(() => {
      if (request === navigation && project === data) render();
    })
    .catch(error => {
      if (request === navigation && project === data) {
        if (page === "maps") $("#map-opening").hidden = true;
        console.error(`Could not load ${page}:`, error);
        showProjectLoadError(page, error);
      }
    })
    .finally(() => {
      if (request === navigation) container?.removeAttribute("aria-busy");
    });
}

function returnToLibrary() {
  if (data) libraryStore?.release(data);
  setActiveProject(null);
  workspace.activeProjectId = null;
  showPage("library");
}

export function initRouter(pages, onPageChange) {
  views = pages;
  onNavigate = onPageChange;
  new ResizeObserver(revealActiveTool).observe($("#project-nav"));
  $("#library-link").addEventListener("click", returnToLibrary);
  $("#crumb-library").addEventListener("click", returnToLibrary);
  document.querySelectorAll("#project-nav [data-page], [data-goto]").forEach(button => {
    button.addEventListener("click", () => showPage(button.dataset.page || button.dataset.goto));
  });
}
