import { createStars, starCount, starlight, meteorPose, meteorSource } from "./starfield.js";

const tones = ["#ffdbab", "#afceff", "#e6f2ff"];

// Draw the glow into small reusable stamps. No full-canvas blur or sky image.
function makeGlow(color) {
  const stamp = document.createElement("canvas");
  stamp.width = stamp.height = 96;
  const ctx = stamp.getContext("2d");
  const glow = ctx.createRadialGradient(48, 48, 0, 48, 48, 48);
  glow.addColorStop(0, "#ffffff");
  glow.addColorStop(.09, color + "c0");
  glow.addColorStop(.22, color + "52");
  glow.addColorStop(.48, color + "1c");
  glow.addColorStop(1, color + "00");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 96, 96);
  return stamp;
}

function point(ctx, x, y, radius, color) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

function paintStars(view, stars, glows, time) {
  const animated = time !== undefined;
  const { base, light, width, height, scale } = view;
  const ctx = animated ? light : base;
  for (const star of stars) {
    const x = star.x * width, y = star.y * height;
    const r = star.radius * scale;
    const color = tones[star.tone];
    ctx.globalAlpha = animated ? starlight(star, time) : star.alpha;
    if (animated) {
      const spread = r * (star.glint ? 10 : 4.4);
      ctx.drawImage(glows[star.tone], x - spread, y - spread, spread * 2, spread * 2);
      if (star.glint) {
        const a = r * (2.5 + 3.4 * ctx.globalAlpha), b = r * .44;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(x, y - a);
        ctx.lineTo(x + b, y - b);
        ctx.lineTo(x + .77 * a, y);
        ctx.lineTo(x + b, y + b);
        ctx.lineTo(x, y + a);
        ctx.lineTo(x - b, y + b);
        ctx.lineTo(x - .77 * a, y);
        ctx.lineTo(x - b, y - b);
        ctx.fill();
      }
    }
    point(ctx, x, y, r, color);
    if (animated) point(ctx, x, y, r * .66, "#fff");
  }
  ctx.globalAlpha = 1;
}

function paintMeteor(view, meteor, pose, glows) {
  const { light: ctx, width, height, scale } = view;
  const { head, end, brightness, trail } = pose;
  const dx = meteor.dx * width, dy = meteor.dy * height;
  const length = Math.hypot(dx, dy) * (head - end);
  if (length < .1) return;
  const x = meteor.x * width + head * dx, y = meteor.y * height + head * dy;
  const tint = meteor.warm ? "#ffbc82" : "#8fbeff";
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.atan2(dy, dx));
  const streak = ctx.createLinearGradient(-length, 0, 0, 0);
  streak.addColorStop(0, tint + "00");
  streak.addColorStop(.36, tint + "42");
  streak.addColorStop(.8, meteor.warm ? "#ffe1b8bd" : "#abdaffce");
  streak.addColorStop(1, "rgba(255,255,255," + Math.min(1, (1 - head) * 9) + ")");
  ctx.fillStyle = streak;
  // Wide, faint light surrounds a narrow, tapered core.
  for (const [radius, opacity] of [[5, .075], [2.5, .18], [.95, 1]]) {
    const w = radius * scale * meteor.power;
    ctx.globalAlpha = trail * opacity;
    ctx.beginPath();
    ctx.moveTo(-length, 0);
    ctx.lineTo(0, -w);
    ctx.lineTo(0, w);
    ctx.fill();
  }
  ctx.globalAlpha = brightness;
  const halo = (7 + 14 * brightness) * scale;
  ctx.drawImage(glows[meteor.warm ? 0 : 1], -halo, -halo, halo * 2, halo * 2);
  point(ctx, 0, 0, (1.1 + brightness) * scale, "#fff");
  ctx.restore();
}

function setupCanvas(canvas, width, height) {
  // Bound memory on high-DPI desktops while keeping pinpoints on mobile.
  const ratio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(3200000 / (width * height)));
  canvas.width = Math.max(1, Math.round(width * ratio));
  canvas.height = Math.max(1, Math.round(height * ratio));
  const ctx = canvas.getContext("2d");
  ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
  return ctx;
}

export function startNightSky(layer, copies, bounds, sampleBounds, prefs, onCount) {
  const base = document.createElement("canvas"), light = document.createElement("canvas");
  base.className = "star-field";
  light.className = "star-light";
  layer.append(base, light);
  const glows = tones.map(makeGlow);
  const seed = Math.random();
  const spawn = meteorSource(prefs.frequency, prefs.randomness, seed);
  const views = new WeakMap();
  let field, fixed, sparkling;
  let size = prefs.size / 100, speed = prefs.speed / 100;
  let frame, last, time = 0, next = spawn(), active = [];

  function draw(canvas, overlay, box, miniature) {
    if (!canvas || !overlay || !box?.width || !box.height) return;
    const { width, height } = box;
    const scale = size * (miniature ? Math.min(1, Math.max(.31, Math.sqrt(width * height / (bounds.width * bounds.height)))) : 1);
    let view = views.get(canvas);
    if (!view || view.width !== width || view.height !== height) {
      view = { width, height, base: setupCanvas(canvas, width, height),
        light: setupCanvas(overlay, width, height) };
      views.set(canvas, view);
    }
    if (view.scale !== scale || view.field !== field) {
      view.scale = scale;
      view.field = field;
      view.base.clearRect(0, 0, width, height);
      paintStars(view, fixed, glows);
      canvas.dataset.count = field.length;
    }
    view.light.clearRect(0, 0, width, height);
    paintStars(view, sparkling, glows, time);
    for (const meteor of active) {
      const pose = meteorPose(meteor, time);
      if (pose) paintMeteor(view, meteor, pose, glows);
    }
  }

  function paint(now) {
    frame = requestAnimationFrame(paint);
    if (!bounds.width || !bounds.height) return;
    // Between meteors, gentle scintillation needs fewer updates.
    if (last !== undefined && now - last < (active.length ? 15 : 42)) return;
    time += Math.min(100, now - (last ?? now)) * .001 * speed;
    last = now;
    const count = starCount(bounds.width, bounds.height, prefs.frequency);
    if (field?.length !== count) {
      field = createStars(count, prefs.randomness, seed);
      fixed = field.filter(s => !s.twinkle);
      sparkling = field.filter(s => s.twinkle);
      onCount(count);
    }
    while (time >= next.start) { active.push(next); next = spawn(); }
    if (active.length) active = active.filter(m => time < m.start + m.duration + m.tail);
    draw(base, light, bounds, false);
    draw(copies.get(base), copies.get(light), sampleBounds, true);
  }
  frame = requestAnimationFrame(paint);
  return {
    setSize(value) { size = value / 100; },
    setSpeed(value) { speed = value / 100; },
    stop() { cancelAnimationFrame(frame); },
  };
}
