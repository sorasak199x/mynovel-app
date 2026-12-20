import { data, libraryStore } from "../app/session.js";
import { sectionSaver } from "../data/save.js";
import { $ } from "../ui/dom.js";
import { showProjectLoadError } from "../ui/feedback.js";

const save = sectionSaver("maps");

// A hidden iframe still owns its canvases, editor history and project closures.
// Release it as soon as the project is replaced, even if the next load fails.
export function resetCartographer() {
  const frame = $("#cartographer-frame");
  if (!frame.hasAttribute("src")) return;
  frame.request = null;
  frame.onload = frame.cartographerReady = null;
  frame.projectOwner = frame.savedAtlas = null;
  frame.setAttribute("data-opening", "");
  $("#map-opening").hidden = true;
  frame.removeAttribute("src");
}

export function syncMapSession() {
  const frame = $("#cartographer-frame");
  if (frame.projectOwner && frame.projectOwner !== data) resetCartographer();
}

export async function openCartographer() {
  if (!data) return;
  syncMapSession();
  const frame = $("#cartographer-frame");
  if (!frame.getAttribute("src")) {
    frame.projectOwner = data;
    $("#map-opening").hidden = false;
    frame.cartographerReady = () => {
      if (data && $("#maps").classList.contains("active")) openCartographer();
    };
    frame.onload = frame.cartographerReady;
    frame.src = "pages/cartographer.html?v=modules-2";
    return;
  }
  const editor = frame.contentWindow;
  if (!editor?.loadCartographer) return;
  const project = data;
  const saved = project.cartographer;
  if (frame.request && frame.projectOwner === project && frame.savedAtlas === saved) return;
  const store = libraryStore;
  const request = {};
  frame.request = request;
  frame.savedAtlas = saved;
  const current = () => frame.request === request && data === project && frame.contentWindow === editor;
  frame.setAttribute("data-opening", "");
  $("#map-opening").hidden = false;
  const present = () => {
    if (!current()) return;
    frame.removeAttribute("data-opening");
    $("#map-opening").hidden = true;
  };
  let initial = saved;
  const activeWorld = saved?.worlds?.find(w => w.id === saved.active) || saved?.worlds?.[0];
  if (activeWorld?.fableWorldRef) {
    try {
      const world = await store.readWorld(activeWorld.fableWorldRef);
      if (!current() || project.cartographer !== saved || !store.current()) return;
      if (world.id !== activeWorld.id) throw new Error("รหัสแผนที่ไม่ตรงกับรายการ");
      initial = { ...saved, worlds: saved.worlds.map(w => (w === activeWorld ? world : w)) };
    } catch (error) {
      if (current()) {
        frame.request = null;
        $("#map-opening").hidden = true;
        showProjectLoadError("maps", error);
      }
      return;
    }
  }
  editor.loadCartographer(
    initial,
    state => {
      if (!current()) return;
      project.cartographer = state;
      frame.savedAtlas = state;
      save();
    },
    ref => store.readWorld(ref),
    present
  );
}
