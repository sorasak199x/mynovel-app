import test from "node:test";
import assert from "node:assert/strict";
import { graphLayout } from "../scripts/features/diagram-layout.js";

const cast = count => Array.from({ length: count }, (_, i) => ({ id: "p" + i }));
const link = (a, b) => ({ from: "p" + a, to: "p" + b });

function checkSpacing(layout, dx = 325, dy = 235) {
  const points = Object.values(layout);
  points.forEach((a, i) => {
    for (let j = 0; j < i; j++) {
      const b = points[j];
      assert.ok(Math.abs(a.x - b.x) >= dx || Math.abs(a.y - b.y) >= dy, "two cards too close");
    }
  });
}

test("saved percentage coordinates keep the 1080 × 700 frame, including off-canvas positions", () => {
  const people = [{ id: "constructor" }, { id: "__proto__" }, { id: "min" }];
  const positions = {
    constructor: { x: -25, y: 120 },
    ["__proto__"]: { x: 0, y: 0 },
    min: { x: 75, y: 50 },
  };
  const layout = graphLayout(people, { positions });
  assert.equal(Object.getPrototypeOf(layout), null);
  assert.deepEqual(layout.constructor, { x: -270, y: 840 });
  assert.deepEqual(layout.__proto__, { x: 0, y: 0 });
  assert.deepEqual(layout.min, { x: 810, y: 350 });
  assert.equal(Object.keys(graphLayout([], {})).length, 0);
});

test("small mixed-direction groups surround the most connected character", () => {
  for (let n = 4; n <= 9; n++) {
    const people = cast(n);
    const spokes = people.flatMap((_, i) => i === 2 ? [] : [i % 2 ? link(2, i) : link(i, 2)]);
    const layout = graphLayout(people, { edges: spokes });
    assert.deepEqual(layout.p2, { x: 540, y: 350 });
    assert.equal(Object.keys(layout).length, n);
    checkSpacing(layout);
  }
});

test("automatic positions avoid manual coordinates straddling adjacent slots", () => {
  const people = cast(4);
  const map = { positions: { p3: { x: 50, y: 50 }, p1: { x: 50, y: NaN } }, edges: [] };
  const before = structuredClone(map);
  const layout = graphLayout(people, map);
  assert.deepEqual(layout.p3, { x: 540, y: 350 });
  assert.equal(Object.keys(layout).length, people.length);
  checkSpacing(layout, 176, 124);
  assert.deepEqual(map, before);
  assert.deepEqual(graphLayout(people, map), layout);
});

test("cycles, duplicate and stale links, separate families and unlinked characters share a stable grid", () => {
  const people = cast(23);
  const edges = [link(1, 2), link(2, 3), link(3, 1), link(6, 7), link(8, 7), link(9, 7), link(11, 13)];
  const layout = graphLayout(people, { edges });
  const extra = [link(2, 1), link(1, 2), link(11, 50), link(22, 22)];
  assert.deepEqual(graphLayout(people, { edges: edges.concat(extra) }), layout);
  assert.equal(Object.keys(layout).length, people.length);
  checkSpacing(layout);
});

test("a long cyclic graph expands without recursive traversal or duplicate positions", () => {
  const people = cast(12000);
  const edges = people.map((_, i) => link(i, (i + 1) % people.length));
  const layout = graphLayout(people, { edges });
  const occupied = new Set(people.map(({ id }) => layout[id].x + "," + layout[id].y));
  assert.equal(occupied.size, people.length);
});
