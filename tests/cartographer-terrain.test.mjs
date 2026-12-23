import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { compileFunction } from "node:vm";

// Run the same standalone script the map worker falls back to in the browser.
const source = readFileSync(new URL("../scripts/maps/cartographer-terrain.js", import.meta.url), "utf8");
const generate = compileFunction(source + "\nreturn terrainGenerator;", ["document"])({});
const world = { preset: "continent", seed: 757, continental: true };

function pixel({ pixels, width }, x, y) {
  const offset = 4 * (y * width + x);
  return Array.from(pixels.subarray(offset, offset + 4));
}

test("saved worlds without a terrain version retain their original coastlines and scenery", () => {
  const map = generate(world);
  assert.deepEqual([map.width, map.height], [1920, 1200]);
  assert.deepEqual(pixel(map, 470, 300), [217, 198, 148, 255]);
  assert.deepEqual(pixel(map, 1024, 550), [0, 0, 0, 0]);
  assert.equal(map.marks.length, 3963);
  assert.equal(Math.round(map.marks[0].x), 687);
  assert.equal(Math.round(map.marks[0].y), 984);
  const small = generate({ ...world, continental: false });
  assert.deepEqual([small.width, small.height, small.marks.length], [640, 400, 668]);
});

test("new coasts cross former tile boundaries and keep scenery inside the world", () => {
  const map = generate({ ...world, terrainVersion: 2 });
  assert.deepEqual([map.width, map.height], [1920, 1200]);
  assert.deepEqual(pixel(map, 1024, 550), [181, 146, 88, 255]);
  assert.deepEqual(pixel(map, 100, 250), [96, 202, 191, 69]);
  assert.ok(map.marks.length > 0);
  assert.ok(map.marks.every(({ x, y }) => x >= 0 && x < 12800 && y >= 0 && y < 8000));
});
