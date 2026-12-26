import { test } from "node:test";
import assert from "node:assert/strict";
import { createRain, createRainCycle, rainCount, rainLevel, rainMode, terminalSpeed } from "../scripts/ui/rainfall.js";

test("rain density follows the workspace, respects the slider and caps large displays", () => {
  const total = rainCount(900, 650, 100);
  assert.ok(rainCount(390, 670, 100) < total);
  assert.equal(rainCount(900, 650, 200), total * 2);
  assert.equal(rainCount(900, 650, 25), Math.round(total / 4));
  assert.equal(rainCount(7680, 4320, 200), 1280);
});

test("fixed levels differ in density, drop size and speed, defaulting to steady", () => {
  assert.equal(rainMode(undefined), "steady");
  assert.equal(rainMode("invalid"), "steady");
  assert.equal(rainMode("auto"), "auto");
  assert.ok(terminalSpeed(.55) < terminalSpeed(3.4));
  let previous;
  for (const mode of ["drizzle", "steady", "heavy"]) {
    const level = rainLevel(mode);
    const rain = createRain(0);
    rain.advance(0, 1.5, rainCount(1280, 720, 100, level), level);
    if (previous) {
      assert.ok(rain.drops.length > previous.length);
      for (let i = 0; i < previous.length; i++) {
        assert.ok(rain.drops[i].mm > previous[i].mm);
        assert.ok(rain.drops[i].vy > previous[i].vy);
      }
    }
    previous = rain.drops;
  }
});

test("automatic showers hold for 2–5 minutes, ease over 15 seconds and avoid repeats", () => {
  const cycle = createRainCycle(() => 0);
  assert.equal(cycle(0), 0);
  assert.equal(cycle(120), 0);
  assert.ok(cycle(1) < 1 / 15);
  assert.equal(cycle(6.5), .5);
  assert.equal(cycle(7.5), 1);
  assert.equal(cycle(120), 1);
  assert.equal(cycle(15), 2);
  const long = createRainCycle(() => .9999);
  assert.equal(long(299), 2);
  assert.ok(long(2) < 2);
  assert.equal(long(15), 1);
});

test("changing density keeps existing drops moving and recycles them below the frame", () => {
  const rain = createRain(0);
  rain.advance(0, 1.5, 45, 1);
  const d = rain.drops[0];
  d.y = .92;
  const previousY = d.y;
  rain.advance(.01, 1.5, 60, 1.2);
  assert.equal(rain.drops[0], d);
  assert.ok(d.y > previousY);
  d.y = 1 + 2 * d.exposure * d.vy;
  rain.advance(.01, 1.5, 40, .6);
  assert.ok(d.y < .05);
  assert.equal(rain.drops.length, 40);
});

test("zero randomness reproduces the drops, higher settings vary with seed", () => {
  const scene = (randomness, seed) => {
    const rain = createRain(randomness, seed);
    rain.advance(2, 1.4, 50, 1);
    return rain.drops;
  };
  assert.deepEqual(scene(0, .1), scene(0, .9));
  assert.notDeepEqual(scene(100, .1), scene(100, .9));
});

test("heavy rain stays bounded after frame delays and orientation changes", () => {
  const rain = createRain(100, .37);
  for (let i = 0; i < 180; i++) {
    rain.advance(i % 5 ? 1 / 60 : .2, i < 90 ? .48 : 2.1, 260, 2);
    assert.equal(rain.drops.length, 260);
    assert.ok(rain.drops.every(d =>
      d.x >= 0 && d.x < 1 && d.y >= 0 && d.y <= 1 + d.vy * d.exposure * 2));
  }
});
