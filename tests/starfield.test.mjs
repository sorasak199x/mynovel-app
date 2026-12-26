import test from "node:test";
import assert from "node:assert/strict";
import { createStars, starCount, starlight, meteorSource, meteorPose } from "../scripts/ui/starfield.js";

test("star count scales with area and respects the frequency and memory limits", () => {
  for (const [w, h] of [[320, 700], [1280, 800], [1920, 1080], [7680, 4320]]) {
    const n = starCount(w, h, 100);
    assert.equal(n, starCount(h, w, 100));
    assert.equal(2 * n, starCount(w, h, 200));
    assert.ok(starCount(w, h, 25) >= 180 && 2 * n <= 9600);
  }
});

test("fixed sky survives resizing while the variation slider changes the arrangement", () => {
  const small = createStars(720, 0, .02);
  assert.deepEqual(small, createStars(2700, 0, .9).slice(0, 720));
  assert.notDeepEqual(createStars(10, 100, .12), createStars(10, 100, .72));
  const glints = small.filter(s => s.glint);
  assert.ok(glints.length > 0 && glints.every(s => s.twinkle));
  assert.ok(small.filter(s => s.twinkle).length < small.length / 5);
  for (const star of small) {
    assert.ok(star.x >= 0 && star.x <= 1 && star.y >= 0 && star.y <= 1);
    assert.ok(starlight(star, 1) > 0 && starlight(star, 1) <= 1);
  }
  assert.notEqual(starlight(glints[0], 0), starlight(glints[0], 2));
});

test("meteor timing responds to density independently of path and brightness", () => {
  const normal = meteorSource(100, 0, .2), dense = meteorSource(200, 0, .5);
  let a = normal(), b = dense();
  assert.deepEqual(a, b);
  for (let i = 0; i < 24; i++) {
    const nextA = normal(), nextB = dense();
    assert.ok(Math.abs(nextA.start - a.start - 2 * (nextB.start - b.start)) < 1e-9);
    assert.deepEqual(nextA, { ...nextB, start: nextA.start });
    a = nextA; b = nextB;
  }
});

test("meteors stay in frame and the tail follows the head past burnout", () => {
  for (const frequency of [25, 100, 200]) {
    const spawn = meteorSource(frequency, 100, .47);
    let last = 0;
    for (let i = 0; i < 100; i++) {
      const m = spawn();
      const { start, duration, tail } = m;
      assert.ok(start > last);
      last = start;
      assert.ok(m.dy > 0 && m.y + m.dy < 1 && m.x + m.dx > 0 && m.x + m.dx < 1);
      assert.equal(meteorPose(m, start - .01), null);
      const mid = meteorPose(m, start + duration * .65);
      assert.ok(mid.brightness > 0 && mid.end >= 0 && mid.end < mid.head);
      const wake = meteorPose(m, start + duration + tail * .5);
      assert.ok(wake.head === 1 && wake.end < 1 && wake.brightness === 0);
      assert.ok(wake.trail > 0 && wake.trail < mid.trail);
      assert.equal(meteorPose(m, start + duration + tail + .01), null);
    }
  }
});
