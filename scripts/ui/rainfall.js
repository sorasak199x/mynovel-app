// Intensity runs from 0 (drizzle) to 2 (downpour), including the slow
// transitions between showers. Keep this clock separate from drop speed.
const levels = ["drizzle", "steady", "heavy"];

export function rainMode(value) {
  return value === "auto" || levels.includes(value) ? value : "steady";
}

export function createRainCycle(random = Math.random) {
  const hold = () => 120 + random() * 180;
  let current = Math.floor(random() * levels.length);
  let next = current;
  let remaining = hold();
  return elapsed => {
    remaining -= elapsed;
    if (remaining >= 0) return current;
    if (next === current) {
      // Never repeat the same shower at the next change.
      next = (current + 1 + Math.floor(random() * (levels.length - 1))) % levels.length;
    }
    const t = -remaining / 15;
    if (t >= 1) {
      current = next;
      remaining = hold();
      return current;
    }
    return current + (next - current) * t * t * (3 - 2 * t);
  };
}

export function rainLevel(mode) {
  return levels.indexOf(rainMode(mode));
}

export function rainCount(width, height, frequency, intensity = 1) {
  const base = Math.max(130, Math.min(640, Math.round(width * height / 1700)));
  return Math.round(base * (.4 + .6 * intensity) * frequency / 100);
}

// Atlas et al. (1973), near sea level. Diameter in mm, speed in m/s.
export function terminalSpeed(diameter) {
  return 9.65 - 10.3 * Math.exp(-.6 * diameter);
}

export function createRain(randomness, seed = Math.random()) {
  const variety = randomness / 100;
  let state = 70811 + Math.floor(seed * variety * 0xffffffff);
  function random() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  }

  const drops = [];
  let time = 0, wind = -.7, target = wind, changeAt = 0;

  function release(d, intensity) {
    d.x = random();
    d.y = 0;
    d.depth = .12 + .88 * random() ** 1.45;
    d.projection = .063 + .265 * d.depth;
    d.mm = .39 + .16 * intensity + (1.1 + 1.65 * intensity) * random() ** (2.9 - .53 * intensity);
    d.vy = terminalSpeed(d.mm) * d.projection;
    d.vx = wind * d.projection;
    d.phase = random() * 2 * Math.PI;
    d.light = .48 + .52 * random();
    d.exposure = .038 + (.013 + .011 * variety) * (random() - .5);
  }

  function step(dt, aspect, intensity) {
    time += dt;
    // Slow changes of wind pass through the field, even in a fixed shower.
    if (time >= changeAt) {
      target = -(.26 + random() * (.66 + .52 * variety)) * (.65 + .48 * intensity);
      changeAt = time + 4 + random() * 9;
    }
    wind += (target - wind) * (1 - Math.exp(-dt * .68));
    for (const d of drops) {
      const wave = Math.sin(time * 1.24 + d.x * Math.PI * 2 - d.depth * 2.7);
      const gust = wind * (1 + .3 * wave) + (.06 + .27 * variety) * Math.sin(d.phase + time);
      d.vx += (gust * d.projection - d.vx) * (1 - Math.exp(-dt * 12 / d.mm));
      d.x = (d.x + dt * d.vx / aspect + 1) % 1;
      d.y += dt * d.vy;
      // Keep the entire streak in motion until its tail clears the viewport,
      // even at the maximum size. Only new drops inherit the changing weather.
      const overshoot = (d.y - 1) / d.vy - d.exposure * 2;
      if (overshoot >= 0) {
        release(d, intensity);
        d.y = overshoot * d.vy;
      }
    }
  }

  function advance(dt, aspect, count, intensity) {
    // Add and retire individual drops during a transition. Existing trajectories
    // continue uninterrupted through changes in density and viewport size.
    if (drops.length > count) drops.length = count;
    while (drops.length < count) {
      const d = {};
      release(d, intensity);
      d.y = random();
      drops.push(d);
    }
    while (dt > 0) {
      const seconds = Math.min(dt, 1 / 30);
      step(seconds, aspect, intensity);
      dt -= seconds;
    }
  }
  return { drops, advance };
}
