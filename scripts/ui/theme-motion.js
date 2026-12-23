import { createMotionSettings } from "./theme-settings.js";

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
for (const host of document.querySelectorAll(".writing-scene, .lex-art, .theme-scenery, .sidebar-scene, #motion-preview")) {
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

const settings = createMotionSettings(Object.keys(profiles), updateScene);

function activeTheme() {
  return Object.hasOwn(profiles, root.dataset.theme) ? root.dataset.theme : "original";
}

function placeParticle(kind, i, count, sky, variation) {
  // Wrap offsets at the edges to avoid bunching particles around the center.
  const vary = (base, limit) => variation ? (base + limit * (1 + (Math.random() - .5) * variation)) % limit : base;
  const x = vary((i * 75.48777 + 9) % 100, 100);
  const y = vary((i * 23 + 7) % 83, 83);
  const phase = vary((i * .56984 + .13) % 1, 1);
  switch (kind) {
    case "meteor":
      return [45 + vary([31, 6, 53][i % 3], 54), 2 + vary([6, 0, 14][i % 3], 18), vary(.08 + i / count, 1)];
    case "star":
      return [x, sky ? y : 5 + y * .41, phase];
    case "gull":
      return [0, 12 + vary((i * 13) % 23, 23), vary(.29 + i / count, 1)];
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

function setSpeed(layer, speed) {
  // Changing playback rate preserves each particle's position as the slider moves.
  for (const animation of layer.getAnimations({ subtree: true })) {
    animation.playbackRate = speed / 100;
  }
}

function updateScene(theme, setting) {
  for (const layer of [sky, ...liveScenes]) {
    if (layer?.dataset.effect !== theme) continue;
    const prefs = settings.get(theme);
    if (setting === "size") layer.style.setProperty("--motion-size", prefs.size / 100);
    else if (setting === "speed") setSpeed(layer, prefs.speed);
    else populate(layer, true);
  }
}

function populate(layer, rebuild = false) {
  const host = layer.parentElement;
  const miniature = host.matches(".theme-scenery, .sidebar-scene");
  const isSky = layer === sky;
  const active = motionAllowed() && (isSky || liveScenes.has(layer));
  const theme = host.closest("[data-skin]")?.dataset.skin || activeTheme();
  if (!rebuild && layer.dataset.effect === (active ? theme : "")) return;
  layer.replaceChildren();
  layer.dataset.effect = active ? theme : "";
  if (!active) return;
  const { size, speed, frequency, randomness } = settings.get(theme);
  layer.style.setProperty("--motion-size", size / 100);
  const fragment = document.createDocumentFragment();
  for (const { kind, count, duration, spread, sceneOnly } of profiles[theme]) {
    if (isSky && sceneOnly) continue;
    const baseline = miniature ? Math.ceil(count * .59) : count;
    const total = Math.max(1, Math.round(baseline * frequency / 100));
    for (let i = 0; i < total; i++) {
      const particle = document.createElement("i");
      particle.className = "fx-" + kind;
      const [x, y, phase] = placeParticle(kind, i, total, isSky, randomness / 100);
      const seconds = (duration + ((i * .418) % 1) * spread) * (isSky ? 1.35 : 1);
      particle.style.left = x + "%";
      particle.style.top = y + "%";
      if (randomness && kind !== "star") {
        // Shift the next pass only at its invisible boundary. Ignore the gull's wing animation.
        particle.onanimationiteration = event => {
          if (event.pseudoElement) return;
          const [nextX, nextY] = placeParticle(kind, i, total, isSky, randomness / 100);
          particle.style.left = nextX + "%";
          particle.style.top = nextY + "%";
        };
      }
      particle.style.setProperty("--drift", (i % 2 ? -1 : 1) * (5 + (i * 11 % 14)) + "cqw");
      particle.style.setProperty("--base-size", ((4 + i * 13 % 7) * (miniature ? .68 : 1)) + "px");
      particle.style.animationDuration = seconds + "s";
      particle.style.animationDelay = -(seconds * phase) + "s";
      fragment.append(particle);
    }
  }
  layer.append(fragment);
  if (speed !== 100) setSpeed(layer, speed);
}

function refreshEffects() {
  root.dataset.motion = motionAllowed() ? "on" : "off";
  if (toggle) {
    toggle.checked = enabled && !reduced.matches;
    toggle.disabled = reduced.matches;
    document.getElementById("motion-label").textContent = reduced.matches
      ? "ลดการเคลื่อนไหวตามอุปกรณ์" : "แอนิเมชันพื้นหลังและปุ่ม";
  }
  settings.sync(activeTheme(), enabled && !reduced.matches, reduced.matches);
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
