// Shared artwork and brush geometry for the palette, live strokes and scene replay.

const markerArt = new Image();

function stamp(g, index, x, y, size) {
  if (!markerArt.complete || !markerArt.naturalWidth) return false;
  const sw = markerArt.naturalWidth / 4,
    sh = markerArt.naturalHeight / 3;
  g.save();
  g.beginPath();
  g.arc(x, y, size / 2, 0, Math.PI * 2);
  g.clip();
  g.drawImage(
    markerArt,
    (index % 4) * sw,
    Math.floor(index / 4) * sh,
    sw,
    sh,
    x - size / 2,
    y - size / 2,
    size,
    size
  );
  g.restore();
  return true;
}

function hash(x, y, s) {
  let n = Math.imul(x + 1, 374761393) ^ Math.imul(y + 1, 668265263) ^ s;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
const biomeAssets = [
  { name: "ต้นไม้", variants: ["โอ๊ก", "สน"], color: 3, width: 30 },
  { name: "ป่าไม้", variants: ["ป่าสน", "ป่าใบกว้าง"], color: 4, width: 57 },
  { name: "ภูเขา", variants: ["ยอดผาหิน", "ยอดเขาคู่"], color: 5, width: 82 },
  { name: "เนินทราย", variants: ["เนินหินทราย", "เนินทรายโอเอซิส"], color: 7, width: 65 },
  { name: "ภูเขาหิมะ", variants: ["ผาธารน้ำแข็ง", "สันเขาหิมะ"], color: 6, width: 74 },
  { name: "ชายฝั่ง", variants: ["โขดหินริมฝั่ง", "แนวคลื่น"], color: 1, width: 66 },
  { name: "ชายหาด", variants: ["หาดกรวด", "หาดขอนไม้"], color: 2, width: 62 },
  { name: "ทุ่งหญ้า", variants: ["ดอกไม้ป่า", "กอหญ้า"], color: 3, width: 52 },
  { name: "หิมะ", variants: ["เนินหิมะ", "หินน้ำค้างแข็ง"], color: 6, width: 60 },
  { name: "ทะเลทราย", variants: ["ริ้วทราย", "หินแดง"], color: 7, width: 64 },
  { name: "ป่าไผ่", variants: ["กอไผ่หยก", "ดงไผ่"], width: 60 },
  { name: "ป่ายืนต้นตาย", variants: ["ป่าเถ้าถ่าน", "ป่าคำสาป"], width: 67 },
  { name: "พื้นที่แห้งแล้ง", variants: ["ดินแตกระแหง", "ที่ราบหินแห้ง"], width: 64 },
  { name: "ป่าแห้งแล้ง", variants: ["ป่าไม้ไหม้", "ป่าซากไม้ซีด"], width: 64 },
  { name: "ดินแดนปีศาจ", variants: ["หินบะซอลต์ร้าว", "ลานเถ้าทมิฬ"], width: 64 },
  { name: "หาดทรายล้วน", variants: ["ทรายละเอียด", "ทรายชื้นเป็นริ้ว"], width: 64 },
  { name: "คลื่นทะเล", variants: ["ระลอกคลื่น", "คลื่นแตกฟอง"], width: 70 },
  { name: "ทุ่งหญ้าแฟนตาซี", variants: ["ดอกไม้ประปราย"], width: 52 },
  { name: "พื้นดิน", variants: ["ดินร่วน", "ดินปนกรวด"], width: 64 },
  { name: "ทุ่งหญ้าตามภูมิอากาศ", variants: ["ทุ่งหญ้าเขตร้อน", "ทุ่งหญ้าหิมะ"], width: 52 },
  { name: "ของตกแต่ง", variants: ["ก้อนหินมอส", "ปากถ้ำ"], width: 54 },
  { name: "หน้าผา", variants: ["หน้าผาหินชนวน", "ผาหินเป็นชั้น"], width: 82 },
  { name: "ชายฝั่งตรง", variants: ["โขดหินริมฝั่งแนวตรง", "แนวคลื่นตรง"], width: 66 },
  { name: "ชายหาดตรง", variants: ["หาดกรวดแนวตรง", "หาดขอนไม้แนวตรง"], width: 62 },
  { name: "แนวหาดทราย", variants: ["ลากแนวหาดทราย"], width: 64 },
  { name: "คลื่นเกยหาด", variants: ["ลากแนวคลื่นเกยหาด"], width: 64 },
  { name: "ทุ่งหญ้าเขตร้อน", variants: ["ทุ่งหญ้าใบเขียว", "ทุ่งหญ้ารวงทอง"], width: 52 },
  { name: "ทุ่งหญ้าเขตหนาว", variants: ["ทุ่งหญ้าลู่ลม", "ทุ่งหญ้าอัลไพน์"], width: 52 },
  { name: "ทุ่งหญ้าแฟนตาซี", variants: ["ทุ่งดอกม่วง", "ทุ่งดอกไม้สีทอง"], width: 52 },
  { name: "ทุ่งหญ้าหิน", variants: ["ทุ่งหญ้าแซมหิน"], width: 52 },
  { name: "ป่าดิบชื้น", variants: ["ป่ากล้วยและปาล์ม", "ป่ายางไม้เรือนยอดสูง"], width: 60 },
  { name: "ป่าชายเลน", variants: ["ป่าโกงกางรากค้ำ", "ดงโกงกางชายฝั่ง"], width: 60 },
  { name: "ป่าผลัดใบ", variants: ["ป่าโอ๊กเขตอบอุ่น", "ป่าเมเปิลฤดูใบไม้ร่วง"], width: 60 },
  { name: "ป่าสนเขตหนาว", variants: ["ป่าสปรูซภูเขา", "ป่าเฟอร์คลุมหิมะ"], width: 60 },
  { name: "ป่าเมฆบนที่สูง", variants: ["ป่ามอสและกล้วยไม้", "ป่าเมฆใบสีเงิน"], width: 60 },
  { name: "ป่าแห้งแล้ง", variants: ["ป่าไม้บิดกิ่งซีด", "ป่าซากไม้ไหม้"], width: 60 },
];
const BEACH = 24,
  SURF = 25,
  ROCKY_MEADOW = 29;
function isRibbon(kind) {
  return kind === BEACH || kind === SURF;
}

const forestKinds = [30, 31, 32, 33, 34, 35];
const forestSheet = new Image();

const reliefSheet = new Image(),
  surfaceSheet = new Image(),
  wildSheet = new Image(),
  aridSheet = new Image(),
  ocean = new Image();
const demonSheet = new Image(),
  bambooSheet = new Image();
const newBrushColumns = new Map([
  [13, 1],
  [14, 2],
]);
const meadowSheet = new Image(),
  grasslands = new Image(),
  rockyMeadow = new Image();
const grasslandColumns = new Map([
  [26, 0],
  [27, 1],
  [28, 2],
]);
const straightCoastSheet = new Image(),
  coastSheet = new Image(),
  detailSheet = new Image(),
  routeDots = new Image();
const imagePaths = new Map([
  [straightCoastSheet, "../assets/maps/brushes/straight-coastal-shores.svg"],
  [coastSheet, "../assets/maps/brushes/coastal-shores.svg"],
  [detailSheet, "../assets/maps/brushes/terrain-details.svg"],
  [routeDots, "../assets/maps/brushes/route-dots.svg?v=2"],
  [forestSheet, "../assets/maps/brushes/forest-biomes.svg?v=clean-edges"],
  [rockyMeadow, "../assets/maps/brushes/rocky-meadow.svg"],
  [grasslands, "../assets/maps/brushes/grasslands.svg"],
  [meadowSheet, "../assets/maps/brushes/plain-meadow.svg?v=wildflowers"],
  [bambooSheet, "../assets/maps/brushes/bamboo-groves.svg?v=light-green"],
  [demonSheet, "../assets/maps/brushes/demon-bamboo-brushes.svg"],
  [markerArt, "../assets/maps/markers/marker-art.svg"],
  [reliefSheet, "../assets/maps/brushes/biome-relief.svg"],
  [surfaceSheet, "../assets/maps/brushes/surface-brushes.svg"],
  [wildSheet, "../assets/maps/brushes/wild-brushes.svg"],
  [aridSheet, "../assets/maps/brushes/arid-brushes.svg"],
  [ocean, "../assets/maps/backgrounds/ocean-water.svg?v=turquoise"],
]);

function isStraightCoast(kind) {
  return kind === 22 || kind === 23;
}
function assetSheet(kind) {
  if (forestKinds.includes(kind)) return forestSheet;
  if (kind === ROCKY_MEADOW) return rockyMeadow;
  if (grasslandColumns.has(kind)) return grasslands;
  if (isRibbon(kind)) return straightCoastSheet;
  if (isStraightCoast(kind)) return straightCoastSheet;
  if (kind >= 18) return detailSheet;
  if (kind === 17) return meadowSheet;
  if ([5, 6, 15, 16].includes(kind)) return coastSheet;
  if (kind === 10) return bambooSheet;
  if (newBrushColumns.has(kind)) return demonSheet;
  if (kind === 12) return aridSheet;
  if (kind >= 10) return wildSheet;
  return kind >= 5 ? surfaceSheet : reliefSheet;
}
const missingArtwork = new WeakMap();

function artworkImages(w) {
  const images = new Set([ocean]);
  if (w.pins.length) images.add(markerArt);
  if (w.lines.some(line => !line.ribbon)) images.add(routeDots);
  for (const image of terrainImages(w)) images.add(image);
  return images;
}
function terrainImages(w) {
  const images = new Set();
  if (w.preset !== "water") images.add(reliefSheet);
  for (const stroke of w.strokes || []) {
    if (biomeAssets[stroke.asset] && !isRibbon(stroke.asset)) images.add(assetSheet(stroke.asset));
  }
  return images;
}

const brushGroups = [
  { name: "พื้นที่", kinds: [18, 12, 14, 9, 3, 8] },
  { name: "ป่า", kinds: [...forestKinds, 10] },
  { name: "ภูเขา", kinds: [2, 4, 21] },
  { name: "ทุ่งหญ้า", kinds: [26, 27, 28, ROCKY_MEADOW] },
  { name: "ชายฝั่ง", kinds: [BEACH, SURF] },
  { name: "สิ่งแวดล้อม", kinds: [0, 20] },
];

// Mirror around the sprite rectangle so brushes anchored near their base stay in place.
function drawBrushImage(g, flip, image, sx, sy, sw, sh, x, y, w, h) {
  if (!flip) {
    g.drawImage(image, sx, sy, sw, sh, x, y, w, h);
    return;
  }
  const mirrorX = Boolean(flip & 1),
    mirrorY = Boolean(flip & 2);
  g.save();
  g.translate(x + (mirrorX ? w : 0), y + (mirrorY ? h : 0));
  g.scale(mirrorX ? -1 : 1, mirrorY ? -1 : 1);
  g.drawImage(image, sx, sy, sw, sh, 0, 0, w, h);
  g.restore();
}
function drawAsset(g, kind, variant, x, y, width, flip = 0) {
  const forestIndex = forestKinds.indexOf(kind);
  if (forestIndex >= 0) {
    if (!forestSheet.naturalWidth) return;
    const index = forestIndex * 2 + variant,
      cell = forestSheet.naturalWidth / 4;
    drawBrushImage(
      g,
      flip,
      forestSheet,
      (index % 4) * cell,
      Math.floor(index / 4) * cell,
      cell,
      cell,
      x - width / 2,
      y - width * 0.9,
      width,
      width
    );
    return;
  }
  if (kind === ROCKY_MEADOW) {
    if (rockyMeadow.naturalWidth)
      drawBrushImage(
        g,
        flip,
        rockyMeadow,
        0,
        0,
        rockyMeadow.naturalWidth,
        rockyMeadow.naturalHeight,
        x - width / 2,
        y - width / 2,
        width,
        width
      );
    return;
  }
  if (grasslandColumns.has(kind)) {
    if (!grasslands.naturalWidth) return;
    const cellWidth = grasslands.naturalWidth / 3,
      cellHeight = grasslands.naturalHeight / 2;
    drawBrushImage(
      g,
      flip,
      grasslands,
      grasslandColumns.get(kind) * cellWidth,
      variant * cellHeight,
      cellWidth,
      cellHeight,
      x - width / 2,
      y - width / 2,
      width,
      width
    );
    return;
  }
  if (kind === BEACH) {
    kind = 22;
    variant = 1;
  }
  if (kind >= 18 && !isStraightCoast(kind)) {
    if (!detailSheet.naturalWidth) return;
    const cell = (kind - 18) * 2 + variant,
      side = detailSheet.naturalWidth / 4;
    drawBrushImage(
      g,
      flip,
      detailSheet,
      (cell % 4) * side,
      Math.floor(cell / 4) * side,
      side,
      side,
      x - width / 2,
      y - width * 0.9,
      width,
      width
    );
    return;
  }
  if (kind === 17) {
    if (!meadowSheet.naturalWidth) return;
    const height = (width * meadowSheet.naturalHeight) / meadowSheet.naturalWidth;
    drawBrushImage(
      g,
      flip,
      meadowSheet,
      0,
      0,
      meadowSheet.naturalWidth,
      meadowSheet.naturalHeight,
      x - width / 2,
      y - height * 0.9,
      width,
      height
    );
    return;
  }
  // Replay saved sand and wave strokes with the remaining beach and coast art.
  if (kind === 15) kind = 6;
  if (kind === 16) {
    kind = 5;
    variant = 1;
  }
  if (kind === 5 || kind === 6 || isStraightCoast(kind)) {
    const sheet = assetSheet(kind),
      row = isStraightCoast(kind) ? kind - 22 : kind - 5;
    if (!sheet.naturalWidth) return;
    const w = sheet.naturalWidth / 2,
      h = sheet.naturalHeight / 2,
      height = (width * h) / w;
    drawBrushImage(g, flip, sheet, variant * w, row * h, w, h, x - width / 2, y - height * 0.9, width, height);
    return;
  }
  if (newBrushColumns.has(kind)) {
    if (!demonSheet.naturalWidth) return;
    const sw = demonSheet.naturalWidth / 3,
      sh = demonSheet.naturalHeight / 2,
      height = (width * sh) / sw;
    drawBrushImage(
      g,
      flip,
      demonSheet,
      newBrushColumns.get(kind) * sw,
      variant * sh,
      sw,
      sh,
      x - width / 2,
      y - height * 0.9,
      width,
      height
    );
    return;
  }
  if (kind === 12 || kind === 10) {
    const sheet = assetSheet(kind);
    if (sheet.naturalWidth) {
      const sw = sheet.naturalWidth / 2,
        sh = sheet.naturalHeight,
        h = (width * sh) / sw;
      drawBrushImage(g, flip, sheet, variant * sw, 0, sw, sh, x - width / 2, y - h * 0.9, width, h);
    }
    return;
  }
  const sheet = assetSheet(kind);
  if (!sheet.naturalWidth) return;
  const sw = sheet.naturalWidth / (kind >= 10 ? 4 : 5),
    sh = sheet.naturalHeight / 2;
  const height = (width * sh) / sw;
  drawBrushImage(
    g,
    flip,
    sheet,
    (kind >= 10 ? kind - 10 : kind % 5) * sw,
    variant * sh,
    sw,
    sh,
    x - width / 2,
    y - height * 0.9,
    width,
    height
  );
}

// Older saved strokes keep their original orientation on replay.
function stampDirection(stroke, index) {
  return stroke.direction === -1 ? Math.floor(hash(index, 173, stroke.seed || 0) * 4) : stroke.direction || 0;
}
function orientStamp(g, direction) {
  if (direction === 2) g.scale(1, -1);
  else if (direction === 1 || direction === 3) {
    if (direction === 3) g.scale(-1, 1);
    g.rotate(Math.PI / 2);
  }
}

// Preview and replay advance the same distance along the sampled pointer path.
// The stroke is the waterline. Adjacent segments share a cross-section at every bend.
function beachNormal(points, i, side) {
  const a = points[Math.max(0, i - 1)],
    p = points[i],
    b = points[Math.min(points.length - 1, i + 1)];
  const inLen = Math.hypot(p[0] - a[0], p[1] - a[1]) || 1,
    outLen = Math.hypot(b[0] - p[0], b[1] - p[1]) || 1;
  let dx = (p[0] - a[0]) / inLen + (b[0] - p[0]) / outLen,
    dy = (p[1] - a[1]) / inLen + (b[1] - p[1]) / outLen;
  const len = Math.hypot(dx, dy) || 1;
  return [(-dy / len) * side, (dx / len) * side];
}
function sampleBeach(stroke, state, emit, live, end = stroke.points.length - 1) {
  const pts = stroke.points,
    width = stroke.width,
    side = stroke.beachSide || 1;
  state.next ??= 0;
  state.distance ??= 0;
  state.tail = [];
  for (let i = state.next; i < end; i++) {
    const a = pts[i],
      b = pts[i + 1],
      length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!length) {
      state.next = i + 1;
      continue;
    }
    const mark = {
      beach: true,
      ribbon: stroke.ribbon || "legacy",
      a,
      b,
      width,
      length,
      side,
      style: stroke.style,
      flip: stroke.flip || 0,
      offset: state.distance,
      x: (a[0] + b[0]) / 2,
      y: (a[1] + b[1]) / 2,
      n0: beachNormal(pts, i, side),
      n1: beachNormal(pts, i + 1, side),
    };
    if (live && i === pts.length - 2) {
      state.tail.push(mark);
      break;
    }
    emit(mark);
    state.next = i + 1;
    state.distance += length;
  }
}
const beachTextures = new Map();
function sandRibbon(layer) {
  if (beachTextures.has(layer)) return beachTextures.get(layer);
  const tile = document.createElement("canvas");
  tile.width = 256;
  tile.height = 96;
  const c = tile.getContext("2d"),
    img = c.createImageData(256, 96);
  for (let x = 0; x < 256; x++)
    for (let y = 0; y < 96; y++) {
      const phase = (x * Math.PI) / 128,
        grain = hash(x, y, 713),
        line = 18 + 2 * Math.sin(phase * 2) + Math.sin(phase * 5);
      const d = y - line,
        wet = Math.min(1, Math.max(0, d / 16)),
        v = (grain - 0.5) * 28;
      let color = [184 + 39 * wet + v, 158 + 40 * wet + v, 119 + 33 * wet + v],
        alpha = 1;
      if (d < 0) {
        color = [25, 188, 220];
        alpha = 0.48 * Math.max(0, 1 + d / 16) ** 2;
      }
      if (Math.abs(d) < 1.6 && Math.cos(phase * 3) + grain > 0.12) {
        color = [213, 242, 231];
        alpha = 0.56;
      }
      if (d >= 0) alpha *= Math.min(1, Math.max(0, (94 - y + 6 * Math.sin(phase) + 7 * (grain - 0.5)) / 22));
      if (layer === "sand") {
        if (d < 0) alpha = 0;
        else if (Math.abs(d) < 1.6) {
          color = [184 + v, 158 + v, 119 + v];
          alpha = 1;
        }
      } else if (layer === "surf" && d >= 0) {
        const foam = Math.abs(d) < 1.6 && Math.cos(phase * 3) + grain > 0.12;
        alpha = foam ? 0.56 : 0;
      }
      const pos = (y * 256 + x) * 4;
      for (let k = 0; k < 3; k++) img.data[pos + k] = color[k];
      img.data[pos + 3] = Math.round(255 * alpha);
    }
  c.putImageData(img, 0, 0);
  beachTextures.set(layer, tile);
  return tile;
}
const ribbonPatterns = new WeakMap();
// Sand grains stay in world coordinates, including when a later stroke crosses this one.
const sandGrains = [];
function sandGrainTile(band) {
  if (sandGrains[band]) return sandGrains[band];
  const tile = document.createElement("canvas");
  tile.width = tile.height = 96;
  const c = tile.getContext("2d"),
    pixels = c.createImageData(96, 96);
  for (let y = 0; y < 96; y++)
    for (let x = 0; x < 96; x++) {
      const n = hash(x, y, 83),
        shade = (n - 0.5) * 28 + 3 * Math.sin((x * Math.PI) / 24) * Math.cos((y * Math.PI) / 16);
      const offset = (y * 96 + x) * 4;
      pixels.data.set(
        [221 + shade, 195 + shade, 148 + shade, hash(x, y, 29) < [0.2, 0.58, 1][band] ? 255 : 0],
        offset
      );
    }
  c.putImageData(pixels, 0, 0);
  sandGrains[band] = tile;
  return tile;
}
const sandPatterns = new WeakMap();
function drawSandBatch(g, marks) {
  let patterns = sandPatterns.get(g);
  if (!patterns) {
    patterns = [0, 1, 2].map(i => g.createPattern(sandGrainTile(i), "repeat"));
    sandPatterns.set(g, patterns);
  }
  g.save();
  for (let i = 0; i < 3; i++) {
    g.fillStyle = patterns[i];
    g.beginPath();
    for (const m of marks) {
      const offset = m.width * 0.36,
        radius = m.width * [0.39, 0.365, 0.34][i];
      const ax = m.a[0] + m.n0[0] * offset,
        ay = m.a[1] + m.n0[1] * offset;
      const bx = m.b[0] + m.n1[0] * offset,
        by = m.b[1] + m.n1[1] * offset;
      const theta = Math.atan2(by - ay, bx - ax),
        halfPi = Math.PI / 2;
      g.moveTo(ax - radius * Math.sin(theta), ay + radius * Math.cos(theta));
      g.arc(ax, ay, radius, theta + halfPi, theta + 3 * halfPi);
      g.arc(bx, by, radius, theta - halfPi, theta + halfPi);
      g.closePath();
    }
    g.fill();
  }
  g.restore();
}
// Layered terrain textures repeat in world space so grain and stones stay aligned at joins.
const routeMaterials = new Map();
const routeStyleChoices = {
  road: [
    ["road", "ทางเดินดิน"],
    ["cobble", "ถนนหินปู"],
    ["royal", "ถนนศิลาราชัน"],
  ],
  river: [
    ["river", "แม่น้ำตลิ่งหญ้า"],
    ["glacial", "ธารน้ำแข็ง"],
    ["arcane", "ธารเวทมนตร์"],
  ],
};

const routeBands = {
  cobble: [
    [0.5, "verge"],
    [0.43, "gravel"],
    [0.38, "cobble"],
  ],
  royal: [
    [0.5, "slate"],
    [0.44, "gold"],
    [0.405, "royal"],
  ],
  glacial: [
    [0.5, "slate"],
    [0.44, "ice"],
    [0.34, "paleWater"],
    [0.22, "deepIce"],
  ],
  arcane: [
    [0.5, "bank"],
    [0.43, "amethyst"],
    [0.34, "lilac"],
    [0.22, "violet"],
  ],
  road: [
    [0.5, "verge"],
    [0.42, "gravel"],
    [0.34, "earth"],
  ],
  river: [
    [0.5, "bank"],
    [0.435, "shingle"],
    [0.365, "shallows"],
    [0.255, "channel"],
  ],
};
function routeMaterial(name) {
  if (routeMaterials.has(name)) return routeMaterials.get(name);
  const colors = {
    slate: ["#565d65", "#898b92", "#393f4d"],
    gold: ["#b79755", "#f5dc87", "#806937"],
    cobble: ["#736e65", "#c6beb0", "#45413c"],
    royal: ["#444963", "#a7a5bf", "#303448"],
    ice: ["#b6d8df", "#edfaff", "#7dabbc"],
    paleWater: ["#83ccdc", "#baf8f6", "#72b5c7"],
    deepIce: ["#39809c", "#80b9cd", "#316e8e"],
    amethyst: ["#8f75a9", "#d1abd9", "#695482"],
    lilac: ["#9b86c9", "#eaccfb", "#867cbc"],
    violet: ["#5c5798", "#d0b6f3", "#51478b"],
    verge: ["#786e46", "#a19a67", "#62593c"],
    gravel: ["#a28c68", "#c4b18c", "#786b54"],
    earth: ["#bda27b", "#d3bb93", "#aa8f6b"],
    bank: ["#778153", "#a1a36c", "#636c43"],
    shingle: ["#ac9b79", "#cbbc98", "#86795f"],
    shallows: ["#57a69d", "#82c1ad", "#469995"],
    channel: ["#307f89", "#47959b", "#347d86"],
  };
  const [baseColor, light, dark] = colors[name],
    water = name === "shallows" || name === "channel";
  const tile = document.createElement("canvas");
  tile.width = tile.height = 64;
  const c = tile.getContext("2d");
  c.fillStyle = baseColor;
  c.fillRect(0, 0, 64, 64);
  for (let i = 0; i < (water ? 88 : 360); i++) {
    const x = hash(i, 1, 823) * 64,
      y = hash(i, 2, 631) * 64,
      size = hash(i, 3, 411);
    c.fillStyle = i % 3 ? light : dark;
    c.globalAlpha = 0.25 + size * 0.55;
    c.beginPath();
    c.ellipse(
      x,
      y,
      water ? 1 + size * 2 : 0.55 + size * 1.4,
      water ? 0.42 : 0.45 + size * 0.85,
      0,
      0,
      Math.PI * 2
    );
    c.fill();
    if (name === "bank" && i % 12 === 0) {
      c.strokeStyle = dark;
      c.beginPath();
      c.moveTo(x - 2, y - 2);
      c.lineTo(x, y + 1);
      c.lineTo(x + 1, y - 3);
      c.stroke();
    }
  }
  if (name === "cobble" || name === "royal") {
    const royal = name === "royal",
      h = royal ? 16 : 8,
      w = royal ? 32 : 16;
    c.globalAlpha = 1;
    c.fillStyle = dark;
    c.fillRect(0, 0, 64, 64);
    for (let row = 0; row < 64 / h; row++)
      for (let col = -1; col < 64 / w; col++) {
        const x = col * w + ((row % 2) * w) / 2,
          y = row * h;
        c.fillStyle = baseColor;
        c.beginPath();
        c.roundRect(x + 1, y + 1, w - 2, h - 2, royal ? 1 : 3);
        c.fill();
        c.strokeStyle = light;
        c.globalAlpha = 0.45;
        c.beginPath();
        c.moveTo(x + 3, y + 2);
        c.lineTo(x + w - 4, y + 2);
        c.stroke();
        c.globalAlpha = 1;
      }
  }
  routeMaterials.set(name, tile);
  return tile;
}
function routeEdges(m) {
  if (m.edges) return m.edges;
  const dx = (m.b[0] - m.a[0]) / m.length,
    dy = (m.b[1] - m.a[1]) / m.length;
  // Adjacent sections share end normals and edge widths, including at tight bends.
  const edge = (distance, side) => {
    const phase = (distance / m.width) * (m.flip & 1 ? -1 : 1);
    const bank = side * (m.flip & 2 ? -1 : 1);
    return 1 + 0.045 * Math.sin(phase * 4.1 + bank * 2) + 0.025 * Math.sin(phase * 9.3 + bank);
  };
  const leftA = edge(m.offset, -1),
    rightA = edge(m.offset, 1);
  const leftB = edge(m.offset + m.length, -1),
    rightB = edge(m.offset + m.length, 1);
  return (m.edges = { dx: dx * 0.4, dy: dy * 0.4, leftA, rightA, leftB, rightB });
}
function drawRouteBatch(g, marks) {
  const first = marks[0],
    bands = routeStyleChoices[first.ribbon].some(([id]) => id === first.style)
      ? routeBands[first.style]
      : routeBands[first.ribbon];
  let patterns = ribbonPatterns.get(g);
  if (!patterns) {
    patterns = new Map();
    ribbonPatterns.set(g, patterns);
  }
  g.save();
  for (const [ratio, name] of bands) {
    let pattern = patterns.get(name);
    if (!pattern) {
      pattern = g.createPattern(routeMaterial(name), "repeat");
      patterns.set(name, pattern);
    }
    g.fillStyle = pattern;
    g.beginPath();
    for (const m of marks) {
      const { dx, dy, leftA, rightA, leftB, rightB } = routeEdges(m),
        radius = m.width * ratio;
      g.moveTo(m.a[0] - m.n0[0] * radius * leftA - dx, m.a[1] - m.n0[1] * radius * leftA - dy);
      g.lineTo(m.b[0] - m.n1[0] * radius * leftB + dx, m.b[1] - m.n1[1] * radius * leftB + dy);
      g.lineTo(m.b[0] + m.n1[0] * radius * rightB + dx, m.b[1] + m.n1[1] * radius * rightB + dy);
      g.lineTo(m.a[0] + m.n0[0] * radius * rightA - dx, m.a[1] + m.n0[1] * radius * rightA - dy);
      g.closePath();
    }
    g.fill();
  }
  g.restore();
}
function drawBeach(g, m) {
  if (m.ribbon === "road" || m.ribbon === "river") {
    drawRouteBatch(g, [m]);
    return;
  }
  if (m.ribbon === "sand") {
    drawSandBatch(g, [m]);
    return;
  }
  const { a, b, n0, n1, width, length, side } = m,
    dx = (b[0] - a[0]) / length,
    dy = (b[1] - a[1]) / length;
  let patterns = ribbonPatterns.get(g);
  if (!patterns) {
    patterns = new Map();
    ribbonPatterns.set(g, patterns);
  }
  let pattern = patterns.get(m.ribbon);
  if (!pattern) {
    pattern = g.createPattern(sandRibbon(m.ribbon), "repeat-x");
    patterns.set(m.ribbon, pattern);
  }
  g.save();
  g.beginPath();
  const corner = (p, n, t, along, first) => {
    const x = p[0] + n[0] * width * t + dx * along,
      y = p[1] + n[1] * width * t + dy * along;
    if (first) g.moveTo(x, y);
    else g.lineTo(x, y);
  };
  corner(a, n0, -0.1875, -0.25, true);
  corner(b, n1, -0.1875, 0.25, false);
  corner(b, n1, 0.8125, 0.25, false);
  corner(a, n0, 0.8125, -0.25, false);
  g.closePath();
  g.transform(dx, dy, -dy * side, dx * side, a[0], a[1]);
  g.translate(-m.offset, -width * 0.1875);
  g.scale(width / 96, width / 96);
  g.fillStyle = pattern;
  g.fill();
  g.restore();
}
function sampleBrush(stroke, state, emit, live = false) {
  if (isRibbon(stroke.asset) || stroke.ribbon === "road" || stroke.ribbon === "river")
    return sampleBeach(stroke, state, emit, live);
  if (stroke.smooth) return sampleCurvedRoute(stroke, state, emit, live);
  const route = Boolean(stroke.kind),
    kind = stroke.asset;
  const width =
    stroke.stampWidth ||
    (route
      ? stroke.width || (stroke.kind === "river" ? 18 : 13)
      : biomeAssets[kind].width * (stroke.width / 48) ** 0.5);
  const spacing = Math.max(3, width * (route ? 0.22 : 0.38));
  state.next ??= 0;
  state.count ??= 0;
  state.distance ??= 0;
  const add = (x, y, angle) => {
    const i = state.count++,
      seed = stroke.seed || 0,
      n = hash(i, kind || 0, seed);
    if (route) {
      emit({
        route: stroke.kind,
        x,
        y,
        width,
        angle,
        flip: stroke.flip || 0,
        direction: stampDirection(stroke, i),
        variant: (i + seed) % 2,
      });
      return;
    }
    const scatter = isStraightCoast(kind) ? 0 : stroke.width;
    emit({
      kind,
      flip: stroke.flip || 0,
      direction: stampDirection(stroke, i),
      x: x + (n - 0.5) * scatter * 0.32,
      y: y + (hash(i, 7, seed) - 0.5) * scatter * 0.26,
      width: stroke.stampWidth || width * (0.85 + 0.3 * n),
      variant: stroke.variant < 0 ? (i + seed) % 2 : stroke.variant,
    });
  };
  if (route && stroke.points.length < 2) return;
  while (state.next < stroke.points.length) {
    const [x, y] = stroke.points[state.next++];
    if (!state.last) {
      const next = stroke.points[1];
      add(x, y, route ? Math.atan2(next[1] - y, next[0] - x) : 0);
    } else {
      const dx = x - state.last[0],
        dy = y - state.last[1],
        length = Math.hypot(dx, dy);
      for (let d = spacing - state.distance; d <= length; d += spacing)
        add(state.last[0] + (dx * d) / length, state.last[1] + (dy * d) / length, Math.atan2(dy, dx));
      state.distance = (state.distance + length) % spacing;
    }
    state.last = [x, y];
  }
}
// Midpoint quadratics join adjacent pointer samples with a continuous tangent.
function sampleCurvedRoute(stroke, state, emit, live) {
  const points = stroke.points,
    width = stroke.width,
    spacing = Math.max(2, width * 0.22);
  if (points.length < 2) return;
  const start = points[0];
  const midpoint = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const stamp = (target, x, y, angle, output) => {
    const variant = (target.count++ + (stroke.seed || 0)) % 2;
    output({
      route: stroke.kind,
      x,
      y,
      width,
      angle,
      variant,
      flip: stroke.flip || 0,
      direction: stampDirection(stroke, target.count - 1),
    });
  };
  const sample = (target, a, control, b, output) => {
    const length =
      Math.hypot(control[0] - a[0], control[1] - a[1]) + Math.hypot(b[0] - control[0], b[1] - control[1]);
    const steps = Math.max(1, Math.ceil(length / Math.max(1, spacing / 3)));
    let previous = a;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps,
        u = 1 - t;
      const x = u * u * a[0] + 2 * u * t * control[0] + t * t * b[0],
        y = u * u * a[1] + 2 * u * t * control[1] + t * t * b[1];
      const dx = x - previous[0],
        dy = y - previous[1],
        distance = Math.hypot(dx, dy);
      for (let d = spacing - target.carry; d <= distance; d += spacing) {
        stamp(
          target,
          previous[0] + (dx * d) / distance,
          previous[1] + (dy * d) / distance,
          Math.atan2(dy, dx),
          output
        );
      }
      target.carry = (target.carry + distance) % spacing;
      previous = [x, y];
    }
  };
  if (state.next == null) {
    state.next = 1;
    state.count = 0;
    state.carry = 0;
    const mid = midpoint(start, points[1]);
    stamp(state, ...start, Math.atan2(mid[1] - start[1], mid[0] - start[0]), emit);
    sample(state, start, midpoint(start, mid), mid, emit);
    state.mid = mid;
  }
  while (state.next + 1 < points.length) {
    const control = points[state.next],
      mid = midpoint(control, points[++state.next]);
    sample(state, state.mid, control, mid, emit);
    state.mid = mid;
  }
  const tail = live ? { ...state } : state,
    end = points.at(-1);
  const output = live ? mark => state.tail.push(mark) : emit;
  if (live) state.tail = [];
  sample(tail, state.mid, midpoint(state.mid, end), end, output);
  if (tail.carry > 1) stamp(tail, ...end, Math.atan2(end[1] - state.mid[1], end[0] - state.mid[0]), output);
}
function drawMark(g, m) {
  if (!m.beach) {
    const sheet = m.route ? routeDots : assetSheet(m.kind);
    if (!sheet.naturalWidth) {
      let waiting = missingArtwork.get(g);
      if (!waiting) {
        waiting = new Set();
        missingArtwork.set(g, waiting);
      }
      waiting.add(sheet);
      return;
    }
  }
  if (m.beach) {
    drawBeach(g, m);
    return;
  }
  if (!m.direction) {
    drawMarkAt(g, m, m.x, m.y);
    return;
  }
  g.save();
  g.translate(m.x, m.y);
  orientStamp(g, m.direction);
  drawMarkAt(g, m, 0, 0);
  g.restore();
}
function drawMarkAt(g, m, x, y) {
  if (!m.route) {
    drawAsset(g, m.kind, m.variant, x, y, m.width, m.flip);
    return;
  }
  if (!routeDots.naturalWidth) return;
  const sw = routeDots.naturalWidth / 2,
    sh = routeDots.naturalHeight / 2;
  const left = (m.route === "river" ? 1 : 0) * sw,
    top = m.variant * sh;
  const radius = m.width / 2;
  drawBrushImage(g, m.flip, routeDots, left, top, sw, sh, x - radius, y - radius, m.width, m.width);
}

export {
  ROCKY_MEADOW,
  SURF,
  artworkImages,
  assetSheet,
  biomeAssets,
  brushGroups,
  drawAsset,
  drawBeach,
  drawMark,
  drawRouteBatch,
  drawSandBatch,
  forestKinds,
  grasslandColumns,
  hash,
  imagePaths,
  isRibbon,
  isStraightCoast,
  markerArt,
  missingArtwork,
  ocean,
  routeStyleChoices,
  sampleBeach,
  sampleBrush,
  stamp,
};
