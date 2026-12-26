// A camera looking through a volume of snow. Distances are relative to the
// nearest plane; velocities are in frame heights per second at that plane.
export function createSnowfall(count, randomness, seed = Math.random()) {
  const variation = randomness / 100;
  let state = 731 + Math.floor(variation * seed * 0xffffffff);
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const tau = 2 * Math.PI;
  let time = 0;
  const flakes = Array.from({ length: count }, (_, i) => {
    // Spread depth samples even at the smallest setting. Only a few flakes
    // cross close to the lens. The sharpest detail is in the middle distance.
    const z = 1 + 4.2 * ((.32 + i * .618034 + random() * .09) % 1);
    const form = z < 1.6 ? "soft" : z > 3.35 ? "fine" :
      (z < 2.9 && random() < .52 ? "crystal" : "tuft");
    const diameter = (16 + 8 * random()) / z;
    const size = diameter * ({ soft: 1.56, crystal: 1.8, fine: 1, tuft: 1.12 })[form];
    const fall = .225 * (.82 + random() * .36) * (form === "crystal" ? .86 : 1);
    const jitter = .12 + .48 * variation;
    return {
      form, size, z, fall,
      x: (.11 + i * .75487767 + jitter * random()) % 1,
      y: (.32 + i * .56984029 + jitter * random()) % 1,
      phase: tau * random(), flutter: 1.3 + 2.1 * random(),
      wander: (.006 + random() * .035) * (form === "crystal" ? 1.45 : 1),
      spin: (random() - .5) * 1.65, response: 2.2 + 4.8 * random(),
      vx: 0, vy: fall, angle: random() * tau, tilt: 1, scale: 1,
    };
  });

  function advance(dt, aspect, night = false) {
    time += dt;
    // A gust travels across the field. Neighbours feel the same breeze,
    // but drag, orientation and eddies give each flake a different response.
    const gust = .5 + .5 * Math.sin(.71 * time + .6 * Math.sin(.37 * time));
    const breeze = .019 + .031 * Math.sin(.42 * time) + .017 * Math.sin(1.07 * time);
    // A stiller night changes the crosswind, not the user's fall speed.
    // Drag eases existing flakes into the new wind when the switch changes.
    const windStrength = night ? .42 : 1;
    for (const f of flakes) {
      const phase = f.phase + time * f.flutter;
      const eddy = 1.38 * time - 4.7 * f.x + 3.1 * f.y - .71 * f.z;
      const wind = breeze + (.026 + .047 * variation) * gust * Math.sin(eddy);
      const wobble = f.wander * (Math.sin(phase) + .43 * Math.sin(phase * 1.72));
      const settle = f.fall * (1 + .13 * Math.cos(eddy) + .08 * Math.sin(2 * phase));
      const drag = 1 - Math.exp(-f.response * dt);
      f.vx += (windStrength * wind + wobble - f.vx) * drag;
      f.vy += (settle - f.vy) * drag;

      // The same inverse distance projects both size and speed. A small
      // change in depth as the flake rocks keeps its silhouette alive.
      f.scale = f.z / (f.z + .09 * Math.sin(.58 * phase));
      const step = dt * f.scale / f.z;
      f.x += step * f.vx / aspect;
      f.y += step * f.vy;
      f.angle += dt * (f.spin + .63 * Math.sin(phase));
      f.tilt = f.form === "crystal" ? .68 + .32 * Math.sin(phase)
        : f.form === "tuft" ? .81 + .19 * Math.sin(phase) : .94 + .06 * Math.sin(phase);
      if (f.y > 1.06) {
        f.y -= 1.12;
        f.x = random();
        f.phase = random() * tau;
      }
      if (f.x > 1.11) f.x -= 1.22;
      if (f.x < -.11) f.x += 1.22;
    }
  }
  return { flakes, advance };
}

export function startSnow(layer, copies, bounds, count, prefs) {
  const palette = layer.closest("[data-scheme]") || document.documentElement;
  const field = createSnowfall(count, prefs.randomness);
  const nodes = field.flakes.map(f => {
    const node = document.createElement("i");
    node.className = "fx-snow";
    node.dataset.form = f.form;
    // Stable variation in how much light a flake catches, including its preview.
    node.style.setProperty("--light", (.76 + .24 * Math.cos(f.phase) ** 2).toFixed(3));
    node.style.setProperty("--base-size", f.size.toFixed(2) + "px");
    layer.append(node);
    return node;
  });
  let rate = prefs.speed / 100, last, frame;
  function paint(now) {
    const dt = Math.min(.08, (now - (last ?? now)) / 1000);
    last = now;
    if (bounds.width && bounds.height) {
      field.advance(dt * rate, bounds.width / bounds.height, palette.dataset.scheme === "dark");
      for (let i = 0; i < nodes.length; i++) {
        const f = field.flakes[i];
        // Container units give both surfaces exactly the same normalized path.
        const transform = `translate3d(${(100*f.x).toFixed(3)}cqw,${(100*f.y).toFixed(3)}cqh,0) translate(-50%,-50%) rotate(${f.angle.toFixed(3)}rad) scale(${f.scale.toFixed(3)},${(f.scale*f.tilt).toFixed(3)})`;
        nodes[i].style.transform = transform;
        const copy = copies.get(nodes[i]);
        if (copy) copy.style.transform = transform;
      }
    }
    frame = requestAnimationFrame(paint);
  }
  frame = requestAnimationFrame(paint);
  return {
    setSpeed(speed) { rate = speed / 100; },
    stop() { cancelAnimationFrame(frame); },
  };
}
