// Approximate a thin curved blade in air. One unit of distance is the frame
// height, time is in seconds, and y points down. Coefficients are tuned for
// readable motion at small sizes, not measurements of a bamboo species.
const { abs, sin, cos, PI, exp } = Math;
const limit = (x, max) => Math.max(-max, Math.min(x, max));
const mix = (a, b, t) => a + (b - a) * t;

// Smooth changes of wind, including lulls, without drawing a random number per frame.
function sample(x) {
  const v = sin(x * 127.1 + 19.7) * 43758.5453;
  return (v - Math.floor(v)) * 2 - 1;
}

function noise(x) {
  const i = Math.floor(x);
  const f = x - i;
  return mix(sample(i), sample(i + 1), f * f * (3 - 2 * f));
}

function release(p, initial) {
  const r = p.random;
  const sign = r() < .5 ? -1 : 1;
  const spread = p.variation;
  p.x = initial ? (p.id * .618034 + .074 + r() * .054) % 1 : .035 + r() * .93;
  p.y = initial ? .055 + ((p.id * .376 + .106 + .15 * r()) % .89) : -.12 - r() * .08;
  p.z = (r() - .5) * .18;
  p.vx = (r() - .5) * .14;
  p.vy = .052 + r() * .079;
  p.vz = (r() - .5) * .07;
  p.pitch = (r() - .5) * 1.48;
  p.roll = (r() - .5) * 2.45;
  p.yaw = (r() - .5) * 2.55 + (r() < .5 ? PI : 0);
  p.dp = (r() - .5) * 2.2;
  p.dr = (r() - .5) * 3.1;
  p.dyaw = (r() - .5) * 1.35;

  // Spread the range of loading and balance even for a small preview. None
  // of these quantities selects a path or a timed sequence of orientations.
  const mass = (p.id * .41 + r() * .24 + p.generation * .37) % 1;
  const twist = (p.id * .69 + r() * .21 + p.generation * .56) % 1;
  p.inertia = .66 + mass * .8;
  p.loading = (.065 + mass * .041) * (.78 + .41 * p.depth) * (1 + spread * (r() - .5) * .43);
  p.eccentricity = sign * (.04 + r() ** 2 * .83);
  p.curl = .024 + .122 * r();
  p.twist = (twist - .5) * 1.9;
  p.handed = (r() - .5) * 2;
  p.width = .081 + .053 * r();
  p.tone = Math.floor(r() * 4);
  p.generation++;
}

function makeLeaf(id, variation, seed) {
  let stream = 17 + ((id + 31) * 95849 + Math.floor(variation * seed)) % 2147483629;
  const random = () => (stream = stream * 16807 % 2147483647) / 2147483647;
  const depth = .08 + .91 * ((id * .447 + .68) % 1);
  const p = { id, random, depth, variation, generation: 0 };
  release(p, true);
  return p;
}

function integrate(p, dt, aspect, t, wind, pulse) {
  // Shared air field. The leading edge of a gust reaches different leaves
  // at different times. Local shear applies torque as well as translation.
  const x = p.x * aspect;
  const eddy = noise(2.6 * x + 3.4 * p.y - t * 1.24 + 2 * p.z);
  const gust = noise(12 + t * .73 - 1.06 * x + .64 * p.y) + .28 * noise(t * .32 + 79);
  const shear = noise(6.7 * p.y - 2.9 * x + 1.83 * t + 4 * p.z);
  const wx = wind * (.012 + .122 * gust + .081 * eddy) + .32 * pulse;
  const wy = wind * (.067 * eddy - .039 * shear) - .119 * pulse;
  const wz = wind * (.073 * shear + .04 * gust) + .081 * pulse;
  const speed = p.loading;
  const u = p.vx - wx, v = p.vy - wy, w = p.vz - wz;
  const cp = cos(p.pitch), sp = sin(p.pitch), cr = cos(p.roll), sr = sin(p.roll);
  const cy = cos(p.yaw), sy = sin(p.yaw);
  // Project relative air velocity onto the blade normal. Normal drag is
  // much stronger than edge drag. The horizontal component steers a glide.
  const nx = -sp * cy * cr + sy * sr, ny = cp * cr, nz = -sp * sy * cr - cy * sr;
  const normal = nx * u + ny * v + nz * w;
  const airspeed = Math.hypot(u, v, w);
  const gravity = .31;
  const drag = gravity * airspeed / (speed * speed);
  const pressure = .808 * normal * drag;
  const skin = .192 * drag;
  // Rotational lift is perpendicular to the relative velocity. A quick turn
  // can redirect the falling motion into a sideways glide.
  const liftX = .31 * p.dp * cy - .32 * p.dr * sy;
  const liftZ = .31 * p.dp * sy + .32 * p.dr * cy;
  p.vx -= (nx * pressure + u * skin + v * liftX) * dt;
  p.vy += (gravity - ny * pressure - v * skin + u * liftX + w * liftZ) * dt;
  p.vz -= (nz * pressure + w * skin + v * liftZ) * dt;

  // A damped nonlinear oscillator represents the wake. Airflow supplies
  // energy while angular drag limits the rotation. If a turn carries enough
  // momentum past edge-on, the leaf turns over instead of rocking back.
  const along = limit((u * cy + w * sy) / speed, 1.9);
  const across = limit((w * cy - u * sy) / speed, 1.9);
  const flow = Math.min(1.85, airspeed / speed);
  const load = limit(normal / speed, 1.6);
  const curl = wind * shear + 1.8 * pulse;
  const pitchMoment = -7.9 * sp * cp + 1.8 * along * cp + 2.25 * p.eccentricity * load
    + (2.26 * p.inertia * flow - 2.08 - .26 * abs(p.dp) ** 2) * p.dp + 2.15 * curl * cy;
  const rollMoment = -11.4 * sr * cr + 2.45 * across * cr + 2.72 * p.twist * load
    + (1.89 * flow + 1.98 * abs(p.twist) - 2.83 - .131 * p.dr ** 2) * p.dr + 4.3 * curl * sy;
  const yawMoment = 3.22 * p.handed * abs(load) + .74 * p.dr * sp + .74 * across
    + curl * 1.86 - p.dyaw * (1.54 + .39 * abs(p.dyaw));
  p.dp += pitchMoment / p.inertia * dt;
  p.dr += rollMoment / (.6 + 3 * p.width) * dt;
  p.dyaw += yawMoment * dt;
  p.pitch += p.dp * dt;
  p.roll += p.dr * dt;
  p.yaw += p.dyaw * dt;
  p.x += p.vx * dt / aspect;
  p.y += p.vy * dt;
  p.z += p.vz * dt;
  if (p.y > 1.18 || p.x < -.15 || p.x > 1.15) release(p, false);
}

export function createFlight(count, randomness = 0, seed = 0) {
  const leaves = Array.from({ length: count }, (_, i) => makeLeaf(i, randomness / 100, seed));
  const dt = 1 / 90;
  let t = 0, pending = 0;
  return {
    leaves,
    advance(seconds, aspect, wind = 1, pulse = 0) {
      pending += seconds;
      while (pending + 1e-10 >= dt) {
        t += dt;
        for (const leaf of leaves) integrate(leaf, dt, aspect, t, wind, pulse);
        pending -= dt;
      }
    },
  };
}
