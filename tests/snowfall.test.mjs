import test from "node:test";
import assert from "node:assert/strict";
import { createSnowfall } from "../scripts/ui/snowfall.js";

test("snow is reproducible at zero randomness and variation changes the field", () => {
  const a = createSnowfall(36, 0, .12), b = createSnowfall(36, 0, .8);
  for (let i = 0; i < 1500; i++) {
    a.advance(.04, 1.6);
    b.advance(.04, 1.6);
  }
  assert.deepEqual(a.flakes, b.flakes);
  assert.notDeepEqual(createSnowfall(9, 100, .1).flakes, createSnowfall(9, 100, .2).flakes);
});

function bands(field) {
  return [
    field.flakes.filter(f => f.z < 1.6),
    field.flakes.filter(f => f.z >= 1.6 && f.z <= 3.35),
    field.flakes.filter(f => f.z > 3.35),
  ];
}

test("mixed snow keeps sharp crystals and clusters in the middle distance", () => {
  for (const count of [9, 36, 72]) {
    for (const seed of [0, .12, .7, .99]) {
      const field = createSnowfall(count, 100, seed);
      const [near, middle, far] = bands(field);
      assert.equal(field.flakes.length, count);
      assert.ok(near.length && near.every(f => f.form === "soft"));
      assert.ok(middle.length && middle.every(f => ["crystal", "tuft"].includes(f.form)));
      assert.ok(far.length && far.every(f => f.form === "fine"));
    }
  }
  assert.equal(new Set(createSnowfall(36, 0).flakes.map(f => f.form)).size, 4);
});

test("near snow appears larger and moves faster, with independent lateral drift", () => {
  const field = createSnowfall(36, 0);
  const mean = (items, fn) => items.reduce((sum, f) => sum + fn(f), 0) / items.length;
  const groups = bands(field);
  for (let i = 0; i < 120; i++) field.advance(1/60, 1.6);
  const speed = f => f.vy * f.scale / f.z;
  for (let i = 1; i < groups.length; i++) {
    assert.ok(mean(groups[i-1], speed) > mean(groups[i], speed));
    assert.ok(mean(groups[i-1], f => f.size) > mean(groups[i], f => f.size));
  }
  assert.ok(new Set(field.flakes.map(f => f.vx.toFixed(3))).size > 12);
});

test("density extremes survive long runs at varied frame rates and orientations", () => {
  for (const count of [9, 72]) {
    const field = createSnowfall(count, 100, .69);
    for (let i = 0; i < 2500; i++) {
      field.advance(i % 2 ? .16 : 1/60, i < 1000 ? .4 : 2.2);
      assert.equal(field.flakes.length, count);
      for (const f of field.flakes) {
        assert.ok(f.x >= -.15 && f.x <= 1.15 && f.y >= -.15 && f.y <= 1.15);
        assert.ok(f.vy > 0 && f.scale > 0 && f.tilt > 0 && Number.isFinite(f.angle));
      }
    }
  }
});
