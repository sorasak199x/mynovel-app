import { createRain, createRainCycle, rainCount, rainLevel } from "./rainfall.js";

// Each streak is a short exposure. Light catches different parts of a moving
// drop, so the brightest point isn't always at the tip. Cache these small
// brushes instead of building a gradient for every drop on every frame.
function streakBrush(peak, soft) {
  const stamp = document.createElement("canvas");
  stamp.width = 24;
  stamp.height = 128;
  const ctx = stamp.getContext("2d");
  const along = ctx.createLinearGradient(0, 0, 0, 128);
  along.addColorStop(0, "#9ed5cb00");
  along.addColorStop(peak * .6, "#aff3e483");
  along.addColorStop(peak, "#eefffa");
  along.addColorStop((peak + 1) / 2, "#b2ddd3a6");
  along.addColorStop(1, "#deffef00");
  ctx.fillStyle = along;
  ctx.fillRect(0, 0, 24, 128);
  ctx.globalCompositeOperation = "destination-in";
  const cross = ctx.createLinearGradient(0, 0, 24, 0);
  cross.addColorStop(0, "transparent");
  cross.addColorStop(soft ? .5 : .32, "white");
  cross.addColorStop(soft ? .5 : .68, "white");
  cross.addColorStop(1, "transparent");
  ctx.fillStyle = cross;
  ctx.fillRect(0, 0, 24, 128);
  return stamp;
}

// Preserve the slow weather cycle through slider edits and tab switches.
const cycles = new WeakMap();

export function startRain(layer, copies, bounds, sampleBounds, prefs, onCount) {
  const canvas = document.createElement("canvas");
  canvas.className = "rain-field";
  layer.append(canvas);
  const brushes = [streakBrush(.84, false), streakBrush(.55, false), streakBrush(.64, true)];
  const rain = createRain(prefs.randomness);
  const cycle = prefs.rainMode === "auto" ? cycles.get(layer) || createRainCycle() : null;
  if (cycle) cycles.set(layer, cycle);
  else cycles.delete(layer);
  let frame, last, time = 0;
  let speed = prefs.speed / 100, size = prefs.size / 100;
  const ctx = canvas.getContext("2d");

  function paint(now) {
    frame = requestAnimationFrame(paint);
    const { width, height } = bounds;
    if (!width || !height || (last !== undefined && now - last < 15)) return;
    const elapsed = speed ? (now - (last ?? now)) * .001 : 0;
    last = now;
    const dt = Math.min(.1, elapsed) * speed;
    time += dt;
    const intensity = cycle ? cycle(elapsed) : rainLevel(prefs.rainMode);
    const count = rainCount(width, height, prefs.frequency, intensity);
    if (rain.drops.length !== count) {
      canvas.dataset.count = count;
      onCount(count);
    }
    rain.advance(dt, width / height, count, intensity);

    const ratio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(2400000 / (width * height)));
    const w = Math.round(width * ratio), h = Math.round(height * ratio);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const scale = ratio * size * Math.min(1.25, Math.max(.74, Math.sqrt(width * height / 720000)));
    ctx.resetTransform();
    ctx.clearRect(0, 0, w, h);
    for (const d of rain.drops) {
      if (d.y > 1 + d.vy * d.exposure * size) continue;
      const near = d.depth > .82;
      const thick = (.91 + d.depth * (1 + .68 * d.mm)) * scale * (near ? 1.65 : 1);
      const length = h * d.vy * d.exposure * size;
      const sparkle = .84 + .16 * Math.sin(d.phase + time * 12);
      ctx.globalAlpha = Math.min(1, d.light * sparkle * (.23 + .52 * d.depth + .071 * d.mm) * (near ? .62 : 1));
      ctx.setTransform(1, 0, d.vx / d.vy, 1, d.x * w, d.y * h);
      ctx.drawImage(brushes[near ? 2 : d.phase > 3 ? 1 : 0], -thick / 2, -length, thick, length);
    }
    // The preview is a scaled copy of this frame, down to each drop.
    const copy = copies.get(canvas);
    if (!copy || !sampleBounds?.width || !sampleBounds.height) return;
    const sw = Math.round(sampleBounds.width * ratio), sh = Math.round(sampleBounds.height * ratio);
    if (copy.width !== sw || copy.height !== sh) {
      copy.width = sw;
      copy.height = sh;
    }
    if (copy.dataset.count !== canvas.dataset.count) copy.dataset.count = canvas.dataset.count;
    const preview = copy.getContext("2d");
    preview.clearRect(0, 0, sw, sh);
    preview.drawImage(canvas, 0, 0, sw, sh);
  }
  frame = requestAnimationFrame(paint);
  return {
    setSize(value) { size = value / 100; },
    setSpeed(value) { speed = value / 100; },
    stop() { cancelAnimationFrame(frame); },
  };
}
