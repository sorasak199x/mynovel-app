// Animate a bounded set of small elements, independently of editor input and map rendering.
const root = document.documentElement;
const embedded = window !== window.parent;
const toggle = document.querySelector("#appearance-motion");
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const key = "fable.appearance.motion";
const liveScenes = new Set();
const sparks = new Set();
let enabled = true;
try { enabled = localStorage.getItem(key) !== "off"; } catch {}

function motionAllowed() {
  return enabled && !reduced.matches && !document.hidden;
}

function makeLayer(host, type) {
  const layer = document.createElement("span");
  layer.className = "theme-fx " + type;
  layer.setAttribute("aria-hidden", "true");
  host.prepend(layer);
  return layer;
}

const main = document.querySelector(".app > .main");
const sky = main && makeLayer(main, "theme-sky");
const views = new IntersectionObserver(entries => {
  for (const { target, isIntersecting } of entries) {
    if (isIntersecting) liveScenes.add(target);
    else liveScenes.delete(target);
    populate(target);
  }
});
for (const host of document.querySelectorAll(".writing-scene, .lex-art, .theme-scenery")) {
  views.observe(makeLayer(host, "theme-weather"));
}

// Number of motes, base duration and duration spread for each landscape.
const profiles = {
  original: [16, 5, 6],
  midnight: [3, 6, 4],
  amber: [14, 3, 4],
  paper: [24, 6, 6],
  ink: [7, 6, 6],
  sakura: [15, 6, 5],
};

function populate(layer) {
  const miniature = layer.parentElement.classList.contains("theme-scenery");
  const isSky = layer === sky;
  const active = motionAllowed() && (isSky || liveScenes.has(layer));
  const theme = layer.parentElement.closest("[data-skin]")?.dataset.skin || root.dataset.theme || "original";
  if (layer.dataset.effect === (active ? theme : "")) return;
  layer.replaceChildren();
  layer.dataset.effect = active ? theme : "";
  if (!active) return;
  const [amount, speed, spread] = profiles[theme] || profiles.original;
  const total = miniature ? Math.ceil(amount * .55) : amount;
  const fragment = document.createDocumentFragment();
  for (let i = 0; i < total; i++) {
    const particle = document.createElement("i");
    const seconds = (speed + (i * 7.23 % spread)) * (isSky ? 1.55 : 1);
    const phase = theme === "midnight" ? [0.06, .44, .74][i] : ((i * .618 + .13) % 1);
    const x = theme === "midnight" ? [79, 56, 99][i] : (i * 37 + 9) % 99;
    particle.style.left = x + "%";
    particle.style.setProperty("--drift", (i % 2 ? -1 : 1) * (5 + (i * 11 % 14)) + "cqw");
    particle.style.setProperty("--height", (i * 19 + 7) % 84 + "%");
    particle.style.setProperty("--size", ((4 + i * 13 % 7) * (miniature ? .64 : 1)) + "px");
    particle.style.animationDuration = seconds + "s";
    particle.style.animationDelay = -(seconds * phase) + "s";
    fragment.append(particle);
  }
  layer.append(fragment);
}

function refreshEffects() {
  root.dataset.motion = motionAllowed() ? "on" : "off";
  if (toggle) {
    toggle.checked = enabled && !reduced.matches;
    toggle.disabled = reduced.matches;
    document.getElementById("motion-label").textContent = reduced.matches
      ? "ลดการเคลื่อนไหวตามอุปกรณ์" : "แอนิเมชันพื้นหลังและปุ่ม";
  }
  if (sky) populate(sky);
  for (const layer of liveScenes) populate(layer);
  if (!motionAllowed()) {
    for (const spark of sparks) spark.remove();
    sparks.clear();
  }
}

toggle?.addEventListener("change", () => {
  enabled = toggle.checked;
  try { localStorage.setItem(key, enabled ? "on" : "off"); } catch {}
  refreshEffects();
});
// The embedded map and the parent also synchronize when device storage is blocked.
if (embedded) {
  try {
    const parentRoot = window.parent.document.documentElement;
    const syncParent = () => {
      enabled = parentRoot.dataset.motion !== "off";
      refreshEffects();
    };
    new MutationObserver(syncParent).observe(parentRoot, { attributes:true, attributeFilter:["data-motion"] });
    syncParent();
  } catch {}
}
window.addEventListener("storage", event => {
  if (event.key === key || event.key === null) {
    enabled = event.newValue !== "off";
    refreshEffects();
  }
});
reduced.addEventListener("change", refreshEffects);
document.addEventListener("visibilitychange", refreshEffects);
new MutationObserver(refreshEffects).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
refreshEffects();

// Keep click feedback out of editable content. Never modify a button's layout or drag transform.
document.addEventListener("click", event => {
  if (!motionAllowed() || !(event.target instanceof Element)) return;
  const control = event.target.closest("button, .theme-option, .motion-switch");
  if (!control || control.matches(":disabled,[aria-disabled=true]") ||
      control.closest("[contenteditable=true]") || (control.matches("label") && event.target.matches("input") && !event.detail)) return;
  const bounds = control.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  const x = event.detail ? event.clientX : bounds.left + bounds.width / 2;
  const y = event.detail ? event.clientY : bounds.top + bounds.height / 2;
  const burst = document.createElement("span");
  burst.className = "theme-burst";
  burst.setAttribute("aria-hidden", "true");
  burst.style.left = x + "px";
  burst.style.top = y + "px";
  burst.dataset.effect = control.closest("[data-skin]")?.dataset.skin || root.dataset.theme || "original";
  for (let i = 0; i < 6; i++) {
    const mote = document.createElement("i");
    mote.style.setProperty("--angle", (i * 60 - 18) + "deg");
    mote.style.setProperty("--travel", (i % 2 ? 26 : 36) + "px");
    burst.append(mote);
  }
  if (sparks.size >= 4) {
    const first = sparks.values().next().value;
    first.remove();
    sparks.delete(first);
  }
  sparks.add(burst);
  (control.closest("dialog[open]") || document.fullscreenElement || document.body).append(burst);
  setTimeout(() => {
    burst.remove();
    sparks.delete(burst);
  }, 580);
}, true);
