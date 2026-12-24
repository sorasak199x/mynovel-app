import { startLeaves, stopLeaves, setLeafSpeed } from "./leaf-layer.js";
import { createMotionSettings } from "./theme-settings.js";

// Animate a bounded set of small elements, independently of editor input and map rendering.
const root = document.documentElement;
const embedded = window !== window.parent;
const toggle = document.querySelector("#appearance-motion");
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const key = "fable.appearance.motion";
const liveScenes = new Set();
const bounds = new WeakMap();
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
  bounds.set(layer, { width: 0, height: 0 });
  host.prepend(layer);
  return layer;
}

const main = document.querySelector(".app > .main");
const sky = main && makeLayer(main, "theme-sky");
// Scale the count with the square root of the visible area. Bound the
// reference so a tiny phone doesn't overcrowd its cards or a large monitor
// leave the same cards empty.
const scales = new WeakMap();
const sizes = new ResizeObserver(entries => {
  // Share the measured box with the leaf renderer. Registering another
  // observer while populating these same layers causes a resize loop.
  for (const { target, contentRect } of entries) {
    const box = bounds.get(target);
    box.width = contentRect.width;
    box.height = contentRect.height;
  }
  const viewport = bounds.get(sky);
  const reference = Math.max(1200 * 800, Math.min(1920 * 1080, viewport ? viewport.width * viewport.height : 0));
  for (const layer of liveScenes) {
    const { width, height } = bounds.get(layer);
    const area = width * height;
    if (!area) continue;
    const scale = Math.min(1, Math.sqrt(area / reference));
    const previous = scales.get(layer);
    if (previous === scale) continue;
    scales.set(layer, scale);
    const theme = layer.dataset.effect;
    if (previous && theme) {
      const { size, frequency } = settings.get(theme);
      setSize(layer, size);
      // Keep the current flight paths when a resize only affects the scale.
      if (profiles[theme].every(({ count }) =>
        particleCount(count, frequency, previous) === particleCount(count, frequency, scale))) continue;
    }
    populate(layer, true);
  }
});
if (sky) sizes.observe(sky);

const views = new IntersectionObserver(entries => {
  for (const { target, isIntersecting } of entries) {
    if (isIntersecting) {
      liveScenes.add(target);
      sizes.observe(target);
    } else {
      liveScenes.delete(target);
      sizes.unobserve(target);
      scales.delete(target);
      populate(target);
    }
  }
});
for (const host of document.querySelectorAll(".writing-scene, .lex-art, .theme-scenery, .sidebar-scene, #motion-preview")) {
  views.observe(makeLayer(host, "theme-weather"));
}

// Stagger each kind of motion independently so scenes stay active without rapid flashes.
// Counts below are for the workspace. Every illustration uses its measured area.
const profiles = {
  original: [
    { kind: "rain", count: 34, duration: .62, spread: .72, falling: true },
    { kind: "ripple", count: 8, duration: 2.5, spread: 1.3, sceneOnly: true },
  ],
  midnight: [
    { kind: "meteor", count: 3, duration: 5.1, spread: 1.6 },
    { kind: "star", count: 17, duration: 2.6, spread: 2 },
  ],
  amber: [
    { kind: "gull", count: 4, duration: 10, spread: 5.2 },
    { kind: "wave", count: 18, duration: 2.8, spread: 2 },
  ],
  paper: [{ kind: "snow", count: 36, duration: 5.2, spread: 4.7, falling: true, sway: 1 }],
  ink: [{ kind: "firefly", count: 18, duration: 5.1, spread: 4.3 }],
  sakura: [{ kind: "petal", count: 22 }],
  bamboo: [
    { kind: "leaf", count: 12 },
    { kind: "dust", count: 14, duration: 5.3, spread: 5.7 },
  ],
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
      return [x, sky ? y : 4 + y * .36, phase];
    case "dust":
      return [sky ? x : 23 + x * .56, 15 + y * .95, phase];
    case "gull":
      return [0, 13 + vary((i * 13) % 17, 17), vary(.29 + i / count, 1)];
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

// Distance determines apparent size, fall speed and brightness. Phase offsets keep
// the pattern varied even at 0% randomness, where it must be repeatable.
function styleParticle(particle, profile, i, phase, isSky) {
  const { kind, duration, spread } = profile;
  const depth = (i * 13 % 7) / 6;
  const offset = (i * .418) % 1;
  const distance = profile.falling ? .76 * (1 - depth) + .24 * offset : offset;
  const seconds = (duration + distance * spread) * (isSky ? 1.35 : 1);
  const style = particle.style;
  style.setProperty("--base-size", (4 + depth * 6) + "px");
  style.setProperty("--light", (.39 + depth * .59).toFixed(2));
  style.animationDuration = seconds + "s";
  style.animationDelay = -seconds * phase + "s";

  if (kind === "meteor") {
    style.setProperty("--angle", -(12 + (i * 11 + 6) % 19) + "deg");
    style.setProperty("--tail", (13 + (i * 7 + 3) % 10) + "cqw");
  } else if (kind === "rain") {
    style.setProperty("--slant", (7 + offset * 5) + "deg");
  } else if (kind === "gull") {
    style.setProperty("--wing-cycle", (3.3 + offset * 2.8) + "s");
    style.setProperty("--wing-delay", -(2.1 + phase * 3.5) + "s");
    style.setProperty("--lift", (i % 2 ? 1 : -1) * (2 + depth * 4) + "cqh");
  } else if (kind === "firefly") {
    style.setProperty("--drift", (i % 2 ? -1 : 1) * (6 + offset * 9) + "cqmin");
    style.setProperty("--rise", (8 + depth * 17) + "cqh");
  } else if (profile.sway) {
    // The side-to-side period is independent of the fall. It continues across
    // passes so that two consecutive passes do not trace the same path.
    const sweep = (i % 2 ? 1 : -1) * (2 + offset * 5) * profile.sway;
    style.setProperty("--sweep", sweep.toFixed(2) + "cqmin");
    style.setProperty("--spin", (i % 3 ? 1 : -1) * (55 + offset * 150) + "deg");
    style.setProperty("--tilt", (i * 47 % 110 - 54) + "deg");
    style.animationDuration += ", " + (2.8 + depth * 2.1 + offset * 1.5) + "s";
    style.animationDelay += ", " + (-i * .913 - phase * 4) + "s";
  }
}

function particleCount(count, frequency, scale) {
  // Keep rare effects like meteors visible even in the smallest cards.
  return Math.max(1, Math.round(Math.max(1, count * scale) * frequency / 100));
}

function setSize(layer, size) {
  // Shrink the shapes more gradually so fine branches and veins stay visible.
  const factor = Math.cbrt(scales.get(layer) ?? 1);
  layer.style.setProperty("--motion-size", size / 100 * factor);
}

function setSpeed(layer, speed) {
  // Changing playback rate preserves each particle's position as the slider moves.
  setLeafSpeed(layer, speed);
  for (const animation of layer.getAnimations({ subtree: true })) {
    animation.playbackRate = speed / 100;
  }
}

function updateScene(theme, setting) {
  for (const layer of [sky, ...liveScenes]) {
    if (layer?.dataset.effect !== theme) continue;
    const prefs = settings.get(theme);
    if (setting === "size") setSize(layer, prefs.size);
    else if (setting === "speed") setSpeed(layer, prefs.speed);
    else populate(layer, true);
  }
}

function populate(layer, rebuild = false) {
  const host = layer.parentElement;
  const isSky = layer === sky;
  const scale = isSky ? 1 : scales.get(layer);
  const active = motionAllowed() && Boolean(scale);
  const theme = host.closest("[data-skin]")?.dataset.skin || activeTheme();
  if (!rebuild && layer.dataset.effect === (active ? theme : "")) return;
  stopLeaves(layer);
  layer.replaceChildren();
  layer.dataset.effect = active ? theme : "";
  if (!active) return;
  const prefs = settings.get(theme);
  const { size, speed, frequency, randomness } = prefs;
  setSize(layer, size);
  const fragment = document.createDocumentFragment();
  for (const profile of profiles[theme]) {
    const { kind, count, sceneOnly } = profile;
    if (isSky && sceneOnly) continue;
    const total = particleCount(count, frequency, scale);
    if (kind === "leaf" || kind === "petal") {
      startLeaves(layer, total, prefs, isSky, bounds.get(layer));
      continue;
    }
    for (let i = 0; i < total; i++) {
      const particle = document.createElement("i");
      particle.className = "fx-" + kind;
      const [x, y, phase] = placeParticle(kind, i, total, isSky, randomness / 100);
      styleParticle(particle, profile, i, phase, isSky);
      particle.style.left = x + "%";
      particle.style.top = y + "%";
      if (randomness && kind !== "star") {
        // Shift the next pass only at its invisible boundary. Ignore the gull's wing animation.
        particle.onanimationiteration = event => {
          if (event.pseudoElement || event.animationName === "wind-sway") return;
          const [nextX, nextY] = placeParticle(kind, i, total, isSky, randomness / 100);
          particle.style.left = nextX + "%";
          particle.style.top = nextY + "%";
        };
      }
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
