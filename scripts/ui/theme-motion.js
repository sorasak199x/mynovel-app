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
for (const host of document.querySelectorAll(".writing-scene, .lex-art, .theme-scenery, .sidebar-scene")) {
  views.observe(makeLayer(host, "theme-weather"));
}

// Stagger each kind of motion independently so scenes stay active without rapid flashes.
// Keep particle counts bounded even on large screens. Cards and the sidebar use smaller sets.
const profiles = {
  original: [
    { kind: "rain", count: 34, duration: 1.3, spread: .8 },
    { kind: "ripple", count: 8, duration: 2.5, spread: 1.3, sceneOnly: true },
  ],
  midnight: [
    { kind: "meteor", count: 3, duration: 5.4, spread: 0 },
    { kind: "star", count: 17, duration: 2.6, spread: 2 },
  ],
  amber: [
    { kind: "gull", count: 4, duration: 12, spread: 0 },
    { kind: "wave", count: 18, duration: 2.8, spread: 2 },
  ],
  paper: [{ kind: "snow", count: 36, duration: 4.3, spread: 3 }],
  ink: [{ kind: "firefly", count: 18, duration: 4.2, spread: 3.4 }],
  sakura: [{ kind: "petal", count: 22, duration: 4.6, spread: 3 }],
};

function placeParticle(kind, i, count, sky) {
  // A low-discrepancy sequence keeps the first frame evenly scattered at both sizes.
  const x = (i * 75.48777 + 9) % 100;
  const y = (i * 23 + 7) % 83;
  const phase = (i * .56984 + .13) % 1;
  switch (kind) {
    case "meteor":
      return [[76, 51, 98][i], [8, 2, 16][i], .08 + i / count];
    case "star":
      return [x, sky ? y : 5 + y * .41, phase];
    case "gull":
      return [0, 12 + (i * 13) % 23, .29 + i / count];
    case "wave":
      return sky ? [x, y, phase] : [6 + x * .42, 52 + y * .42, phase];
    case "ripple":
      return [30 + x * .36, 67 + y * .31, phase];
    case "firefly":
      return [x, sky ? y : 35 + y * .69, phase];
    default:
      return [x, 0, phase];
  }
}

function populate(layer) {
  const host = layer.parentElement;
  const miniature = host.matches(".theme-scenery, .sidebar-scene");
  const isSky = layer === sky;
  const active = motionAllowed() && (isSky || liveScenes.has(layer));
  const theme = host.closest("[data-skin]")?.dataset.skin || root.dataset.theme || "original";
  if (layer.dataset.effect === (active ? theme : "")) return;
  layer.replaceChildren();
  layer.dataset.effect = active ? theme : "";
  if (!active) return;
  const fragment = document.createDocumentFragment();
  for (const { kind, count, duration, spread, sceneOnly } of profiles[theme] || profiles.original) {
    if (isSky && sceneOnly) continue;
    const total = miniature ? Math.ceil(count * .59) : count;
    for (let i = 0; i < total; i++) {
      const particle = document.createElement("i");
      particle.className = "fx-" + kind;
      const [x, y, phase] = placeParticle(kind, i, total, isSky);
      const seconds = (duration + ((i * .418) % 1) * spread) * (isSky ? 1.35 : 1);
      particle.style.left = x + "%";
      particle.style.top = y + "%";
      particle.style.setProperty("--drift", (i % 2 ? -1 : 1) * (5 + (i * 11 % 14)) + "cqw");
      particle.style.setProperty("--size", ((4 + i * 13 % 7) * (miniature ? .68 : 1)) + "px");
      particle.style.animationDuration = seconds + "s";
      particle.style.animationDelay = -(seconds * phase) + "s";
      fragment.append(particle);
    }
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
