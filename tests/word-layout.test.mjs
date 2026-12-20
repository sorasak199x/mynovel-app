import { test } from "node:test";
import assert from "node:assert/strict";
import {
  chapterWordLayoutPending, chapterWordPaginateBlocks, chapterWordReflowPages,
} from "../scripts/features/word/pagination.js";
import { chapterWordPaginationTextChunks, segmentWordRuns } from "../scripts/features/word/segments.js";

// Synthetic line boxes with deterministic pixel heights. The production
// pagination code still chooses the splits, moves the runs and schedules work.
const selection = { rangeCount: 0 };
globalThis.Node = { TEXT_NODE: 3 };
globalThis.window = { getSelection: () => selection, matchMedia: () => ({ matches: false }) };
globalThis.getComputedStyle = () => ({ borderBottomWidth: "0", paddingBottom: "0" });
globalThis.document = {
  createRange: () => ({
    setStartBefore(node) { this.first = node; },
    setEnd(parent) { this.parent = parent; },
    extractContents() {
      const children = this.parent.children;
      return children.slice(children.indexOf(this.first));
    },
  }),
};

class Box {
  constructor(tagName, size = 0) {
    this.tagName = tagName;
    this.size = size;
    this.children = [];
    this.dataset = {};
    this.classes = new Set();
    this.classList = {
      contains: name => this.classes.has(name),
      add: name => this.classes.add(name),
      toggle: (name, flag) => flag ? this.classes.add(name) : this.classes.delete(name),
    };
  }
  get childNodes() { return this.children; }
  get firstChild() { return this.children[0]; }
  get firstElementChild() { return this.firstChild; }
  get lastElementChild() { return this.children.at(-1); }
  get previousElementSibling() {
    const siblings = this.parentElement.children;
    return siblings[siblings.indexOf(this) - 1];
  }
  get nextElementSibling() {
    const siblings = this.parentElement.children;
    return siblings[siblings.indexOf(this) + 1];
  }
  get height() { return this.size || this.children.reduce((n, child) => n + child.height, 0); }
  get top() {
    if (this.tagName === "page") return 0;
    const previous = this.previousElementSibling;
    return previous ? previous.top + previous.height : this.parentElement.top;
  }
  getBoundingClientRect() {
    if (this.tagName === "page") this.measured = true;
    return { top: this.top, height: this.height, bottom: this.top + this.height };
  }
  getClientRects() { return this.tagName === "root" ? [{}] : [this.getBoundingClientRect()]; }
  matches() { return this.tagName === "p"; }
  querySelectorAll() { return this.children; }
  closest() { return this.tagName === "page" ? this : this.parentElement?.closest(); }
  contains(node) { return node === this || this.children.some(child => child.contains(node)); }
  cloneNode() {
    const clone = new Box(this.tagName, this.size);
    clone.dataset = { ...this.dataset };
    clone.classes = new Set(this.classes);
    return clone;
  }
  remove() {
    if (!this.parentElement) return;
    if (this.contains(selection.anchorNode)) {
      selection.anchorNode = selection.focusNode = this.parentElement;
      selection.anchorOffset = selection.focusOffset = 0;
    }
    const siblings = this.parentElement.children;
    siblings.splice(siblings.indexOf(this), 1);
    this.parentElement = null;
  }
  insert(child, index) {
    child.remove();
    child.parentElement = this;
    this.children.splice(index, 0, child);
  }
  append(value) {
    const children = Array.isArray(value) ? value : [value];
    for (const child of children) this.insert(child, this.children.length);
  }
  prepend(child) { this.insert(child, 0); }
  after(child) { this.parentElement.insert(child, this.parentElement.children.indexOf(this) + 1); }
}

function fixture(t, paragraphs, { budget = false } = {}) {
  const root = new Box("root");
  root.isConnected = true;
  root.append(new Box("page", 100));
  const blocks = paragraphs.map(lines => {
    const block = new Box("p");
    block.append(lines.map(height => new Box("run", height)));
    return block;
  });
  const runs = blocks.flatMap(p => p.children);
  const state = { page: root };
  [...chapterWordPaginateBlocks(state, blocks)];
  root.children.forEach(page => { page.measured = false; });
  selection.rangeCount = 0;
  let clock = 0;
  t.mock.method(performance, "now", () => budget ? clock += 10 : 0);
  const frames = new Map();
  let frameNumber = 0;
  globalThis.requestAnimationFrame = callback => {
    frames.set(++frameNumber, callback);
    return frameNumber;
  };
  globalThis.cancelAnimationFrame = id => frames.delete(id);
  const flush = () => {
    let attempts = 0;
    while (frames.size) {
      if (++attempts > 1000) throw Error("layout did not settle");
      const [id, callback] = frames.entries().next().value;
      frames.delete(id);
      callback();
    }
    assert.equal(chapterWordLayoutPending(state), false);
  };
  const verify = () => {
    flush();
    const all = root.children.flatMap(p => p.children.flatMap(block => block.children));
    assert.equal(all.length, runs.length);
    all.forEach((item, index) => assert.equal(item, runs[index], "same run in original order"));
    for (const page of root.children) {
      assert(page.children.length > 0);
      assert(page.lastElementChild.getBoundingClientRect().bottom <= 101);
    }
  };
  return { state, root, runs, flush, verify };
}

test("deleting on a stable page does not measure or rebuild the tail of 500 pages", t => {
  const { state, root, runs, verify } = fixture(t, Array.from({ length: 2000 }, () => [25]));
  const untouched = root.children.slice(1).map(page => page.children.slice());
  runs[0].size = 23;
  chapterWordReflowPages(state, runs[0], true);
  assert.equal(root.children.length, 500);
  assert.equal(root.children.filter(p => p.measured).length, 1);
  untouched.forEach((blocks, i) => blocks.forEach((b, j) => assert.equal(b, root.children[i + 1].children[j])));
  verify();
});

test("expansion and undo cascade across pages without losing text or a cursor in a moved run", t => {
  const { state, root, runs, verify } = fixture(t, Array.from({ length: 40 }, () => [25]), { budget: true });
  const caret = new Box("text");
  caret.nodeType = 3;
  caret.length = 8;
  runs[3].append(caret);
  Object.assign(selection, {
    rangeCount: 1, anchorNode: caret, focusNode: caret, anchorOffset: 3, focusOffset: 3,
    getRangeAt: () => ({ cloneRange: () => ({}) }),
    setBaseAndExtent(a, x, f, y) {
      Object.assign(this, { anchorNode: a, anchorOffset: x, focusNode: f, focusOffset: y });
    },
  });
  runs[0].size = 50;
  chapterWordReflowPages(state, runs[0], false);
  assert.equal(chapterWordLayoutPending(state), true);
  assert.equal(selection.anchorNode, caret);
  assert.equal(selection.anchorOffset, 3);
  // A second edit should not drop earlier queued work.
  runs[32].size = 24;
  chapterWordReflowPages(state, runs[32], true);
  verify();
  assert.equal(root.children.length, 11);
  runs[0].size = 25;
  chapterWordReflowPages(state, runs[0], true);
  verify();
  assert.equal(root.children.length, 10);
  assert.equal(selection.anchorNode, caret);
  assert.equal(selection.anchorOffset, 3);
});

test("paragraphs spanning pages split, rejoin and keep a continuous logical ID", t => {
  const { state, root, runs, verify } = fixture(t, [Array(14).fill(20), [20], [20], [20]]);
  assert.equal(root.children.length, 4);
  runs[1].size = 60;
  chapterWordReflowPages(state, runs[1]);
  verify();
  assert.equal(root.firstChild.firstChild.children.length, 3);
  for (let i = 0; i < 14; i++) runs[i].size = 6;
  chapterWordReflowPages(state, null, true);
  verify();
  assert.equal(root.firstChild.firstChild.children.length, 14);
  assert.equal(root.firstChild.firstChild.dataset.docxLayoutParagraphId, undefined);
  assert.equal(root.children.length, 2);
});

test("a replacement document cancels pending frames and auto-height mobile pages remain separate", t => {
  const { state, root, runs, flush } = fixture(t, Array.from({ length: 16 }, () => [25]), { budget: true });
  runs[0].size = 50;
  chapterWordReflowPages(state, runs[0]);
  assert.equal(chapterWordLayoutPending(state), true);
  state.page = new Box("root");
  flush();
  assert.equal(root.children[1].measured, false);
  state.page = root;
  root.closest = () => ({});
  t.mock.method(window, "matchMedia", () => ({ matches: true }));
  chapterWordReflowPages(state, runs[0], true);
  flush();
  assert.equal(root.children[1].measured, false);
});

test("worker segmentation deduplicates long runs and falls back safely on failure", async t => {
  const text = "เมื่อดวงอาทิตย์ลับขอบฟ้า 🌳 ".repeat(1500);
  const expected = chapterWordPaginationTextChunks(text);
  let terminated = 0;
  globalThis.Worker = class {
    postMessage(texts) {
      assert.deepEqual(texts, [text]);
      this.onmessage({ data: [expected] });
    }
    terminate() { terminated++; }
  };
  t.after(() => { delete globalThis.Worker; });
  const chunks = await segmentWordRuns([text, "short", text], () => true);
  assert.equal(chunks.get(text).join(""), text);
  await assert.rejects(segmentWordRuns([text], () => false), { name: "AbortError" });
  globalThis.Worker.prototype.postMessage = function () { this.onmessageerror(); };
  assert.equal((await segmentWordRuns([text], () => true)).size, 0);
  assert.equal(terminated, 3);
});

test("rapid edits on different pages keep each paragraph in order through IME completion", t => {
  const { state, root, runs, verify } = fixture(
    t, Array.from({ length: 40 }, (_, i) => Array(2 + i % 12).fill(20)), { budget: true }
  );
  runs[0].size = 45;
  chapterWordReflowPages(state, runs[0], false);
  state.composing = true;
  chapterWordReflowPages(state, runs[1], true);
  assert.equal(chapterWordLayoutPending(state), true);
  state.composing = false;
  chapterWordReflowPages(state, runs[1], true);
  verify();
  for (let i = 0; i < 72; i++) {
    const run = runs[(i * 113) % runs.length];
    run.size = 8 + i * 23 % 60;
    chapterWordReflowPages(state, run, run.size < 20);
    if (i % 6 === 5) verify();
  }
  const blocks = root.children.flatMap(page => page.children);
  assert.equal(blocks.filter(block => !block.classes.has("chapter-word-page-fragment-continuation")).length, 40);
});
