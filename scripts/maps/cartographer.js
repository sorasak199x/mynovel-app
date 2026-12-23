import {
  ROCKY_MEADOW,
  SURF,
  artworkImages,
  assetSheet,
  biomeAssets,
  brushGroups,
  drawAsset,
  drawBeach,
  drawMark,
  forestKinds,
  grasslandColumns,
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
} from "./cartographer-brushes.js";
import { drawMarkers, nearestPin, placeList, setupControls, thumbnail, iconSvg } from "./atlas-ui.js";
import { refreshCustomSelect } from "../ui/selects.js";
import { W, H, TILE_SIZE, createMapRenderer } from "./cartographer-scene.js";

// The parent calls window.loadCartographer after the iframe load event.
const $ = id => document.getElementById(id),
  canvas = $("paper"),
  ctx = canvas.getContext("2d");
const {
  createScene,
  releaseScene,
  buildTerrainScene,
  buildRouteScene,
  addSceneMark,
  applyTerrainStroke,
  applyMask,
  drawMask,
  drawScene,
  restartTile,
  takeDetail,
} = createMapRenderer({
  getBase: () => base,
  isOpening: () => Boolean(openingImages),
  isZooming: () => Boolean(zoomSettleTimer),
  queueMapDraw,
});

setupControls();
const symbols = [
  ["🏰", "นครหลวง"],
  ["🏘️", "หมู่บ้าน"],
  ["🗼", "หอคอย"],
  ["⚓", "ท่าเรือ"],
  ["⛩️", "วิหาร"],
  ["🌀", "ประตูมิติ"],
  ["⛏️", "เหมือง"],
  ["🐉", "บอสโลก"],
  ["💎", "สมบัติ"],
  ["⚔️", "ดันเจี้ยน"],
  ["🏕️", "ค่ายพัก"],
  ["📜", "จุดรับเควสต์"],
];

const modes = {
  select: "เลือก / ย้าย",
  biome: "วาดพื้นที่",
  erase: "ลบ",
  pin: "วางสถานที่",
  road: "เส้นทาง",
  river: "แม่น้ำ",
  pan: "เลื่อนแผนที่",
};
const instructions = {
  erase: "ลากลบพื้นที่ ถนน และแม่น้ำ",
  select: "แตะหมุดเพื่อแก้บันทึก หรือลากเพื่อย้าย",
  biome: "เลือกภาพแปรงและรูปแบบ แล้วลากเพื่อวางภูมิประเทศ",
  paint: "ลากแปรงบนผืนแผนที่",
  pin: "เลือกไอคอนแล้วแตะเพื่อวาง",
  road: "ลากตามแนวถนน",
  river: "ลากตามแนวลำน้ำ ตลิ่งจะทอดตามทั้งสองฝั่ง",
  pan: "ลากเพื่อเลื่อนมุมมอง",
};
let atlas,
  active,
  commit,
  mode = "select",
  icon = 0,
  selected = null,
  zoom = 1,
  ox = 0,
  oy = 0,
  gesture = null,
  history = [],
  future = [],
  base;
let openingImages = null;
const brushSizes = new Map();
function brushSize(key = mode === "biome" ? assetKind : mode) {
  return brushSizes.get(key) ?? 100;
}
function brushWidth() {
  const percent = brushSize();
  // Keep the previous working range through 70%, with extra reach at the top.
  const units = 1 + (8 * percent) / 100;
  if (mode === "erase") return units * 64;
  const extra = (9 * Math.max(0, percent - 70)) / 30;
  return (units + extra) * 16;
}
function sizeControl(key, labelText) {
  const label = document.createElement("label"),
    input = document.createElement("input");
  label.textContent = labelText;
  input.type = "range";
  input.min = 1;
  input.max = 100;
  input.step = 1;
  input.value = brushSize(key);
  const output = document.createElement("output");
  const update = () => {
    output.value = input.value + "%";
    input.setAttribute("aria-valuetext", output.value);
  };
  input.oninput = () => {
    brushSizes.set(key, Number(input.value));
    update();
  };
  update();
  label.append(input, output);
  return label;
}
const uid = () => crypto.randomUUID();
function world(title, preset) {
  return {
    id: uid(),
    title,
    preset,
    continental: true,
    terrainVersion: 2,
    seed: Math.floor(Math.random() * 1000000),
    paint: {},
    pins: [],
    lines: [],
  };
}
function current() {
  return atlas.find(w => w.id === active);
}

let beachSide = 1;

let assetKind = forestKinds[0],
  assetVariant = 0;

let oceanTile, mutedOcean,
  toolbarFrame = null;

function requestImage(image) {
  if (image.getAttribute("src")) return;
  image.onload = () => {
    if (image === markerArt) refreshPanel();
    if (image === ocean) {
      oceanTile = ctx.createPattern(ocean, "repeat");
      const tile = document.createElement("canvas");
      tile.width = ocean.naturalWidth;
      tile.height = ocean.naturalHeight;
      const g = tile.getContext("2d");
      g.drawImage(ocean, 0, 0);
      g.fillStyle = "rgba(14, 60, 71, .73)";
      g.fillRect(0, 0, tile.width, tile.height);
      mutedOcean = ctx.createPattern(tile, "repeat");
    }
    if (!base) return;
    if (image !== ocean && image !== markerArt) {
      for (const scene of [base.scene, base.routes, gesture?.preview?.scene]) {
        if (!scene) continue;
        for (const tile of scene.cache.values()) {
          if (!missingArtwork.get(tile.context)?.has(image)) continue;
          restartTile(tile, tile.layer.width);
        }
      }
    }
    if (
      (image === markerArt && mode === "pin") ||
      (mode === "biome" &&
        brushGroups.find(group => group.kinds.includes(assetKind)).kinds.some(kind => assetSheet(kind) === image))
    ) {
      if (toolbarFrame === null)
        toolbarFrame = requestAnimationFrame(() => {
          toolbarFrame = null;
          toolbar();
        });
    }
    updateExportButton();
    overviewImage = null;
    zoomImage = null;
    displayCamera = null;
    queueMapDraw();
  };
  image.onerror = () => {
    $("status").textContent = "โหลดภาพแผนที่บางส่วนไม่สำเร็จ";
    updateExportButton();
    queueMapDraw();
  };
  image.src = imagePaths.get(image);
}

function oceanPattern() {
  return base.terrainVersion === 2 ? mutedOcean : oceanTile;
}

function updateExportButton() {
  $("png").disabled =
    !base.ready ||
    !base.scene ||
    Boolean(base.build) ||
    [...artworkImages(current())].some(image => !image.complete);
}

let terrainWorker, terrainPending, terrainFallback;
function calculateTerrain(preset, seed, continental, terrainVersion) {
  return new Promise((resolve, reject) => {
    if (!terrainWorker) {
      terrainWorker = new Worker("../scripts/maps/cartographer-terrain.js?v=coasts-2");
      terrainWorker.onmessage = event => terrainPending?.resolve(event.data);
      terrainWorker.onerror = () => {
        terrainWorker?.terminate();
        terrainWorker = null;
        terrainPending?.reject(new Error("Terrain worker unavailable"));
      };
    }
    terrainPending = { resolve, reject };
    terrainWorker.postMessage({ preset, seed, continental, terrainVersion });
  }).catch(async () => {
    terrainFallback ??= new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "../scripts/maps/cartographer-terrain.js?v=coasts-2";
      script.onload = () => resolve(terrainGenerator);
      script.onerror = reject;
      document.head.append(script);
    });
    const generate = await terrainFallback;
    return generate({ preset, seed, continental, terrainVersion });
  });
}
function rebuild() {
  overviewImage = null;
  zoomImage = null;
  displayCamera = null;
  const { preset, seed, continental = false, terrainVersion = 1 } = current();
  if (base?.preset === preset && base.seed === seed && base.continental === continental && base.terrainVersion === terrainVersion) {
    base.scene = releaseScene(base.scene);
    base.routes = releaseScene(base.routes);
    base.build = null;
    base.loading = true;
    return;
  }
  if (terrainPending) {
    terrainWorker?.terminate();
    terrainWorker = null;
    terrainPending.resolve(null);
    terrainPending = null;
  }
  releaseScene(base?.scene);
  releaseScene(base?.routes);
  const next = { preset, seed, continental, terrainVersion, marks: [], loading: true, ready: preset === "water" };
  base = next;
  if (next.ready) return;
  calculateTerrain(preset, seed, continental, terrainVersion)
    .then(result => {
      if (base !== next || !result) return;
      const { pixels, width, height, marks } = result;
      terrainPending = null;
      const ground = document.createElement("canvas");
      ground.width = width;
      ground.height = height;
      ground.getContext("2d").putImageData(new ImageData(pixels, width, height), 0, 0);
      Object.assign(next, { ground, marks, ready: true, scene: null });
      updateExportButton();
      queueMapDraw();
    })
    .catch(error => {
      if (base !== next) return;
      openingImages = null;
      $("map-stage").setAttribute("aria-busy", "false");
      console.error("Map terrain generation failed:", error);
      $("status").textContent = "โหลดภูมิประเทศไม่สำเร็จ";
      presentEditor();
    });
}

// Keep coordinates stable when fullscreen or zoom reveals more ocean.
function artworkBounds(
  world = current(),
  start = { left: 0, top: 0, width: W, height: H },
  strokeStart = 0,
  lineStart = 0
) {
  let { left, top } = start,
    right = left + start.width,
    bottom = top + start.height;
  function include(x, y, padding) {
    left = Math.min(left, x - padding);
    top = Math.min(top, y - padding);
    right = Math.max(right, x + padding);
    bottom = Math.max(bottom, y + padding);
  }
  const strokes = world.strokes || [];
  for (let i = strokeStart; i < strokes.length; i++) {
    const stroke = strokes[i],
      padding =
        Math.max(stroke.width || 0, stroke.stampWidth || 0, (biomeAssets[stroke.asset]?.width || 0) * 1.5) + 8;
    for (const [x, y] of stroke.points) include(x, y, padding);
  }
  for (let i = lineStart; i < world.lines.length; i++) {
    const line = world.lines[i];
    for (const [x, y] of line.points) include(x, y, Math.max(48, line.width || 0));
  }
  ctx.save();
  ctx.font = "bold 17px system-ui";
  for (const pin of world.pins) {
    include(pin.x, pin.y, 20);
    const half = ctx.measureText(pin.name || "").width / 2 + 3;
    left = Math.min(left, pin.x - half);
    right = Math.max(right, pin.x + half);
    bottom = Math.max(bottom, pin.y + 44);
  }
  ctx.restore();
  left = Math.floor(left);
  top = Math.floor(top);
  return { left, top, width: Math.ceil(right) - left, height: Math.ceil(bottom) - top };
}
function advanceScene() {
  if (!base.ready) return;
  if (!base.scene) {
    base.scene = createScene();
    base.scene.surf = createScene();
    base.routes = createScene();
    const w = current(),
      { scene, routes, marks } = base;
    base.build = (function* () {
      yield* buildTerrainScene(w, scene, marks);
      yield* buildRouteScene(w, routes);
    })();
  }
  if (base.build) {
    const deadline = performance.now() + 5;
    do {
      if (base.build.next().done) {
        base.build = null;
        updateExportButton();
        break;
      }
    } while (performance.now() < deadline);
    if (base.build) queueMapDraw();
  }
}
let presentFirstFrame = null;
function presentEditor() {
  const notify = presentFirstFrame;
  presentFirstFrame = null;
  notify?.();
}
let overview = { left: 0, top: 0, width: W, height: H },
  overviewDirty = true,
  pendingBounds = null;
function fitWorld() {
  if (overviewDirty) {
    overview = pendingBounds || artworkBounds();
    overviewDirty = false;
    pendingBounds = null;
  }
  zoom = 1;
  ox = oy = 0;
  zoomImage = null;
  displayCamera = null;
}
function screenFit() {
  const scale = Math.min(canvas.width / overview.width, canvas.height / overview.height);
  return {
    scale,
    x: (canvas.width - overview.width * scale) / 2 - overview.left * scale,
    y: (canvas.height - overview.height * scale) / 2 - overview.top * scale,
  };
}
function clampMapPan() {
  if (zoom === 1) {
    ox = 0;
    oy = 0;
    return;
  }
  const fit = screenFit();
  function limit(offset, origin, length, screenLength, inset) {
    const near = -inset / fit.scale - origin * zoom;
    const far = (screenLength - inset) / fit.scale - (origin + length) * zoom;
    return far >= near ? (near + far) / 2 : Math.min(near, Math.max(far, offset));
  }
  ox = limit(ox, overview.left, overview.width, canvas.width, fit.x);
  oy = limit(oy, overview.top, overview.height, canvas.height, fit.y);
}
let resizeTimer = 0;
function resizeMap() {
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return;
  const density = Math.min(2, window.devicePixelRatio || 1, Math.sqrt(3_200_000 / (width * height)));
  const w = Math.max(1, Math.round(width * density)),
    h = Math.max(1, Math.round(height * density));
  if (canvas.width === w && canvas.height === h) return;
  // Changing tools can change the palette height. Keep the last visible frame
  // on screen while tiles for the new viewport are being prepared.
  const previous =
    atlas && !openingImages && displayCamera
      ? { layer: frameBuffer, camera: displayCamera, width: canvas.width, height: canvas.height }
      : null;
  if (previous) {
    if (frameBuffer.width !== canvas.width) frameBuffer.width = canvas.width;
    if (frameBuffer.height !== canvas.height) frameBuffer.height = canvas.height;
    frameContext.drawImage(canvas, 0, 0);
  }
  zoomImage = null;
  displayCamera = null;
  canvas.width = w;
  canvas.height = h;
  if (atlas) {
    clampMapPan();
    if (previous) {
      const now = cameraFrame();
      ctx.fillStyle = oceanPattern() || "#079bb7";
      ctx.fillRect(0, 0, w, h);
      if (overviewImage) ctx.drawImage(overviewImage.layer, ...projectedImage(overviewImage, now));
      ctx.drawImage(previous.layer, ...projectedImage(previous, now));
      displayCamera = now;
      positionOverlays();
    }
    queueMapDraw();
  }
}
// Let CSS scale the existing frame during a fullscreen or layout transition.
// Allocate backing stores only once the new dimensions have settled.
new ResizeObserver(() => {
  clearTimeout(resizeTimer);
  if (!displayCamera && !resizeTimer) {
    resizeMap();
    return;
  }
  resizeTimer = setTimeout(() => {
    resizeTimer = 0;
    resizeMap();
  }, 70);
}).observe(canvas);
function updateLiveErase(action) {
  if (!action?.stroke?.mask || !base.scene || base.build) return false;
  const start = action.eraseScene === base.scene ? action.erasedCount : 0;
  if (start < action.stroke.points.length) {
    applyMask(base.scene, action.stroke, start, base.ground);
    applyMask(base.scene.surf, action.stroke, start);
    applyMask(base.routes, action.stroke, start);
  }
  action.eraseScene = base.scene;
  action.erasedCount = action.stroke.points.length;
  return true;
}
const frameBuffer = document.createElement("canvas"),
  frameContext = frameBuffer.getContext("2d");
function draw(g = ctx, screen = true, view, dirty) {
  if (screen && openingImages) {
    if (!base.ready) return;
    advanceScene();
    if (base.build || [...openingImages].some(image => !image.complete)) return;
  }
  let region = null;
  if (screen) {
    if (frameBuffer.width !== canvas.width || frameBuffer.height !== canvas.height) {
      frameBuffer.width = canvas.width;
      frameBuffer.height = canvas.height;
    }
    g = frameContext;
  }
  g.save();
  const liveErase = screen && gesture?.stroke?.erase;
  if (screen) {
    const fit = screenFit(),
      scale = fit.scale * zoom;
    if (!scale) {
      g.restore();
      return;
    }
    view = {
      left: (-fit.x / fit.scale - ox) / zoom,
      top: (-fit.y / fit.scale - oy) / zoom,
      width: canvas.width / scale,
      height: canvas.height / scale,
    };
    if (dirty && !base.loading && !openingImages) {
      const tx = fit.x + fit.scale * ox,
        ty = fit.y + fit.scale * oy;
      const left = Math.max(0, Math.floor(tx + dirty.left * scale) - 2),
        top = Math.max(0, Math.floor(ty + dirty.top * scale) - 2);
      const right = Math.min(canvas.width, Math.ceil(tx + dirty.right * scale) + 2),
        bottom = Math.min(canvas.height, Math.ceil(ty + dirty.bottom * scale) + 2);
      if (right <= left || bottom <= top) {
        g.restore();
        return;
      }
      region = [left, top, right - left, bottom - top];
      g.beginPath();
      g.rect(...region);
      g.clip();
      view = {
        left: (left - tx) / scale,
        top: (top - ty) / scale,
        width: (right - left) / scale,
        height: (bottom - top) / scale,
      };
    }
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.translate(fit.x, fit.y);
    g.scale(fit.scale, fit.scale);
    g.translate(ox, oy);
    g.scale(zoom, zoom);
  }
  if (!screen || !openingImages) advanceScene();
  const indexedErase = liveErase && updateLiveErase(gesture);
  const deadline = screen ? performance.now() + 6 : Infinity;
  const terrainComplete = base.scene && drawScene(g, base.scene, view, base.ground, deadline);
  const liveBrush = screen && gesture?.stroke?.imageBrush && gesture.stroke;
  let previewComplete = true;
  if (liveBrush && liveBrush.asset !== SURF) previewComplete = drawLive(g, liveBrush, view, deadline);
  const surf = base.scene?.surf;
  const surfComplete = !surf?.buckets.size || drawScene(g, surf, view, null, deadline);
  if (liveBrush && liveBrush.asset === SURF) previewComplete = drawLive(g, liveBrush, view, deadline);
  const routesComplete = base.routes && drawScene(g, base.routes, view, null, deadline);
  if (screen && gesture?.line) previewComplete = drawLive(g, gesture.line, view, deadline);
  if (screen && (base.build || !terrainComplete || !surfComplete || !routesComplete || !previewComplete)) {
    g.restore();
    return;
  }
  if (screen) {
    if (!gesture || gesture.pan) displayCamera = cameraFrame();
    base.loading = false;
    if (openingImages) {
      openingImages = null;
      for (const scene of [base.scene, base.scene.surf, base.routes]) {
        while (scene.cache.size > scene.cacheLimit) scene.cache.delete(scene.cache.keys().next().value);
      }
      $("map-stage").setAttribute("aria-busy", "false");
    }
  }
  if (liveErase && !indexedErase) drawMask(g, gesture.stroke.points, gesture.stroke.width);
  if (screen) {
    g.globalCompositeOperation = "destination-over";
    g.fillStyle = oceanPattern() || "#079bb7";
    g.fillRect(view.left, view.top, view.width, view.height);
    g.globalCompositeOperation = "source-over";
  } else drawExportPins(g);
  g.restore();
  if (screen) {
    if (region) ctx.drawImage(frameBuffer, ...region, ...region);
    else ctx.drawImage(frameBuffer, 0, 0);
    if (
      !gesture &&
      zoom === 1 &&
      !region &&
      (!overviewImage ||
        overviewImage.width !== canvas.width ||
        overviewImage.height !== canvas.height)
    )
      saveOverview();
    if (!region) positionOverlays();
    presentEditor();
  }
}

// The PNG keeps world coordinates, independent of screen zoom and label visibility.
function drawExportPins(g) {
  for (const p of current().pins) {
    g.fillStyle = "#213530";
    g.strokeStyle = "#dec496";
    g.lineWidth = 3;
    g.beginPath();
    g.arc(p.x, p.y, 18, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.textAlign = "center";
    g.font = "22px system-ui";
    if (!stamp(g, p.icon, p.x, p.y, 34)) g.fillText(symbols[p.icon][0], p.x, p.y + 8);
    g.font = "bold 17px system-ui";
    g.strokeStyle = "#24372e";
    g.lineWidth = 4;
    g.strokeText(p.name, p.x, p.y + 38);
    g.fillStyle = "#fff3cf";
    g.fillText(p.name, p.x, p.y + 38);
  }
}

// Committed stroke and route points are immutable, so history shares their geometry.
function snapshot(w = current()) {
  if (w.fableWorldRef) return { id: w.id, title: w.title, fableWorldRef: w.fableWorldRef };
  const copy = { ...w, lines: w.lines.slice(), pins: w.pins.map(pin => ({ ...pin })) };
  if (w.strokes) copy.strokes = w.strokes.slice();
  return copy;
}
// Keep stable snapshot identities for every world that did not change.
// Switching worlds updates just the active ID, without copying their geometry.
const savedWorlds = new WeakMap();
function editableWorld(source) {
  const w = source.fableWorldRef ? { ...source } : snapshot({ ...source, lines: source.lines || [], pins: source.pins || [] });
  w.paint ||= {};
  w.pins ||= [];
  w.lines ||= [];
  savedWorlds.set(w, source);
  return w;
}
function persist(changed = true) {
  if (changed) savedWorlds.delete(current());
  const worlds = atlas.map(w => {
    if (!savedWorlds.has(w)) savedWorlds.set(w, snapshot(w));
    return savedWorlds.get(w);
  });
  commit?.({ version: 1, active, worlds });
}
const historyBounds = new WeakMap();
function rememberBounds(entry) {
  if (!overviewDirty || pendingBounds) historyBounds.set(entry, pendingBounds || overview);
}
function finish(before, changed = true, redraw = true) {
  zoomImage = null;
  displayCamera = null;
  if (!changed) return;
  rememberBounds(before);
  overviewImage = null;
  const strokeStart = before.strokes?.length || 0,
    lineStart = before.lines.length;
  const appended = (current().strokes?.length || 0) > strokeStart || current().lines.length > lineStart;
  if (appended && (!overviewDirty || pendingBounds)) {
    pendingBounds = artworkBounds(current(), pendingBounds || overview, strokeStart, lineStart);
    if (zoom === 1) overview = pendingBounds;
  } else pendingBounds = null;
  overviewDirty = true;
  history.push(before);
  if (history.length > 35) history.shift();
  future = [];
  persist();
  if (redraw) refresh();
  else {
    $("undo").disabled = !history.length;
    $("redo").disabled = !future.length;
  }
}
const routeEdits = new WeakMap();
function appendRoute(scene, line) {
  const starts = new Map();
  sampleBrush(line, {}, mark => addSceneMark(scene, mark, starts));
  let edits = routeEdits.get(scene);
  if (!edits) {
    edits = new WeakMap();
    routeEdits.set(scene, edits);
  }
  edits.set(line, starts);
}
function restoreRouteChange(previous, next) {
  const scene = base?.routes;
  if (!scene || base.build || Math.abs(previous.lines.length - next.lines.length) !== 1) return false;
  const adding = next.lines.length > previous.lines.length;
  const longer = adding ? next.lines : previous.lines,
    shorter = adding ? previous.lines : next.lines;
  const line = longer.at(-1);
  if (
    !line.ribbon ||
    !shorter.every((item, i) => item === longer[i]) ||
    (previous.strokes?.length || 0) !== (next.strokes?.length || 0) ||
    !(previous.strokes || []).every((item, i) => item === next.strokes[i])
  )
    return false;
  if (adding) {
    appendRoute(scene, line);
    return true;
  }
  const starts = routeEdits.get(scene)?.get(line);
  if (!starts) {
    releaseScene(scene);
    base.routes = createScene();
    base.build = buildRouteScene(next, base.routes);
    return true;
  }
  for (const [key, count] of starts) {
    const bucket = scene.buckets.get(key);
    bucket.ops.length = count;
    if (!count) scene.buckets.delete(key);
    scene.cache.delete(key);
    for (let side = TILE_SIZE; side >= TILE_SIZE / 8; side /= 2) takeDetail(scene, key + ":" + side);
  }
  return true;
}
function restore(from, to) {
  if (!from.length || gesture) return;
  const previous = current(),
    next = from.pop();
  const saved = snapshot();
  rememberBounds(saved);
  to.push(saved);
  const kept = restoreRouteChange(previous, next);
  atlas[atlas.findIndex(w => w.id === active)] = next;
  pendingBounds = historyBounds.get(next) || null;
  overviewDirty = true;
  if (zoom === 1) fitWorld();
  if (kept) {
    overviewImage = null;
    zoomImage = null;
    displayCamera = null;
  } else rebuild();
  persist();
  refresh();
}
function setPanel(open) {
  $("panel").hidden = !open;
  const toggle = $("toggle-panel");
  toggle.setAttribute("aria-expanded", String(open));
  toggle.title = open ? "ซ่อนแผงเครื่องมือ" : "แสดงแผงเครื่องมือ";
  toggle.setAttribute("aria-label", toggle.title);
}

function locate(pin) {
  if (!pin) return;
  clearTimeout(zoomSettleTimer);
  zoomSettleTimer = 0;
  zoomImage = displayCamera = null;
  zoom = Math.max(zoom, 2.5);
  ox = overview.left + overview.width / 2 - pin.x * zoom;
  oy = overview.top + overview.height / 2 - pin.y * zoom;
  clampMapPan();
  $("fit").textContent = Math.ceil(zoom * 100) + "%";
  queueMapDraw();
}

function selectPlace(pin) {
  selected = pin.id;
  chooseMode("select");
  locate(pin);
}

function showPlaces() {
  const pins = current().pins;
  $("count").textContent = pins.length;
  $("places").replaceChildren(placeList(pins, symbols, $("search").value, selectPlace, () => chooseMode("pin")));
}

function refreshPanel() {
  const pin = current().pins.find(p => p.id === selected);
  if (!pin) selected = null;
  const drawing = mode !== "select" && mode !== "pan";
  const panel = drawing ? "drawing" : pin ? "details" : "directory";
  for (const name of ["drawing", "details", "directory"]) $(name).hidden = name !== panel;
  $("edit-pin").hidden = mode !== "pin" || !pin;
  if (panel === "directory") showPlaces();
  if (panel === "details") {
    thumbnail($("portrait"), pin.icon);
    $("kind").textContent = symbols[pin.icon][1];
    for (const k of ["name", "faction", "level", "notes"]) {
      if (document.activeElement !== $(k)) $(k).value = pin[k] || "";
    }
  }
}

function refresh() {
  const w = current(), worlds = $("worlds");
  updateExportButton();
  if (worlds.options.length !== atlas.length ||
      atlas.some((entry, i) => worlds.options[i].value !== entry.id || worlds.options[i].textContent !== entry.title)) {
    worlds.replaceChildren(...atlas.map(entry => new Option(entry.title, entry.id, false, entry.id === active)));
  } else if (worlds.value !== active) {
    worlds.value = active;
    refreshCustomSelect(worlds);
  }
  $("title").value = w.title;
  refreshPanel();
  $("undo").disabled = !history.length;
  $("redo").disabled = !future.length;
  $("fit").textContent = Math.ceil(zoom * 100) + "%";
  queueMapDraw();
}
function button(label, fn, pressed) {
  let b = document.createElement("button");
  b.textContent = label;
  b.onclick = fn;
  if (pressed !== undefined) b.setAttribute("aria-pressed", pressed);
  return b;
}

let brushFlip = 0;
function flipControls() {
  const group = document.createElement("span");
  group.className = "flip-controls";
  for (const [axis, label] of [
    [1, "กลับซ้าย–ขวา"],
    [2, "กลับบน–ล่าง"],
  ]) {
    group.append(
      button(
        label,
        () => {
          brushFlip ^= axis;
          toolbar();
        },
        Boolean(brushFlip & axis)
      )
    );
  }
  return group;
}

function biomePalette(pal, controls) {
  const selected = brushGroups.find(group => group.kinds.includes(assetKind));
  for (const group of brushGroups) {
    pal.append(
      button(
        group.name,
        () => {
          if (group !== selected) {
            assetKind = group.kinds[0];
            assetVariant = 0;
            toolbar();
          }
        },
        group === selected
      )
    );
  }
  const choices = document.createElement("div");
  choices.className = "variants brush-grid";
  choices.setAttribute("role", "group");
  choices.setAttribute("aria-label", selected.name);
  for (const kind of selected.kinds) {
    if (!isRibbon(kind)) requestImage(assetSheet(kind));
    biomeAssets[kind].variants.forEach((name, variant) => {
      const b = button(
        "",
        () => {
          assetKind = kind;
          assetVariant = variant;
          toolbar();
          $("palette").querySelector('.brush-grid [aria-pressed="true"]')?.focus();
        },
        kind === assetKind && variant === assetVariant
      );
      b.setAttribute("aria-label", name);
      b.title = name;
      const preview = document.createElement("canvas");
      preview.width = 96;
      preview.height = 84;
      preview.className = "biome-preview";
      preview.setAttribute("aria-hidden", "true");
      const g = preview.getContext("2d");
      g.translate(48, 42);
      if (isRibbon(kind)) {
        sampleBeach(
          {
            asset: kind,
            ribbon: kind === SURF ? "surf" : "sand",
            width: 28,
            points: [
              [-40, -7],
              [-18, 0],
              [0, 3],
              [18, 1],
              [40, -8],
            ],
          },
          {},
          mark => drawBeach(g, mark)
        );
      } else
        drawAsset(
          g,
          kind,
          variant,
          0,
          kind === 5 || kind === 6 || isStraightCoast(kind)
            ? 14
            : grasslandColumns.has(kind) || kind === ROCKY_MEADOW
              ? 0
              : 22,
          54,
          brushFlip
        );
      b.append(preview);
      choices.append(b);
    });
  }
  pal.append(choices);
  if (biomeAssets[assetKind].variants.length > 1) {
    const shuffle = button(
      "สุ่ม",
      () => {
        assetVariant = assetVariant === -1 ? 0 : -1;
        toolbar();
      },
      assetVariant === -1
    );
    shuffle.title = "สลับรูปแบบของแปรงที่เลือก";
    shuffle.setAttribute("aria-label", shuffle.title);
    controls.append(shuffle);
  }
  if (isRibbon(assetKind)) {
    const flip = button("⇄ สลับฝั่ง", () => {
      beachSide *= -1;
      toolbar();
    });
    controls.append(flip, sizeControl(assetKind, assetKind === SURF ? "ความกว้างคลื่น" : "ความกว้างหาด"));
    $("hint").textContent = "ลากตามแนวที่น้ำจรดฝั่ง · ทะเลอยู่ด้าน" + (beachSide === 1 ? "ซ้าย" : "ขวา") + "ของทิศที่ลาก";
  } else controls.append(flipControls(), sizeControl(assetKind, "ขนาดแปรง"));
}
const toolPaths = {
  select: "M5 3l13 9-7 1-3 7z",
  biome: "M14 5l4-3 3 3-9 10-3-3z M10 15c-5-3-6 3-7 5 5 1 9-1 7-5z",
  erase: "M3 14l10-11 8 7-10 11H9z M7 10l8 7 M11 21h10",
  road: "M4 18c0-7 15 0 15-8 0-4-8-1-8-6 M6 18a2 2 0 11-4 0 2 2 0 014 0z",
  river: "M6 2c10 7-8 11 2 20 M12 2c10 7-8 11 2 20",
  pan: "M12 2v20 M2 12h20 M8 6l4-4 4 4 M8 18l4 4 4-4 M6 8l-4 4 4 4 M18 8l4 4-4 4",
};
function toolButton(id, name) {
  const b = button(
    "",
    () => {
      chooseMode(id);
      $("tools").querySelector('[aria-pressed="true"]').focus();
    },
    mode === id
  );
  b.dataset.mode = id;
  b.title = name;
  b.setAttribute("aria-label", name);
  b.innerHTML = iconSvg(id, toolPaths[id]);
  const label = document.createElement("span");
  label.textContent = name;
  b.append(label);
  return b;
}

function chooseMode(id) {
  if (gesture) return;
  mode = id;
  if (id !== "pan") setPanel(true);
  toolbar();
  refreshPanel();
  $("panel").scrollTop = 0;
  queueMapDraw();
}

function toolbar() {
  const tools = $("tools"),
    controls = $("controls"),
    pal = $("palette");
  if (!tools.childElementCount)
    tools.append(...Object.entries(modes).map(([id, name]) => toolButton(id, name)));
  for (const b of tools.children) b.setAttribute("aria-pressed", String(b.dataset.mode === mode));
  document.body.dataset.mode = mode;
  $("mode-name").textContent = modes[mode];
  controls.replaceChildren();
  pal.replaceChildren();
  $("hint").textContent = instructions[mode];
  if (mode === "biome") {
    requestImage(assetSheet(assetKind));
    biomePalette(pal, controls);
  }
  if (["erase", "road", "river"].includes(mode)) {
    controls.append(sizeControl(mode, mode === "erase" ? "ขนาดพื้นที่ลบ" : "ขนาดแปรง"));
  }
  if (mode === "road" || mode === "river") {
    controls.append(flipControls());
    routePalette(pal, mode);
  }
  if (mode === "pin") {
    requestImage(markerArt);
    symbols.forEach(([, name], i) => {
      const b = button(
          name,
          () => {
            icon = i;
            toolbar();
          },
          icon === i
        ),
        pic = document.createElement("canvas");
      pic.width = pic.height = 88;
      thumbnail(pic, i);
      pic.setAttribute("aria-hidden", "true");
      b.prepend(pic);
      pal.append(b);
    });
  }
  $("hint").title = $("hint").textContent + " · หมุนลูกกลิ้งเพื่อซูม · กดลูกกลิ้งค้างแล้วลากเพื่อเลื่อน";
}
function openWorld(id) {
  worldRequest++;
  $("deleteWorldDialog").close();
  $("settings").close();
  $("search").value = "";
  $("status").textContent = "";
  $("panel").scrollTop = 0;
  active = id;
  $("deleteWorld").disabled = false;
  selected = null;
  history = [];
  future = [];
  pendingBounds = null;
  overviewDirty = true;
  fitWorld();
  openingImages = artworkImages(current());
  $("map-stage").setAttribute("aria-busy", "true");
  for (const image of openingImages) requestImage(image);
  rebuild();
  refresh();
}
let fetchWorld,
  worldRequest = 0;
async function prepareWorld(id) {
  const maps = atlas,
    request = ++worldRequest,
    index = maps.findIndex(w => w.id === id),
    entry = maps[index];
  if (!entry?.fableWorldRef) return Boolean(entry);
  try {
    const value = await fetchWorld(entry.fableWorldRef);
    if (maps !== atlas || request !== worldRequest || gesture) return false;
    if (value?.id !== id) throw new Error("รหัสแผนที่ไม่ตรงกับรายการ");
    maps[index] = editableWorld(value);
    return true;
  } catch (error) {
    $("status").textContent = error.message;
    return false;
  }
}
window.loadCartographer = (state, onSave, loader, onPresent) => {
  presentFirstFrame = onPresent;
  fetchWorld = loader;
  worldRequest++;
  releaseScene(gesture?.preview?.scene);
  gesture = null;
  commit = onSave;
  atlas = state?.worlds?.length ? state.worlds.map(editableWorld) : [world("โลกใบแรก", "continent")];
  openWorld(atlas.some(w => w.id === state?.active) ? state.active : atlas[0].id);
  toolbar();
};
function coordinates(e) {
  const r = canvas.getBoundingClientRect();
  const fit = screenFit();
  return [
    (((e.clientX - r.left) * canvas.width) / r.width - fit.x) / fit.scale,
    (((e.clientY - r.top) * canvas.height) / r.height - fit.y) / fit.scale,
  ];
}
function point(e) {
  const fit = screenFit(),
    [x, y] = coordinates(e);
  const minX = -fit.x / fit.scale,
    minY = -fit.y / fit.scale;
  const visibleX = Math.max(minX, Math.min(minX + canvas.width / fit.scale, x));
  const visibleY = Math.max(minY, Math.min(minY + canvas.height / fit.scale, y));
  return [(visibleX - ox) / zoom, (visibleY - oy) / zoom];
}

const selectedRouteStyle = { road: "road", river: "river" };
function routePalette(pal, kind) {
  for (const [id, label] of routeStyleChoices[kind]) {
    pal.append(
      button(
        label,
        () => {
          selectedRouteStyle[kind] = id;
          toolbar();
        },
        selectedRouteStyle[kind] === id
      )
    );
  }
}

function drawLive(g, stroke, view, deadline) {
  const preview = (gesture.preview ??= { scene: createScene(), state: {} });
  sampleBrush(stroke, preview.state, mark => addSceneMark(preview.scene, mark), true);
  const complete = drawScene(g, preview.scene, view, null, deadline);
  for (const mark of preview.state.tail || []) drawMark(g, mark);
  return complete;
}
let mapDrawFrame = null,
  fullFrame = false;
function queueMapDraw(partial = false) {
  if (!partial) fullFrame = true;
  if (mapDrawFrame !== null) return;
  mapDrawFrame = requestAnimationFrame(() => {
    mapDrawFrame = null;
    const dirty = fullFrame ? null : gesture?.dirty;
    fullFrame = false;
    if (gesture) gesture.dirty = null;
    if (!atlas) return;
    if (gesture?.pin && gesture.moved && !openingImages && !base.loading) positionOverlays();
    else if (!previewZoom()) draw(ctx, true, undefined, dirty);
  });
}
function paint(x, y) {
  if (!gesture.stroke) {
    gesture.stroke = { width: brushWidth(), points: [] };
    if (mode === "erase") Object.assign(gesture.stroke, { erase: true, mask: true });
    if (mode === "biome")
      Object.assign(gesture.stroke, {
        imageBrush: true,
        layer: true,
        stampWidth: gesture.stroke.width,
        asset: assetKind,
        variant: assetVariant,
        flip: brushFlip,
        seed: Math.floor(Math.random() * 1000000),
      });
  }
  if (isRibbon(gesture.stroke.asset)) {
    gesture.stroke.beachSide ??= beachSide;
    gesture.stroke.ribbon = gesture.stroke.asset === SURF ? "surf" : "sand";
  }
  x = Math.round(x * 4) / 4;
  y = Math.round(y * 4) / 4;
  const points = gesture.stroke.points;
  const last = points[points.length - 1];
  const minStep = isRibbon(gesture.stroke.asset)
    ? Math.max(2, Math.min(gesture.stroke.width * 0.08, 1.5 / (screenFit().scale * zoom)))
    : 2;
  if (last && Math.hypot(x - last[0], y - last[1]) < minStep) return;
  if (gesture.stroke.imageBrush || gesture.stroke.mask) {
    const pad = gesture.stroke.mask ? gesture.stroke.width / 2 + 2 : gesture.stroke.width * 2 + 4;
    const dirty = (gesture.dirty ??= { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity });
    for (const [px, py] of [points.at(-2) || [x, y], last || [x, y], [x, y]]) {
      dirty.left = Math.min(dirty.left, px - pad);
      dirty.top = Math.min(dirty.top, py - pad);
      dirty.right = Math.max(dirty.right, px + pad);
      dirty.bottom = Math.max(dirty.bottom, py + pad);
    }
  }
  points.push([x, y]);
}
canvas.onpointerdown = e => {
  if (!atlas || gesture || ![0, 1].includes(e.button)) return;
  canvas.focus({ preventScroll: true });
  const partialErase = mode === "erase" && displayCamera && !zoomSettleTimer;
  if (e.button === 1 || mode === "pan") {
    if (zoom > 1) captureNavigationFrame();
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    gesture = { id: e.pointerId, pan: true, screen: coordinates(e) };
    canvas.classList.add("panning");
    return;
  }
  zoomImage = null;
  displayCamera = null;
  const [x, y] = point(e);
  canvas.setPointerCapture(e.pointerId);
  gesture = { id: e.pointerId, before: snapshot(), last: [x, y], screen: coordinates(e) };
  const w = current();
  if (mode === "select") {
    const p = nearestPin(w.pins, x, y, canvas, cameraFrame());
    selected = p?.id;
    gesture.pin = p;
    if (p) {
      $("panel").scrollTop = 0;
      gesture.offset = [p.x - x, p.y - y];
      gesture.start = [e.clientX, e.clientY];
    }
  } else if (mode === "biome" || mode === "erase") paint(x, y);
  else if (mode === "pin") {
    let p = { id: uid(), x, y, icon, name: symbols[icon][1], notes: "", faction: "", level: "" };
    w.pins.push(p);
    selected = p.id;
  } else if (mode === "road" || mode === "river") {
    gesture.line = {
      kind: mode,
      ribbon: mode,
      style: selectedRouteStyle[mode],
      flip: brushFlip,
      width: brushWidth(),
      seed: Math.floor(Math.random() * 1000000),
      points: [[x, y]],
    };
  }
  if (mode === "select" || mode === "pin") refresh();
  else queueMapDraw(Boolean(partialErase && gesture.stroke?.mask));
};
canvas.onpointermove = e => {
  if (gesture?.id !== e.pointerId) return;
  if (gesture.pan) {
    const [x, y] = coordinates(e);
    if (zoom === 1) return;
    const oldX = ox,
      oldY = oy;
    ox += x - gesture.screen[0];
    oy += y - gesture.screen[1];
    clampMapPan();

    gesture.screen = [x, y];
    if (ox === oldX && oy === oldY) return;
    gesture.moved = true;
    queueMapDraw();
    return;
  }
  const [x, y] = point(e);
  if (gesture.pin) {
    if (!gesture.moved && Math.hypot(e.clientX - gesture.start[0], e.clientY - gesture.start[1]) < 3) return;
    gesture.moved = true;
    gesture.pin.x = x + gesture.offset[0];
    gesture.pin.y = y + gesture.offset[1];
  } else if (gesture.line) {
    const events = e.getCoalescedEvents?.() || [];
    for (const sample of [...events, e]) {
      const line = gesture.line,
        next = point(sample),
        last = line.points.at(-1);
      const step = Math.max(2, Math.min(line.width * 0.08, 1.5 / (screenFit().scale * zoom)));
      if (Math.hypot(next[0] - last[0], next[1] - last[1]) < step) continue;
      const dirty = (gesture.dirty ??= { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity });
      const pad = line.width * 0.55 + 2;
      for (const [px, py] of [line.points.at(-2) || last, last, next]) {
        dirty.left = Math.min(dirty.left, px - pad);
        dirty.right = Math.max(dirty.right, px + pad);
        dirty.top = Math.min(dirty.top, py - pad);
        dirty.bottom = Math.max(dirty.bottom, py + pad);
      }
      line.points.push(next);
    }
  } else if (gesture.stroke) paint(x, y);
  gesture.last = [x, y];
  if (gesture.dirty) queueMapDraw(true);
  else if (!gesture.line && !gesture.stroke) queueMapDraw();
};
function end(e) {
  if (gesture?.id !== e.pointerId) return;
  const completed = gesture;
  if (completed.stroke && e.type === "pointerup") paint(...point(e));
  const localErase =
    completed.stroke?.mask && base.scene && !base.build && !base.loading && !openingImages && !fullFrame;
  const previousFit = localErase ? cameraFrame() : null;
  gesture = null;
  releaseScene(completed.preview?.scene);
  if (completed.pan) {
    canvas.classList.remove("panning");
    zoomImage = null;
    if (completed.moved) queueMapDraw();
    return;
  }
  if (mapDrawFrame !== null) {
    cancelAnimationFrame(mapDrawFrame);
    mapDrawFrame = null;
  }
  if (completed.stroke) {
    (current().strokes ??= []).push(completed.stroke);
    if (base.scene && !base.build && !updateLiveErase(completed)) {
      applyTerrainStroke(base.scene, completed.stroke);
    }
  }
  if (completed.line) {
    if (e.type === "pointerup") {
      const last = completed.line.points.at(-1),
        [x, y] = point(e);
      if (Math.hypot(x - last[0], y - last[1]) >= 1) completed.line.points.push([x, y]);
    }
    if (completed.line.points.length > 1) {
      completed.line.strokeIndex = current().strokes?.length || 0;
      current().lines.push(completed.line);
      if (base.routes && !base.build) appendRoute(base.routes, completed.line);
    }
  }
  if (base.build && (completed.stroke || completed.line?.points.length > 1)) {
    base.build = null;
    base.scene = releaseScene(base.scene);
    base.routes = releaseScene(base.routes);
  }
  if (completed.pin || (mode === "pin" && selected)) setPanel(true);
  const oldPin = completed.before.pins.find(pin => pin.id === completed.pin?.id);
  const moved = oldPin && (oldPin.x !== completed.pin.x || oldPin.y !== completed.pin.y);
  finish(
    completed.before,
    Boolean(
      moved ||
      completed.stroke ||
      completed.line?.points.length > 1 ||
      completed.before.pins.length !== current().pins.length
    ),
    !localErase
  );
  if (localErase) {
    const now = cameraFrame();
    if (now.scale === previousFit.scale && now.x === previousFit.x && now.y === previousFit.y) {
      if (completed.dirty) draw(ctx, true, undefined, completed.dirty);
      displayCamera = now;
      return;
    }
  }
  queueMapDraw();
}
canvas.onpointerup = end;
canvas.onpointercancel = end;
canvas.onlostpointercapture = end;
canvas.addEventListener("auxclick", e => {
  if (e.button === 1) e.preventDefault();
});
for (const k of ["title", "name", "faction", "level", "notes"])
  $(k).onchange = () => {
    const before = snapshot(),
      target = k === "title" ? current() : current().pins.find(p => p.id === selected);
    if (target) {
      const old = target[k];
      target[k] = $(k).value.trim() || (["name", "title"].includes(k) ? old : "");
      $(k).value = target[k];
      finish(before, old !== target[k]);
    }
  };
$("remove").onclick = () => {
  let before = snapshot();
  current().pins = current().pins.filter(p => p.id !== selected);
  finish(before, before.pins.length !== current().pins.length);
};
function undoMapShortcut(event) {
  if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey) return;
  if (
    !(event.ctrlKey || event.metaKey) ||
    !(event.code === "KeyZ" || event.key.toLowerCase() === "z" || event.key === "ผ")
  )
    return;
  if (!atlas || gesture || document.querySelector("dialog[open]")) return;
  const target = event.target;
  if (target.isContentEditable || target.closest?.('textarea, select, input:not([type="range"])')) return;
  event.preventDefault();
  restore(history, future);
}
document.addEventListener("keydown", undoMapShortcut);
$("undo").onclick = () => restore(history, future);
$("redo").onclick = () => restore(future, history);
$("search").oninput = showPlaces;
$("back").onclick = () => {
  selected = null;
  chooseMode("select");
};
$("add-pin").onclick = () => chooseMode("pin");
$("done").onclick = $("edit-pin").onclick = () => chooseMode("select");
$("toggle-panel").onclick = () => setPanel($("panel").hidden);
$("locate").onclick = () => locate(current().pins.find(p => p.id === selected));
$("manage").onclick = () => $("settings").showModal();
$("labels").onclick = () => {
  const button = $("labels");
  button.setAttribute("aria-pressed", String(button.getAttribute("aria-pressed") !== "true"));
  positionOverlays();
};
$("worlds").onchange = async e => {
  const id = e.target.value;
  e.target.value = active;
  if (!gesture && (await prepareWorld(id))) {
    openWorld(id);
    persist(false);
  } else refreshCustomSelect($("worlds"));
};
let zoomSettleTimer = 0,
  zoomImage = null,
  overviewImage = null,
  displayCamera = null;
function saveOverview() {
  // Keep the fitted frame at backing-store resolution for a pixel-exact return.
  const layer = document.createElement("canvas");
  layer.width = canvas.width;
  layer.height = canvas.height;
  layer.getContext("2d").drawImage(canvas, 0, 0, layer.width, layer.height);
  overviewImage = { layer, camera: cameraFrame(), width: canvas.width, height: canvas.height };
}
function positionOverlays() {
  if (!atlas) return;
  const grid = $("map-grid");
  const camera = cameraFrame(),
    sx = canvas.clientWidth / canvas.width,
    sy = canvas.clientHeight / canvas.height;
  if (!sx || !sy || !camera.scale) return;
  drawMarkers($("markers"), canvas, camera, current().pins, selected, $("labels").getAttribute("aria-pressed") === "true");
  if (grid.hidden) return;
  const step = 256 * camera.scale;
  grid.style.backgroundSize = step * sx + "px " + step * sy + "px";
  grid.style.backgroundPosition = camera.x * sx + "px " + camera.y * sy + "px";
}
function showGrid(visible) {
  $("map-grid").hidden = !visible;
  $("toggle-grid").setAttribute("aria-pressed", String(visible));
  positionOverlays();
}
$("toggle-grid").onclick = () => {
  const visible = $("map-grid").hidden;
  showGrid(visible);
  try {
    localStorage.setItem("fable.map.grid", String(visible));
  } catch {}
};
try {
  showGrid(localStorage.getItem("fable.map.grid") === "true");
} catch {}
function cameraFrame() {
  const fit = screenFit();
  return { scale: fit.scale * zoom, x: fit.x + fit.scale * ox, y: fit.y + fit.scale * oy };
}
function projectedImage(image, now) {
  if (!image) return null;
  const ratio = now.scale / image.camera.scale;
  return [
    now.x - image.camera.x * ratio,
    now.y - image.camera.y * ratio,
    image.width * ratio,
    image.height * ratio,
  ];
}
function captureNavigationFrame() {
  if (zoomImage || !displayCamera || openingImages) return;
  const fit = overviewImage;
  if (
    fit &&
    fit.width === canvas.width &&
    fit.height === canvas.height &&
    fit.camera.scale === displayCamera.scale &&
    fit.camera.x === displayCamera.x &&
    fit.camera.y === displayCamera.y
  ) {
    zoomImage = fit;
    return;
  }
  const layer = document.createElement("canvas");
  layer.width = canvas.width;
  layer.height = canvas.height;
  layer.getContext("2d").drawImage(canvas, 0, 0);
  zoomImage = { layer, camera: displayCamera, width: canvas.width, height: canvas.height };
}
function previewZoom() {
  if (openingImages || !(gesture?.pan || (!gesture && zoomSettleTimer))) return false;
  const now = cameraFrame(),
    detail = projectedImage(zoomImage, now),
    wide = projectedImage(overviewImage, now);
  const covers = r =>
    r && r[0] <= 0.01 && r[1] <= 0.01 && r[0] + r[2] >= canvas.width - 0.01 && r[1] + r[3] >= canvas.height - 0.01;
  if (!covers(detail)) {
    if (!wide && !detail) return false;
    // Outside the fitted overview, the map has only its ocean background.
    if (!covers(wide)) {
      ctx.save();
      ctx.setTransform(now.scale, 0, 0, now.scale, now.x, now.y);
      ctx.fillStyle = oceanPattern() || "#079bb7";
      ctx.fillRect(-now.x / now.scale, -now.y / now.scale, canvas.width / now.scale, canvas.height / now.scale);
      ctx.restore();
    }
    if (wide) ctx.drawImage(overviewImage.layer, ...wide);
  }
  if (detail) ctx.drawImage(zoomImage.layer, ...detail);
  displayCamera = now;
  positionOverlays();
  // A recent edit may have invalidated the overview. Fill newly exposed tiles
  // from the scene in the same frame budget, keeping the moving image visible.
  return Boolean(wide || covers(detail));
}
function returnToOverview() {
  clearTimeout(zoomSettleTimer);
  zoomSettleTimer = 0;
  fitWorld();
  const now = cameraFrame(),
    image = overviewImage;
  if (
    !gesture &&
    !openingImages &&
    image &&
    image.width === canvas.width &&
    image.height === canvas.height &&
    image.camera.scale === now.scale &&
    image.camera.x === now.x &&
    image.camera.y === now.y
  ) {
    if (mapDrawFrame !== null) {
      cancelAnimationFrame(mapDrawFrame);
      mapDrawFrame = null;
      fullFrame = false;
    }
    ctx.drawImage(image.layer, 0, 0);
    displayCamera = now;
    positionOverlays();
  } else {
    overviewImage = null;
    queueMapDraw();
  }
  $("fit").textContent = "100%";
}
function scale(value, anchorX = overview.left + overview.width / 2, anchorY = overview.top + overview.height / 2) {
  const next = Math.max(1, Math.min(10, value));
  if (next === zoom) return;
  if (next === 1) {
    returnToOverview();
    return;
  }
  captureNavigationFrame();
  ox = anchorX - ((anchorX - ox) * next) / zoom;
  oy = anchorY - ((anchorY - oy) * next) / zoom;
  zoom = next;
  clampMapPan();
  clearTimeout(zoomSettleTimer);
  zoomSettleTimer = setTimeout(() => {
    zoomSettleTimer = 0;
    if (!gesture?.pan) {
      zoomImage = null;
      queueMapDraw();
    }
  }, 100);

  $("fit").textContent = Math.ceil(zoom * 100) + "%";
  queueMapDraw();
}
canvas.addEventListener(
  "wheel",
  event => {
    if (!atlas || event.deltaY === 0) return;
    event.preventDefault();
    if (gesture) return;
    const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1;
    const delta = Math.max(-240, Math.min(240, event.deltaY * units));
    scale(zoom * Math.exp(-delta * 0.0018), ...coordinates(event));
  },
  { passive: false }
);
$("fullscreen").onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
    $("status").textContent = "";
  } catch {
    $("status").textContent = "เบราว์เซอร์ไม่อนุญาตให้เปิดเต็มหน้าจอ";
  }
};
document.addEventListener("fullscreenchange", () => {
  const full = Boolean(document.fullscreenElement);
  $("fullscreen").setAttribute("aria-pressed", String(full));
  $("fullscreen").title = full ? "ออกจากเต็มหน้าจอ" : "เต็มหน้าจอ";
  $("fullscreen").setAttribute("aria-label", $("fullscreen").title);
});
$("plus").onclick = () => scale(zoom * 1.3);
$("minus").onclick = () => scale(zoom / 1.3);
$("fit").onclick = returnToOverview;
$("create").onclick = () => {
  $("newTitle").value = "โลกที่ " + (atlas.length + 1);
  $("newWorld").returnValue = "";
  $("newWorld").showModal();
};
$("cancel").onclick = () => $("newWorld").close();
$("newWorld").onclose = () => {
  if ($("newWorld").returnValue !== "ok") return;
  const w = world($("newTitle").value.trim() || "โลกใหม่", $("preset").value);
  atlas.push(w);
  openWorld(w.id);
  persist(false);
};
$("deleteWorld").onclick = () => {
  const map = current(),
    dialog = $("deleteWorldDialog");
  if (!map || gesture) return;
  dialog.dataset.worldId = map.id;
  const replacement = atlas.length === 1 ? " ระบบจะเปิดแผนที่ทะเลเปล่าให้หลังลบ" : "";
  $("deleteWorldMessage").textContent = `ลบแผนที่ “${map.title}” รวมทั้งรอยวาดและหมุดทั้งหมดอย่างถาวรหรือไม่?${replacement}`;
  dialog.showModal();
};
$("cancelDeleteWorld").onclick = () => $("deleteWorldDialog").close();
$("deleteWorldForm").onsubmit = async event => {
  event.preventDefault();
  const dialog = $("deleteWorldDialog"),
    id = dialog.dataset.worldId;
  if (!dialog.open || active !== id || gesture) return;
  const index = atlas.findIndex(map => map.id === id);
  if (index < 0) return;
  const next = atlas[index + 1] || atlas[index - 1];
  if (next && !(await prepareWorld(next.id))) return;
  if (active !== id || !dialog.open || gesture) return;
  atlas.splice(index, 1);
  if (!atlas.length) atlas.push(world("โลกใหม่", "water"));
  openWorld(atlas[Math.min(index, atlas.length - 1)].id);
  persist(false);
};
$("png").onclick = () => {
  const bounds = artworkBounds(),
    img = document.createElement("canvas");
  const factor = Math.min(
    1,
    8192 / bounds.width,
    8192 / bounds.height,
    Math.sqrt(16_000_000 / (bounds.width * bounds.height))
  );
  img.width = Math.max(1, Math.floor(bounds.width * factor));
  img.height = Math.max(1, Math.floor(bounds.height * factor));
  const g = img.getContext("2d"),
    filename = current().title + ".png";
  g.scale(factor, factor);
  g.translate(-bounds.left, -bounds.top);
  g.fillStyle = oceanPattern() || "#143e54";
  g.fillRect(bounds.left, bounds.top, bounds.width, bounds.height);
  draw(g, false, bounds);
  img.toBlob(blob => {
    if (!blob) {
      $("status").textContent = "ส่งออกภาพแผนที่ไม่สำเร็จ";
      return;
    }
    const url = URL.createObjectURL(blob),
      a = document.createElement("a");
    a.download = filename;
    a.href = url;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
};
