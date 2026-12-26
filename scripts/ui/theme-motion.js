import { startLeaves, stopLeaves, setLeafSpeed, mirrorLeaves } from "./leaf-layer.js";
import { createMotionSettings } from "./theme-settings.js";

// Animate a bounded set of small elements, independently of editor input and map rendering.
const root = document.documentElement;
const embedded = window !== window.parent;
const toggle = document.querySelector("#appearance-motion");
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const key = "fable.appearance.motion";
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
const sampleHost = document.getElementById("motion-sample");
const sample = sky && sampleHost && makeLayer(sampleHost, "theme-sample");
const countLabel = document.getElementById("motion-count");
const copies = new Map();

// The preview is a miniature of the live layer, not an independent scene.
// Keep one simulation, including the phase of each effect and random changes.
function showSample() {
  if (!sample) return;
  copies.clear();
  const { width, height } = bounds.get(sample);
  if (!width || !height || !sky.dataset.effect) {
    sample.replaceChildren();
    delete sample.dataset.effect;
    mirrorLeaves(sky, null);
    return;
  }
  sample.dataset.effect = sky.dataset.effect;
  for (const node of sky.children) copies.set(node, node.cloneNode(true));
  sample.replaceChildren(...copies.values());
  mirrorLeaves(sky, sample, bounds.get(sample));
  const source = sky.getAnimations({ subtree: true });
  sample.getAnimations({ subtree: true }).forEach((copy, i) => {
    const original = source[i];
    if (!original || original.animationName !== copy.animationName) return;
    copy.playbackRate = original.playbackRate;
    if (original.currentTime !== null) copy.currentTime = original.currentTime;
  });
}

const sizes = new ResizeObserver(entries => {
  for (const { target, contentRect } of entries) {
    const box = bounds.get(target);
    box.width = contentRect.width;
    box.height = contentRect.height;
    if (target === sample) showSample();
  }
});
if (sky) sizes.observe(sky);
if (sample) sizes.observe(sample);

const profiles = {
  original: [
    { kind: "rain", count: 34, duration: .62, spread: .72, falling: true },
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

const labels = {
  rain: "เม็ดฝน", meteor: "ดาวตก", star: "ดาว", gull: "นก", wave: "ประกายคลื่น",
  snow: "เกล็ดหิมะ", firefly: "หิ่งห้อย", petal: "ซากุระ", leaf: "ใบไผ่", dust: "ละอองแสง",
};

const settings = createMotionSettings(Object.keys(profiles), updateScene);

function activeTheme() {
  return Object.hasOwn(profiles, root.dataset.theme) ? root.dataset.theme : "original";
}

function placeParticle(kind, i, count, variation) {
  // Wrap offsets at the edges to avoid bunching particles around the center.
  const vary = (base, limit) => variation ? (base + limit * (1 + (Math.random() - .5) * variation)) % limit : base;
  const x = vary((i * 75.48777 + 9) % 100, 100);
  const y = vary((i * 23 + 7) % 83, 83);
  const phase = vary((i * .56984 + .13) % 1, 1);
  switch (kind) {
    case "meteor":
      return [45 + vary([31, 6, 53][i % 3], 54), 2 + vary([6, 0, 14][i % 3], 18), vary(.08 + i / count, 1)];
    case "dust":
      return [x, 15 + y * .95, phase];
    case "gull":
      return [0, 13 + vary((i * 13) % 17, 17), vary(.29 + i / count, 1)];
    case "star":
    case "wave":
    case "firefly":
      return [x, y, phase];
    default:
      return [x, 0, phase];
  }
}

// Distance determines apparent size, fall speed and brightness. Phase offsets keep
// the pattern varied even at 0% randomness, where it must be repeatable.
function styleParticle(particle, profile, i, phase) {
  const { kind, duration, spread } = profile;
  const depth = (i * 13 % 7) / 6;
  const offset = (i * .418) % 1;
  const distance = profile.falling ? .76 * (1 - depth) + .24 * offset : offset;
  const seconds = (duration + distance * spread) * 1.35;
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

function setSize(size) {
  sky.style.setProperty("--motion-size", size / 100);
  // Scale the artwork, never the count. Keep fine snow and leaf detail legible.
  sample?.style.setProperty("--motion-size", size / 100 * .46);
}

function setSpeed(speed) {
  setLeafSpeed(sky, speed);
  for (const layer of [sky, sample]) {
    for (const animation of layer?.getAnimations({ subtree: true }) ?? []) {
      animation.playbackRate = speed / 100;
    }
  }
}

function updateScene(theme, setting) {
  if (sky?.dataset.effect !== theme) return;
  const prefs = settings.get(theme);
  if (setting === "size") setSize(prefs.size);
  else if (setting === "speed") setSpeed(prefs.speed);
  else populate(true);
}

function populate(rebuild = false) {
  const theme = motionAllowed() ? activeTheme() : "";
  if (!rebuild && sky.dataset.effect === theme) return;
  stopLeaves(sky);
  sky.replaceChildren();
  sky.dataset.effect = theme;
  if (!theme) {
    if (countLabel) countLabel.value = "ปิดแอนิเมชัน";
    showSample();
    return;
  }
  const prefs = settings.get(theme);
  const { size, speed, frequency, randomness } = prefs;
  setSize(size);
  const totals = [];
  const fragment = document.createDocumentFragment();
  for (const profile of profiles[theme]) {
    const { kind, count } = profile;
    const total = Math.max(1, Math.round(count * frequency / 100));
    totals.push(labels[kind] + " " + total);
    if (kind === "leaf" || kind === "petal") {
      startLeaves(sky, total, prefs, bounds.get(sky));
      continue;
    }
    for (let i = 0; i < total; i++) {
      const particle = document.createElement("i");
      particle.className = "fx-" + kind;
      const [x, y, phase] = placeParticle(kind, i, total, randomness / 100);
      styleParticle(particle, profile, i, phase);
      particle.style.left = x + "%";
      particle.style.top = y + "%";
      if (randomness && kind !== "star") {
        // Shift the next pass only at its invisible boundary. Ignore the gull's wing animation.
        particle.onanimationiteration = event => {
          if (event.pseudoElement || event.animationName === "wind-sway") return;
          const [nextX, nextY] = placeParticle(kind, i, total, randomness / 100);
          particle.style.left = nextX + "%";
          particle.style.top = nextY + "%";
          const copy = copies.get(particle);
          if (copy) {
            copy.style.left = particle.style.left;
            copy.style.top = particle.style.top;
          }
        };
      }
      fragment.append(particle);
    }
  }
  sky.append(fragment);
  if (countLabel) countLabel.value = totals.join(" · ");
  if (speed !== 100) setSpeed(speed);
  showSample();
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
  if (sky) populate();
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
