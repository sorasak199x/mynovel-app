import { data, libraryStore } from "../app/session.js";
import { sameWorkspaceValue } from "../data/merge.js";
import { save } from "../data/save.js";
import { $ } from "../ui/dom.js";
import { showProjectLoadError } from "../ui/feedback.js";

export async function openCartographer() {
  const frame = $("#cartographer-frame");
  if (!frame.getAttribute("src")) {
    frame.cartographerReady = () => {
      if (data && $("#maps").classList.contains("active")) openCartographer();
    };
    frame.onload = frame.cartographerReady;
    frame.src = "pages/cartographer.html?v=modules-1";
    return;
  }
  const editor = frame.contentWindow;
  if (!editor?.loadCartographer) return;
  const project = data;
  const saved = project.cartographer;
  if (frame.projectOwner === project && sameWorkspaceValue(frame.savedAtlas, saved)) return;
  const store = libraryStore;
  frame.setAttribute("data-opening", "");
  $("#map-opening").hidden = false;
  const present = () => {
    if (frame.projectOwner !== project || frame.contentWindow !== editor) return;
    frame.removeAttribute("data-opening");
    $("#map-opening").hidden = true;
  };
  let initial = saved;
  const activeWorld = saved?.worlds?.find(w => w.id === saved.active) || saved?.worlds?.[0];
  if (activeWorld?.fableWorldRef) {
    try {
      const world = await store.read(activeWorld.fableWorldRef);
      if (data !== project || project.cartographer !== saved || !store.current()) return;
      if (world.id !== activeWorld.id) throw new Error("รหัสแผนที่ไม่ตรงกับรายการ");
      initial = { ...saved, worlds: saved.worlds.map(w => (w === activeWorld ? world : w)) };
    } catch (error) {
      if (data === project) {
        $("#map-opening").hidden = true;
        showProjectLoadError("maps", error);
      }
      return;
    }
  }
  frame.projectOwner = project;
  frame.savedAtlas = saved;
  editor.loadCartographer(
    initial,
    state => {
      if (data !== project) return;
      project.cartographer = state;
      frame.savedAtlas = state;
      save();
    },
    ref => store.read(ref),
    present
  );
}
