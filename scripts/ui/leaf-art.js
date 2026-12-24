// Keep the sakura scene predominantly pink, with a few emerging bronze leaves.
export function shapeFor(theme, index) {
  if (theme !== "sakura") return "leaf";
  return index % 11 === 3 ? "cherry" : "petal";
}

// Coordinates run from stem (0) to tip (1). Map each curve onto a folded
// surface before projecting it. The two sides remain visible at a grazing angle.
function surface(ctx, p, kind) {
  const { sin, cos } = Math;
  const cp = cos(p.pitch), sp = sin(p.pitch), cy = cos(p.yaw), sy = sin(p.yaw);
  const cr = cos(p.roll), sr = sin(p.roll);
  const lx = cy * cp, ly = .94 * sp - .34 * sy * cp;
  const ax = -sy, ay = -.34 * cy;
  const bx = -cy * sp, by = .94 * cp + .34 * sy * sp;
  const wx = ax * cr + bx * sr, wy = ay * cr + by * sr;
  const nx = bx * cr - ax * sr, ny = by * cr - ay * sr;
  const petal = kind === "petal";
  const bamboo = kind === "leaf";
  const pivot = petal ? .53 : bamboo ? .48 : .43;
  const width = .9 + (p.width - .08) * (bamboo ? 4 : 2.9);
  const curve = (p.curl + .009 * p.dp) * (bamboo ? .71 : .48);
  const sweep = bamboo ? .046 + p.handed * .024 : .018 * p.handed;
  const twist = p.twist * (bamboo ? 1.16 : .51);
  const front = lx * wy > ly * wx;

  function point(s, v) {
    const bow = 4 * s * (1 - s);
    const edge = v * width;
    const cross = edge - sweep * bow;
    const height = curve * bow + edge * (s - .5) * twist
      - (petal ? edge * edge * .82 : Math.abs(edge) * .21);
    return [lx * (s - pivot) + wx * cross + nx * height,
      ly * (s - pivot) + wy * cross + ny * height];
  }

  return {
    front,
    move(x, y) { ctx.moveTo(...point(x, y)); },
    line(x, y) { ctx.lineTo(...point(x, y)); },
    curve(a, b, c, d, e, f) {
      ctx.bezierCurveTo(...point(a, b), ...point(c, d), ...point(e, f));
    },
    gradient(from, mid, to) {
      const tint = ctx.createLinearGradient(...point(0, 0), ...point(1, 0));
      tint.addColorStop(0, from);
      tint.addColorStop(.55, mid);
      tint.addColorStop(1, to);
      return tint;
    },
  };
}

function stroke(ctx, color, width) {
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.stroke();
}

function stem(ctx, face, length, color) {
  ctx.beginPath();
  face.move(-length, .033);
  face.curve(-length * .75, .006, -.028, .018, .031, -.003);
  stroke(ctx, color, .019);
  stroke(ctx, "#fff7a472", .006);
}

const bambooTones = [
  ["#41632c", "#94af39", "#dfd46d"],
  ["#174c35", "#4a903e", "#badb6e"],
  ["#154333", "#37764a", "#9fca66"],
  ["#375e33", "#75a33f", "#c6d665"],
];

function bambooBlade(ctx, face, tone) {
  const [shadow, green, light] = bambooTones[tone];
  const { move, curve, front } = face;
  stem(ctx, face, .078, shadow);
  // A short, slightly uneven base and a long, drawn-out tip.
  ctx.beginPath();
  move(0, 0);
  curve(.026, -.063, .168, -.108, .37, -.092);
  curve(.636, -.083, .765, -.011, 1, 0);
  curve(.808, .014, .6, .074, .363, .081);
  curve(.151, .095, .054, .071, 0, 0);
  ctx.fillStyle = front ? face.gradient(shadow, green, light) : face.gradient(green, light, light);
  ctx.fill();
  stroke(ctx, "#204e3290", .006);
  ctx.beginPath();
  move(0, 0);
  curve(.054, .071, .151, .095, .363, .081);
  curve(.6, .074, .808, .014, 1, 0);
  curve(.694, -.02, .294, .018, 0, 0);
  ctx.fillStyle = front ? "#103f30a1" : "#3e6b3894";
  ctx.fill();
  ctx.beginPath();
  for (const d of [-.065, -.041, -.021, .023, .048]) {
    move(.035, d * .34);
    curve(.218, d * 1.58, .522, d * .93, .859, .12 * d);
  }
  stroke(ctx, "#f2faab5e", .004);
  ctx.beginPath();
  move(0, 0);
  curve(.263, .01, .707, -.018, .973, 0);
  curve(.627, -.012, .225, .028, 0, 0);
  ctx.fillStyle = "#e7f28abf";
  ctx.fill();
  stroke(ctx, "#f8fcb17a", .004);
}

const roseTones = [
  ["#c83459", "#f58eaa", "#ffe7ec"],
  ["#da4f75", "#ffb5c7", "#fff6f0"],
  ["#bd3358", "#f486a9", "#ffdfed"],
  ["#dc4c81", "#ffb0cc", "#fff5fa"],
];

function cherryPetal(ctx, face, tone) {
  const [base, blush, light] = roseTones[tone];
  const { move, curve, front } = face;
  // The small notch separates two rounded lobes. Veins fan from the claw.
  ctx.beginPath();
  move(0, -.028);
  curve(.226, -.09, .339, -.37, .649, -.389);
  curve(.859, -.413, 1.007, -.278, .993, -.121);
  curve(.992, -.089, .912, -.063, .842, -.003);
  curve(.928, .034, .978, .072, .982, .103);
  curve(1.017, .294, .808, .42, .626, .385);
  curve(.306, .34, .214, .087, 0, .033);
  ctx.closePath();
  ctx.fillStyle = face.gradient(base, front ? blush : "#ffc8d6", light);
  ctx.fill();
  stroke(ctx, "#c74a728c", .014);
  ctx.beginPath();
  move(.012, .009);
  curve(.35, -.082, .45, .01, .837, -.004);
  curve(.928, .034, .978, .072, .982, .103);
  curve(.85, .196, .53, .143, .012, .009);
  ctx.fillStyle = "#fffaf751";
  ctx.fill();
  ctx.beginPath();
  for (const d of [-1, 1]) {
    move(.018, d * .01);
    curve(.277, d * .02, .53, d * .257, .885, d * .195);
    move(.242, d * .077);
    curve(.45, d * .177, .541, d * .29, .715, d * .299);
    move(.05, 0);
    curve(.337, 0, .646, d * .088, .748, d * .051);
  }
  stroke(ctx, "#b6235a46", .009);
  ctx.beginPath();
  move(.29, -.189);
  curve(.48, -.359, .658, -.445, .868, -.297);
  stroke(ctx, "#fff9f469", .014);
}

function cherryBlade(ctx, face) {
  const { move, line, curve, front } = face;
  stem(ctx, face, .15, "#753d38");
  // Repeat the same profile on each edge with fine, forward pointing teeth.
  ctx.beginPath();
  for (const side of [-1, 1]) {
    move(0, 0);
    for (let i = 1; i <= 16; i++) {
      const s = i / 18;
      const w = .32 * Math.sin(Math.PI * s) ** .68 * (1.11 - .72 * s);
      line(s - .009, side * w);
      line(s + .018, side * (w + .011));
    }
    line(1, 0);
    curve(.662, -.018, .27, .017, 0, 0);
    ctx.fillStyle = side === (front ? 1 : -1)
      ? face.gradient("#873447", "#b55352", "#d9855c")
      : face.gradient("#ae494a", "#e08766", "#f4c27b");
    ctx.fill();
    stroke(ctx, "#9240449c", .006);
  }
  ctx.beginPath();
  move(0, 0);
  curve(.27, .017, .662, -.018, 1, 0);
  for (let i = 0; i < 6; i++) {
    const x = .046 + i * .119;
    const y = .203 - .198 * x;
    for (const side of [-1, 1]) {
      move(x, 0);
      curve(x + .1, .03 * side, x + .121, y * .88 * side, x + .21, y * side);
    }
  }
  stroke(ctx, "#ffe3a994", .009);
}

export function drawLeaf(ctx, p, size, kind = "leaf") {
  const face = surface(ctx, p, kind);
  ctx.save();
  ctx.scale(size, size);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (kind === "petal") cherryPetal(ctx, face, p.tone);
  else if (kind === "cherry") cherryBlade(ctx, face);
  else bambooBlade(ctx, face, p.tone);
  ctx.restore();
}
