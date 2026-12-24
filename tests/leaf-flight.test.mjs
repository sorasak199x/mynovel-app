import assert from "node:assert/strict";
import test from "node:test";
import { shapeFor } from "../scripts/ui/leaf-art.js";
import { createFlight } from "../scripts/ui/leaf-flight.js";

const state = f => f.leaves.map(p => [p.x, p.y, p.z, p.pitch, p.roll, p.yaw, p.generation]);

test("leaf flight has the same positions at different rendering rates", () => {
  const a = createFlight(12);
  const b = createFlight(12);
  for (let i = 0; i < 60; i++) a.advance(1 / 30, 2.4);
  for (let i = 0; i < 240; i++) b.advance(1 / 120, 2.4);
  assert.deepEqual(state(a), state(b));
});

test("a gust changes orientation as well as drift and its effects persist", () => {
  const normal = createFlight(12);
  const windy = createFlight(12);
  for (let i = 0; i < 270; i++) {
    const pulse = i > 90 && i < 180 ? Math.sin(Math.PI * (i - 90) / 90) ** 2 : 0;
    normal.advance(1 / 90, 2.4);
    windy.advance(1 / 90, 2.4, 1, pulse);
  }
  const changed = windy.leaves.filter((p, i) => {
    const q = normal.leaves[i];
    return p.generation === 1 && q.generation === 1 && Math.abs(p.x - q.x) > .01 &&
      Math.abs(p.roll - q.roll) + Math.abs(p.pitch - q.pitch) > .5;
  });
  assert.ok(changed.length >= 4);
  assert.ok(changed.some(p => p.dr * normal.leaves[p.id].dr < 0));
});

test("a single release includes flutter, roll, end-over-end rotation and yaw before respawning", () => {
  const flight = createFlight(12);
  const paths = flight.leaves.map(() => []);
  for (let step = 0; step < 8 * 30; ++step) {
    flight.advance(1 / 30, 2.4);
    for (const p of flight.leaves) if (p.generation === 1 && p.y < 1) paths[p.id].push({ ...p });
  }
  function span(path, key) {
    const values = path.map(p => p[key]);
    return Math.max(...values) - Math.min(...values);
  }
  assert.ok(paths.some(path => span(path, "pitch") > 2 * Math.PI));
  assert.ok(paths.some(path => span(path, "roll") > 2 * Math.PI));
  assert.ok(paths.some(path => span(path, "yaw") > 2 * Math.PI && span(path, "pitch") < Math.PI));
  assert.ok(paths.some(path => span(path, "roll") < Math.PI &&
    path.filter((p, i) => i && p.dr * path[i-1].dr < 0).length >= 3));
});

test("strong winds and narrow viewports keep coordinates finite over multiple releases", () => {
  const a = createFlight(24, 100, 731039);
  for (let i = 0; i < 1200; i++) {
    a.advance(.1, i < 600 ? .42 : 4.5, 1.6, i % 25 < 4 ? 1 : 0);
    assert.ok(state(a).every(row => row.every(Number.isFinite)));
  }
  assert.ok(a.leaves.every(p => p.generation > 2));
});

test("bamboo and cherry select the correct silhouettes at all densities", () => {
  for (const count of [6, 22, 44]) {
    const shapes = Array.from({ length: count }, (_, i) => shapeFor("sakura", i));
    const leaves = shapes.filter(shape => shape === "cherry").length;
    assert.ok(leaves >= 1 && leaves <= Math.ceil(count / 11));
    assert.equal(shapes.filter(shape => shape === "petal").length, count - leaves);
    for (let i = 0; i < count; i++) assert.equal(shapeFor("bamboo", i), "leaf");
  }
});
