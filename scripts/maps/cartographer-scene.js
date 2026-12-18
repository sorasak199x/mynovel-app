import {
  SURF,
  biomeAssets,
  drawMark,
  drawRouteBatch,
  drawSandBatch,
  hash,
  missingArtwork,
  sampleBeach,
  sampleBrush,
} from "./cartographer-brushes.js";

// Scene tiling, terrain replay and frame-budgeted painting.
export const W = 12800,
  H = 8000;
const C = 160,
  R = 100;
const terrain = [
  ["ทะเล", "#38687a"],
  ["ชายฝั่ง", "#81aca5"],
  ["ชายหาด", "#dfc999"],
  ["ทุ่งหญ้า", "#a6b680"],
  ["ป่า", "#548468"],
  ["ภูเขา", "#8d8777"],
  ["หิมะ", "#e4e6cf"],
  ["ทะเลทราย", "#d3a96c"],
];
export const TILE_SIZE = 256;
const MAX_CACHED_TILES = 48;

// Read the active world and navigation flags on demand, including after switching worlds.
export function createMapRenderer({ getBase, isOpening, isZooming, queueMapDraw }) {
  function renderDab(g, x, y, r, color) {
    const wash = g.createRadialGradient(x, y, 0, x, y, r);
    wash.addColorStop(0, color);
    wash.addColorStop(0.58, color + "eb");
    wash.addColorStop(1, color + "00");
    g.fillStyle = wash;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  function* buildTerrainScene(w, scene, originalMarks) {
    let marks = originalMarks.slice();
    const ordered = [];
    for (const [key, color] of Object.entries(w.paint || {})) {
      const cell = Number(key.slice(1));
      if (terrain[color])
        addGroundDab(scene, (cell % C) * 8 + 4, Math.floor(cell / C) * 8 + 4, 7, terrain[color][1]);
      yield;
    }
    for (const stroke of w.strokes || []) {
      yield;
      if (stroke.mask || stroke.layer) {
        ordered.push(stroke);
        continue;
      }
      if (stroke.imageBrush) {
        sampleBrush(stroke, {}, mark => marks.push(mark));
        continue;
      }
      const r = stroke.width / 2,
        color = terrain[stroke.color]?.[1];
      const bins = new Map(),
        cellSize = Math.max(16, r + (stroke.erase ? 64 : 0));
      const dabs = [];
      const add = (x, y) => {
        if (!stroke.erase && color) addGroundDab(scene, x, y, r, color);
        const key = Math.floor(x / cellSize) + "," + Math.floor(y / cellSize);
        if (!bins.has(key)) bins.set(key, []);
        bins.get(key).push([x, y]);
        dabs.push([x, y]);
      };
      let previous = null,
        carry = 0;
      for (const point of stroke.points) {
        if (!previous) {
          add(...point);
          previous = point;
          continue;
        }
        const dx = point[0] - previous[0],
          dy = point[1] - previous[1],
          length = Math.hypot(dx, dy);
        const spacing = Math.max(3, r * 0.36);
        for (let d = spacing - carry; d <= length; d += spacing)
          add(previous[0] + (dx * d) / length, previous[1] + (dy * d) / length);
        carry = (carry + length) % spacing;
        previous = point;
      }
      if (previous && dabs.length && Math.hypot(previous[0] - dabs.at(-1)[0], previous[1] - dabs.at(-1)[1]) > 1)
        add(...previous);
      if (stroke.erase) {
        for (const [x, y] of dabs) addGroundDab(scene, x, y, r, null);
        // Remove the entire touched sprite to avoid leaving clipped fragments.
        marks = marks.filter(m => {
          const centerY = m.y - m.width * 0.35;
          const reach = r + m.width * 0.43;
          for (
            let cy = Math.floor((centerY - reach) / cellSize);
            cy <= Math.floor((centerY + reach) / cellSize);
            cy++
          ) {
            for (let cx = Math.floor((m.x - reach) / cellSize); cx <= Math.floor((m.x + reach) / cellSize); cx++) {
              if (bins.get(cx + "," + cy)?.some(([x, y]) => Math.hypot(x - m.x, y - centerY) <= reach))
                return false;
            }
          }
          return true;
        });
        continue;
      }
      if (color)
        marks = marks.filter(m => {
          const cx = Math.floor(m.x / cellSize),
            cy = Math.floor(m.y / cellSize);
          for (let yy = cy - 1; yy <= cy + 1; yy++)
            for (let xx = cx - 1; xx <= cx + 1; xx++) {
              if (bins.get(xx + "," + yy)?.some(([x, y]) => Math.hypot(m.x - x, m.y - y) <= r)) return false;
            }
          return true;
        });
      if (biomeAssets[stroke.asset]) {
        const kind = stroke.asset,
          asset = biomeAssets[kind],
          step = Math.max(1, Math.round((asset.width * 0.4) / Math.max(3, r * 0.36)));
        for (let i = 0; i < dabs.length; i += step) {
          const [x, y] = dabs[i],
            n = hash(i, kind, stroke.seed);
          marks.push({
            x: x + (n - 0.5) * r * 0.7,
            y: y + (hash(i, 7, stroke.seed) - 0.5) * r * 0.6,
            kind,
            variant: stroke.variant < 0 ? (Math.floor(i / step) + stroke.seed) % 2 : stroke.variant,
            width: asset.width * (0.8 + 0.4 * n),
          });
        }
      }
    }
    marks.sort((a, b) => a.y - b.y);
    for (const mark of marks) {
      addSceneMark(scene, mark);
      yield;
    }
    for (const stroke of ordered) {
      applyTerrainStroke(scene, stroke);
      yield;
    }
  }
  function applyTerrainStroke(scene, stroke) {
    if (stroke.mask) {
      applyMask(scene, stroke, 0, getBase().ground);
      if (scene.surf.buckets.size) applyMask(scene.surf, stroke);
      return;
    }
    const target = stroke.asset === SURF ? scene.surf : scene;
    sampleBrush(stroke, {}, mark => addSceneMark(target, mark));
  }
  function* buildRouteScene(w, scene) {
    const lines = w.lines;
    const strokes = w.strokes || [];
    let next = 0;
    for (let i = 0; i <= strokes.length; i++) {
      while (next < lines.length && (lines[next].strokeIndex || 0) <= i) {
        const line = lines[next++],
          emit = mark => addSceneMark(scene, mark);
        if (line.ribbon === "road" || line.ribbon === "river") {
          const state = {};
          for (let end = 128; end < line.points.length - 1; end += 128) {
            sampleBeach(line, state, emit, false, end);
            yield;
          }
          sampleBeach(line, state, emit, false);
        } else sampleBrush(line, {}, emit);
        yield;
      }
      if (strokes[i]?.mask) {
        applyMask(scene, strokes[i]);
        yield;
      }
    }
  }
  function createScene() {
    return { buckets: new Map(), cache: new Map(), detailTiles: new Map(), detailPixels: 0 };
  }
  function releaseScene(scene) {
    if (scene?.surf) releaseScene(scene.surf);
    if (scene) for (const { layer } of scene.cache.values()) layer.width = 0;
    if (scene) {
      for (const { layer } of scene.detailTiles.values()) layer.width = 0;
      scene.detailTiles.clear();
      scene.detailPixels = 0;
    }
    return null;
  }
  function indexFeature(scene, type, feature, padding, paddingY = padding, starts) {
    const { x, y } = feature,
      operation = { type, feature };
    for (let row = Math.floor((y - paddingY) / TILE_SIZE); row <= Math.floor((y + paddingY) / TILE_SIZE); row++) {
      for (let col = Math.floor((x - padding) / TILE_SIZE); col <= Math.floor((x + padding) / TILE_SIZE); col++) {
        const key = col + "," + row;
        let bucket = scene.buckets.get(key);
        if (!bucket) {
          bucket = { ops: [] };
          scene.buckets.set(key, bucket);
        }
        if (starts && !starts.has(key)) starts.set(key, bucket.ops.length);
        bucket.ops.push(operation);
        const cached = scene.cache.get(key);
        if (cached) cached.dirty = true;
      }
    }
  }
  function addSceneMark(scene, mark, starts) {
    if (mark.ribbon === "road" || mark.ribbon === "river") {
      // All four band edges lie within 0.535 widths of their endpoint normal.
      const r = mark.width * 0.54;
      const px =
        Math.abs(mark.b[0] - mark.a[0]) / 2 + r * Math.max(Math.abs(mark.n0[0]), Math.abs(mark.n1[0])) + 1;
      const py =
        Math.abs(mark.b[1] - mark.a[1]) / 2 + r * Math.max(Math.abs(mark.n0[1]), Math.abs(mark.n1[1])) + 1;
      indexFeature(scene, "marks", mark, px, py, starts);
      return;
    }
    const pad = mark.width * 1.15 + 2;
    indexFeature(
      scene,
      "marks",
      mark,
      pad + (mark.beach ? Math.abs(mark.b[0] - mark.a[0]) / 2 : 0),
      pad + (mark.beach ? Math.abs(mark.b[1] - mark.a[1]) / 2 : 0)
    );
  }
  function addGroundDab(scene, x, y, r, color) {
    indexFeature(scene, "ground", { x, y, r, color }, r + 2);
  }
  function applyMask(scene, stroke, start = 0, ground = null) {
    const radius = stroke.width / 2;
    for (let i = start; i < stroke.points.length; i++) {
      const a = stroke.points[Math.max(0, i - 1)],
        b = stroke.points[i];
      const padding = radius + 2;
      const left = Math.floor((Math.min(a[0], b[0]) - padding) / TILE_SIZE);
      const right = Math.floor((Math.max(a[0], b[0]) + padding) / TILE_SIZE);
      const top = Math.floor((Math.min(a[1], b[1]) - padding) / TILE_SIZE);
      const bottom = Math.floor((Math.max(a[1], b[1]) + padding) / TILE_SIZE);
      const feature = { a, b, width: stroke.width };
      for (let row = top; row <= bottom; row++) {
        let first = left,
          last = right;
        if (b[1] !== a[1]) {
          const t0 = (row * TILE_SIZE - padding - a[1]) / (b[1] - a[1]);
          const t1 = ((row + 1) * TILE_SIZE + padding - a[1]) / (b[1] - a[1]);
          const x0 = a[0] + (b[0] - a[0]) * Math.max(0, Math.min(1, t0));
          const x1 = a[0] + (b[0] - a[0]) * Math.max(0, Math.min(1, t1));
          first = Math.floor((Math.min(x0, x1) - padding) / TILE_SIZE);
          last = Math.floor((Math.max(x0, x1) + padding) / TILE_SIZE);
        }
        for (let col = first; col <= last; col++) {
          const key = col + "," + row;
          let bucket = scene.buckets.get(key);
          if (!bucket) {
            if (
              !ground ||
              row < 0 ||
              col < 0 ||
              row * TILE_SIZE >= (getBase().continental ? H : 800) ||
              col * TILE_SIZE >= (getBase().continental ? W : 1280)
            )
              continue;
            bucket = { ops: [] };
            scene.buckets.set(key, bucket);
          }
          bucket.ops.push({ type: "mask", feature });
          const tile = scene.cache.get(key);
          if (tile) tile.dirty = true;
        }
      }
    }
  }
  function drawMask(g, points, width) {
    g.save();
    g.globalCompositeOperation = "destination-out";
    g.strokeStyle = g.fillStyle = "#000";
    g.lineWidth = width;
    g.lineCap = g.lineJoin = "round";
    g.beginPath();
    g.arc(points[0][0], points[0][1], width / 2, 0, Math.PI * 2);
    g.fill();
    if (points.length > 1) {
      g.beginPath();
      g.moveTo(...points[0]);
      for (let i = 1; i < points.length; i++) g.lineTo(...points[i]);
      g.stroke();
    }
    g.restore();
  }
  function paintSceneTile(g, tileX, tileY, bucket, ground, start, deadline) {
    g.save();
    g.scale(g.canvas.width / TILE_SIZE, g.canvas.height / TILE_SIZE);
    g.translate(-tileX, -tileY);
    if (!start && ground) {
      const gw = getBase().continental ? W : 1280,
        gh = getBase().continental ? H : 800;
      const w = Math.min(TILE_SIZE, gw - tileX),
        h = Math.min(TILE_SIZE, gh - tileY);
      if (tileX >= 0 && tileY >= 0 && w > 0 && h > 0)
        g.drawImage(
          ground,
          (tileX * ground.width) / gw,
          (tileY * ground.height) / gh,
          (w * ground.width) / gw,
          (h * ground.height) / gh,
          tileX,
          tileY,
          w,
          h
        );
    }
    const ops = bucket?.ops || [];
    let i = start;
    for (; i < ops.length; i++) {
      if (i > start && i % 32 === 0 && performance.now() >= deadline) break;
      const { type, feature } = ops[i];
      if (type === "marks" && (feature.ribbon === "road" || feature.ribbon === "river")) {
        const batch = [feature];
        while (batch.length < 32) {
          const next = ops[i + 1]?.feature;
          if (next?.a !== batch.at(-1).b || next.ribbon !== feature.ribbon || next.style !== feature.style) break;
          batch.push(next);
          i++;
        }
        drawRouteBatch(g, batch);
        if (performance.now() >= deadline) {
          i++;
          break;
        }
        continue;
      }
      if (type === "marks" && feature.ribbon === "sand") {
        const batch = [feature];
        while (batch.length < 32 && ops[i + 1]?.feature.ribbon === "sand") batch.push(ops[++i].feature);
        drawSandBatch(g, batch);
        if (performance.now() >= deadline) {
          i++;
          break;
        }
        continue;
      }
      if (type === "marks") {
        drawMark(g, feature);
        continue;
      }
      if (type === "mask") {
        const points = [feature.a, feature.b];
        while (points.length < 65) {
          const next = ops[i + 1];
          if (next?.type !== "mask" || next.feature.width !== feature.width || next.feature.a !== points.at(-1))
            break;
          points.push(next.feature.b);
          i++;
        }
        drawMask(g, points, feature.width);
        if (performance.now() >= deadline) {
          i++;
          break;
        }
        continue;
      }
      const { x, y, r, color } = feature;
      if (color) renderDab(g, x, y, r, color);
      else drawMask(g, [[x, y]], r * 2);
    }
    g.restore();
    return i;
  }
  function restartTile(tile, side) {
    tile.previous ??= tile.count ? tile.layer : null;
    const layer = document.createElement("canvas");
    layer.width = layer.height = side;
    tile.layer = layer;
    tile.context = layer.getContext("2d");
    tile.count = 0;
    tile.dirty = true;
  }
  // Share the 4 MiB replay cache across tile sizes, including the fitted overview.
  function takeDetail(scene, key) {
    const detail = scene.detailTiles.get(key);
    if (detail) {
      scene.detailTiles.delete(key);
      scene.detailPixels -= detail.layer.width ** 2;
    }
    return detail;
  }
  function rememberDetail(scene, key, tile) {
    key += ":" + tile.layer.width;
    const old = scene.detailTiles.get(key);
    if (old && old.layer.width >= tile.layer.width && old.count === tile.count) return;
    if (old) takeDetail(scene, key);
    scene.detailTiles.set(key, { layer: tile.layer, count: tile.count });
    scene.detailPixels += tile.layer.width ** 2;
    while (scene.detailPixels > 1024 * 1024) {
      takeDetail(scene, scene.detailTiles.keys().next().value);
    }
  }
  function drawScene(g, scene, view, ground = null, deadline = Infinity) {
    if (!ground && !scene.buckets.size) return true;
    let painted = false;
    let complete = true;
    const cache = scene.cache;
    const matrix = g.getTransform(),
      scale = matrix.a;
    // Adjacent tiles share the same backing-pixel boundary at fractional zoom.
    const edgeX = x => (Math.round(x * scale + matrix.e) - matrix.e) / scale;
    const edgeY = y => (Math.round(y * matrix.d + matrix.f) - matrix.f) / matrix.d;
    const density = Math.min(1, Math.max(0.125, 2 ** Math.ceil(Math.log2(scale))));
    const side = Math.round(TILE_SIZE * density);
    const cacheLimit = Math.max(
      Math.ceil(MAX_CACHED_TILES / density ** 2),
      (Math.ceil(g.canvas.width / (scale * TILE_SIZE)) + 1) *
        (Math.ceil(g.canvas.height / (scale * TILE_SIZE)) + 1)
    );
    scene.cacheLimit = cacheLimit;
    if (!isZooming()) {
      while (cache.size > cacheLimit) {
        const oldest = cache.keys().next().value,
          tile = cache.get(oldest);
        if (tile.layer.width < side && !tile.dirty && !missingArtwork.has(tile.context))
          rememberDetail(scene, oldest, tile);
        cache.delete(oldest);
      }
    }
    for (
      let row = Math.floor(view.top / TILE_SIZE);
      row < Math.ceil((view.top + view.height) / TILE_SIZE);
      row++
    ) {
      for (
        let col = Math.floor(view.left / TILE_SIZE);
        col < Math.ceil((view.left + view.width) / TILE_SIZE);
        col++
      ) {
        const key = col + "," + row,
          bucket = scene.buckets.get(key);
        const x = col * TILE_SIZE,
          y = row * TILE_SIZE;
        if (!bucket) {
          // Blit adjacent ground-only tiles as a single strip.
          const start = col;
          const end = Math.ceil((view.left + view.width) / TILE_SIZE);
          while (col + 1 < end && !scene.buckets.has(col + 1 + "," + row)) col++;
          if (ground) {
            const gw = getBase().continental ? W : 1280,
              gh = getBase().continental ? H : 800;
            const startX = Math.max(0, x),
              span = (col - start + 1) * TILE_SIZE;
            const width = Math.min(x + span, gw) - startX,
              height = Math.min(TILE_SIZE, gh - y);
            if (y >= 0 && width > 0 && height > 0)
              g.drawImage(
                ground,
                (startX * ground.width) / gw,
                (y * ground.height) / gh,
                (width * ground.width) / gw,
                (height * ground.height) / gh,
                edgeX(startX),
                edgeY(y),
                edgeX(startX + width) - edgeX(startX),
                edgeY(y + height) - edgeY(y)
              );
          }
          continue;
        }
        if (painted && !cache.has(key) && performance.now() >= deadline) {
          complete = false;
          queueMapDraw();
          continue;
        }
        let tile = cache.get(key);
        if (tile) {
          cache.delete(key);
        } else if (!isOpening() && cache.size >= cacheLimit) {
          const oldest = cache.keys().next().value;
          tile = cache.get(oldest);
          cache.delete(oldest);
          if (tile.layer.width < side && !tile.dirty && !missingArtwork.has(tile.context)) {
            rememberDetail(scene, oldest, tile);
            tile = null;
          } else {
            tile.context.clearRect(0, 0, tile.layer.width, tile.layer.height);
            missingArtwork.delete(tile.context);
            tile.previous = null;
            tile.count = 0;
            tile.dirty = true;
          }
        }
        if (!tile) {
          const layer = document.createElement("canvas");
          layer.width = layer.height = side;
          tile = { layer, context: layer.getContext("2d"), dirty: true, count: 0 };
        }
        const detailKey = key + ":" + side,
          saved = scene.detailTiles.get(detailKey);
        if (
          saved &&
          saved.layer.width === side &&
          (tile.layer.width !== side || tile.dirty) &&
          saved.count === bucket.ops.length
        ) {
          takeDetail(scene, detailKey);
          tile.layer = saved.layer;
          tile.context = saved.layer.getContext("2d");
          tile.count = saved.count;
          tile.dirty = false;
          tile.previous = null;
        }
        if (tile.layer.width !== side && (!isZooming() || deadline === Infinity)) {
          if (!painted || performance.now() < deadline) {
            if (tile.layer.width > side && !tile.dirty && !missingArtwork.has(tile.context)) {
              // A finished higher-resolution tile already contains the full paint history.
              painted = true;
              const reduced = document.createElement("canvas");
              reduced.width = reduced.height = side;
              const context = reduced.getContext("2d");
              context.drawImage(tile.layer, 0, 0, side, side);
              rememberDetail(scene, key, tile);
              tile.layer = reduced;
              tile.context = context;
              tile.previous = null;
            } else {
              if (tile.layer.width < side && !tile.dirty && !missingArtwork.has(tile.context))
                rememberDetail(scene, key, tile);
              restartTile(tile, side);
            }
          } else {
            complete = false;
            queueMapDraw();
          }
        }
        if (tile.dirty) {
          if (!painted || performance.now() < deadline) {
            painted = true;
            tile.count = paintSceneTile(tile.context, x, y, bucket, ground, tile.count, deadline);
            tile.dirty = tile.count < (bucket?.ops.length || 0);
          }
          if (tile.dirty) {
            complete = false;
            queueMapDraw();
          }
        }
        cache.set(key, tile);
        if (!tile.dirty) tile.previous = null;
        g.drawImage(
          tile.previous || tile.layer,
          edgeX(x),
          edgeY(y),
          edgeX(x + TILE_SIZE) - edgeX(x),
          edgeY(y + TILE_SIZE) - edgeY(y)
        );
      }
    }
    return complete;
  }

  return {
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
  };
}
