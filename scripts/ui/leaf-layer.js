import { createFlight } from "./leaf-flight.js";
import { drawLeaf, shapeFor } from "./leaf-art.js";

// Use a small transparent canvas per blade. The whole writing surface never
// has to be repainted in a full-screen canvas. Only live layers register.
const layers = new Map();
let frame = 0;

function paint(now) {
  for (const state of layers.values()) {
    const { flight, bounds, contexts, rate } = state;
    const { width, height } = bounds;
    if (!width || !height) continue;
    const elapsed = state.last ? Math.min(.08, (now - state.last) / 1000) : 0;
    state.last = now;
    flight.advance(elapsed * rate, width / height);
    for (const p of flight.leaves) {
      const { ctx, kind, copy } = contexts[p.id];
      const element = ctx.canvas.parentElement;
      const x = p.x * width, y = p.y * height;
      const edge = Math.min(p.y + .11, 1.11 - p.y, p.x + .12, 1.12 - p.x);
      const alpha = Math.max(0, Math.min(1, edge * 9));
      element.style.transform = `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0) translate(-50%,-50%)`;
      ctx.clearRect(-56, -56, 112, 112);
      if (copy) {
        const { width, height } = state.previewBounds;
        copy.canvas.parentElement.style.transform = `translate3d(${(p.x * width).toFixed(2)}px,${(p.y * height).toFixed(2)}px,0) translate(-50%,-50%)`;
        copy.clearRect(0, 0, 112, 112);
      }
      if (!alpha) continue;
      ctx.globalAlpha = alpha * (.62 + .38 * p.depth);
      drawLeaf(ctx, p, 90, kind);
      copy?.drawImage(ctx.canvas, 0, 0);
    }
  }
  frame = requestAnimationFrame(paint);
}

export function mirrorLeaves(layer, preview, bounds) {
  const state = layers.get(layer);
  if (!state) return;
  state.previewBounds = bounds;
  const canvases = preview?.querySelectorAll("canvas");
  state.contexts.forEach((item, i) => { item.copy = canvases?.[i]?.getContext("2d"); });
}

export function startLeaves(layer, count, settings, bounds) {
  const flight = createFlight(count, settings.randomness, Math.random() * 1e8);
  const theme = layer.dataset.effect;
  const contexts = flight.leaves.map(p => {
    const kind = shapeFor(theme, p.id);
    const leaf = document.createElement("i");
    leaf.className = "fx-" + kind;
    leaf.style.setProperty("--base-size", (4 + p.depth * 6) + "px");
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 112;
    leaf.append(canvas);
    layer.append(leaf);
    const ctx = canvas.getContext("2d");
    ctx.translate(56, 56);
    return { ctx, kind };
  });
  layers.set(layer, { flight, bounds, contexts, rate: 1, last: 0 });
  setLeafSpeed(layer, settings.speed);
  if (!frame) frame = requestAnimationFrame(paint);
}

export function setLeafSpeed(layer, speed) {
  const state = layers.get(layer);
  if (state) state.rate = .74 * speed / 100;
}

export function stopLeaves(layer) {
  if (!layers.delete(layer)) return;
  if (!layers.size) {
    cancelAnimationFrame(frame);
    frame = 0;
  }
}
