// Normalized coordinates let the settings view and the workspace share a sky.
function generator(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function starCount(width, height, frequency) {
  const base = Math.min(4800, Math.max(720, Math.round(width * height / 360)));
  return Math.round(base * frequency / 100);
}

export function createStars(count, randomness, seed = Math.random()) {
  const variety = randomness / 100;
  const random = generator(12719 + Math.floor(seed * variety * 0xffffffff));
  const scatter = () => random() + random() + random() - 1.5;
  const belt = x => .86 - .76 * x + .045 * Math.sin(10 * x);
  const clusters = Array.from({ length: 16 }, () => {
    const x = random();
    return { x, y: belt(x) + .16 * scatter(), spread: .012 + .065 * random() };
  });
  return Array.from({ length: count }, () => {
    const region = random();
    let x = random(), y = random();
    // A broken band made solely from points, with gaps between small clusters.
    if (region < .15) {
      const group = clusters[Math.floor(random() * clusters.length)];
      x = group.x + scatter() * group.spread;
      y = group.y + scatter() * group.spread;
    } else if (region < .43) {
      const bank = random() < .6 ? .06 : -.07;
      y = belt(x) + bank + scatter() * (.1 + .1 * random());
    }
    if (x < 0 || x > 1 || y < 0 || y > 1) { x = random(); y = random(); }
    // Most points are dim. Reserve the glints for a handful of bright stars.
    const rank = random() * (region < .43 ? .92 : 1);
    const power = rank ** 5;
    const tint = random();
    return {
      x, y, radius: .37 + .38 * random() + .96 * power,
      alpha: .24 + .26 * random() + .5 * power,
      tone: tint < .16 ? 0 : tint < .56 ? 1 : 2,
      glint: rank > .988, twinkle: rank > .88,
      phase: random() * Math.PI * 2, rate: .8 + random() * (1.9 + variety),
    };
  });
}

export function starlight(star, time) {
  const p = time * star.rate + star.phase;
  const glimmer = .5 + .31 * Math.sin(p) + .19 * Math.sin(p * 2.37 + star.phase);
  return star.alpha * (.46 + .54 * glimmer);
}

// Use a separate stream so a resize can't change the next meteor.
export function meteorSource(frequency, randomness, seed = Math.random()) {
  const variety = randomness / 100;
  const random = generator(48323 + Math.floor(seed * variety * 0xffffffff));
  let next = .65, first = true;
  return () => {
    // Most tracks diverge from the same point above the top right corner.
    const sporadic = !first && random() < .2;
    const x = first ? .94 : sporadic ? .08 + .47 * random() : .43 + .54 * random();
    const y = first ? .105 : .035 + random() * .53;
    const dx = sporadic ? x + .42 : x - 1.32, dy = y + .18;
    const length = first ? .53 : .22 + .39 * random();
    const travel = Math.min(length / Math.hypot(dx, dy), (.98 - y) / dy,
      (dx > 0 ? .98 - x : x - .02) / Math.abs(dx));
    const meteor = {
      start: next, x, y, dx: dx * travel, dy: dy * travel,
      duration: first ? .91 : .48 + .54 * random(),
      tail: .29 + .24 * random(), power: first ? 1 : .52 + .48 * random(),
      warm: random() < .24,
    };
    const gap = random() < .13 ? .9 + .85 * random() : 2.7 + 2.6 * random();
    next += gap * (1 + variety * (random() - .5)) * 100 / frequency;
    first = false;
    return meteor;
  };
}

export function meteorPose(meteor, time) {
  const { start, duration, tail } = meteor;
  const elapsed = time - start;
  if (elapsed < 0 || elapsed >= duration + tail) return null;
  const head = Math.min(1, elapsed / duration);
  const end = Math.max(0, (elapsed - tail) / duration);
  // A quick ignition, a late flare and an afterglow at the end of the track.
  const flare = Math.exp(-((head - .69) ** 2) / .014);
  const light = Math.min(1, head * 6, (1 - head) * 5);
  const fade = Math.max(0, elapsed - duration) / tail;
  return {
    head, end,
    brightness: meteor.power * light * (.69 + .31 * flare),
    trail: meteor.power * Math.min(1, head * 4) * (.74 + .26 * flare) * (1 - fade) ** 2,
  };
}
