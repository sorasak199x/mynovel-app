import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { fakeFirebase, installBrowser } from "./storage-fixtures.cjs";
import * as session from "../scripts/app/session.js";
import { firebaseSafeKey } from "../scripts/data/keys.js";
import { LibraryStore } from "../scripts/data/library-store.js";
import { createHistoryList, HISTORY_PAGE_SIZE } from "../scripts/features/advisor/history.js";

let created = 0;

// Count actual row construction and movement without needing a browser for
// the large-history checks.
class Element {
  constructor() {
    created++;
    this.dataset = {};
    this.children = [];
    this.attributes = new Map();
    this.textContent = "";
  }
  setAttribute(key, value) { this.attributes.set(key, value); }
  addEventListener() {}
  append(...items) { items.forEach(item => this.insertBefore(item, null)); }
  prepend(item) { this.insertBefore(item, this.children[0]); }
  insertBefore(item, anchor) {
    item.remove();
    item.parent = this;
    this.children.splice(anchor ? this.children.indexOf(anchor) : this.children.length, 0, item);
  }
  remove() {
    if (!this.parent) return;
    this.parent.children.splice(this.parent.children.indexOf(this), 1);
    this.parent = null;
  }
  get lastChild() { return this.children.at(-1); }
  replaceChildren() { while (this.lastChild) this.lastChild.remove(); }
  querySelector() { return this.children[0]?.children[0]; }
  focus() { this.focused = true; }
}

globalThis.document = { createElement: () => new Element(), createElementNS: () => new Element() };
const conversations = count => ({
  activeChatId: "c0",
  chats: Array.from({ length: count }, (_, index) => ({
    id: "c" + index,
    title: "เรื่อง " + index,
    pinned: false,
    updatedAt: index + 1,
    messages: [{ role: "user", content: "ข้อความ " + index }],
  })),
});
const visible = target => target.children.map(row => row.children[0]?.dataset.assistantChatOpen).filter(Boolean);

test("200 matching chats render one page, reuse rows on search, and release all rows on reset", () => {
  const target = new Element();
  const list = createHistoryList(target);
  const state = conversations(200);
  const before = created;
  list.render(state, "เรื่อง", false);
  assert.equal(visible(target).length, HISTORY_PAGE_SIZE);
  assert.equal(visible(target)[0], "c199");
  assert.equal(target.lastChild.children[1].textContent, "1 / 9");
  assert(created - before <= 5 * HISTORY_PAGE_SIZE + 4);
  const first = target.children[0];
  const allocated = created;
  for (const query of ["ข้อ", "ข้อความ", "ข้อความ 1", "เรื่อง 1"]) list.render(state, query, false);
  assert.equal(created, allocated);
  assert.equal(target.children[0], first);
  list.reset();
  assert.equal(target.children.length, 0);
  list.render(state, "", false);
  assert.notEqual(target.children[0], first);
});

test("paging visits every chat in order, clamps after a deletion and resets on a new search", () => {
  const target = new Element();
  const list = createHistoryList(target, true);
  const state = conversations(HISTORY_PAGE_SIZE * 2 + 1);
  const seen = [];
  for (let page = 0; page < 3; page++) {
    list.render(state, "", false, page);
    seen.push(...visible(target));
    assert(target.children[0].children[0].focused);
    assert.equal(target.lastChild.children[0].disabled, page === 0);
    assert.equal(target.lastChild.children[2].disabled, page === 2);
  }
  assert.deepEqual(seen, state.chats.map(chat => chat.id).reverse());
  assert.equal(target.children[0].className, "assistant-mini-history-item active");
  state.chats.shift();
  list.render(state, "", false);
  assert.equal(target.lastChild.children[1].textContent, "2 / 2");
  list.render(state, "ข้อความ", false);
  assert.equal(target.lastChild.children[1].textContent, "1 / 2");
});

test("matches Thai and mixed-case text anywhere in a message, including older messages", () => {
  const target = new Element();
  const list = createHistoryList(target);
  const state = conversations(200);
  state.chats[7].messages.unshift({ content: "ก".repeat(10000) + "ฉาก ThunderStorm" });
  for (const query of ["ฉาก", "  THuNDer  ", "ฉาก thunderstorm"]) {
    list.render(state, query, false);
    assert.deepEqual(visible(target), ["c7"]);
  }
  list.render(state, "ไม่พบ", false);
  assert.equal(visible(target).length, 0);
  assert.match(target.children[0].textContent, /ไม่พบ/);
});

test("pinning, renaming and locking existing rows respects the most recent state", () => {
  const target = new Element();
  const list = createHistoryList(target);
  const state = conversations(10);
  list.render(state, "", false);
  const row = target.children.at(-1);
  Object.assign(state.chats[0], { pinned: true, title: "ชื่อใหม่" });
  list.render(state, "", true);
  assert.equal(target.children[0], row);
  assert.equal(row.children[0].attributes.get("aria-current"), "true");
  assert.equal(row.children[1].title, "ตัวเลือกแชท ชื่อใหม่");
  assert.equal(row.children[1].dataset.assistantChatMenu, "c0");
  assert(row.children.every(button => button.disabled));
  list.render(state, "", false);
  assert(row.children.every(button => !button.disabled));
  assert.equal(state.chats[0].id, "c0");
  assert.equal(state.chats[1].id, "c1");
});

test("only opening chat reads its history, and a late read cannot repaint another project", async t => {
  installBrowser();
  t.mock.method(globalThis, "fetch", async () => Response.json({ configured: true }));
  const controls = new Map();
  const get = selector => {
    if (!controls.has(selector)) {
      const classes = new Set();
      const el = Object.assign(new Element(), {
        id: selector.slice(1), style: { setProperty() {} }, value: "",
        dispatchEvent() {},
        classList: {
          toggle: (key, on) => on ? classes.add(key) : classes.delete(key),
          contains: key => classes.has(key),
        },
        matches: () => classes.has("active") && !classes.has("history-visible"),
      });
      controls.set(selector, el);
    }
    return controls.get(selector);
  };
  Object.assign(document, {
    querySelector: get, documentElement: get("html"), addEventListener() {},
    querySelectorAll: s => s.includes(".assistant-compose button") ? [get("#send")] : [],
  });
  Object.assign(window, { addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }) });
  const { syncAdvisorNavigation, openAdvisorPage, resetAdvisorSession } = await import("../scripts/features/advisor/index.js");
  const { api } = fakeFirebase();
  const user = { uid: "reader" };
  session.setAuthenticatedUser(user);
  session.setDatabase(api, {});
  const store = new LibraryStore(user, {});
  session.setLibraryStore(store);
  const a = { id: "a" };
  const b = { id: "b" };
  session.workspace.projects = [a, b];
  store.chatRefs = { [firebaseSafeKey("a")]: "historyA", [firebaseSafeKey("b")]: "historyB" };
  const pending = Promise.withResolvers();
  const reads = [];
  store.read = async key => {
    reads.push(key);
    if (key === "historyA") return pending.promise;
    return conversations(1);
  };
  const open = (project, page) => {
    session.setActiveProject(project);
    get("#assistant").classList.toggle("active", page === "assistant");
    syncAdvisorNavigation(page);
    if (page === "assistant") openAdvisorPage();
  };
  open(a, "overview");
  assert.deepEqual(reads, []);
  open(a, "assistant");
  open(a, "assistant");
  assert.deepEqual(reads, ["historyA"]);
  assert(get("#send").disabled);
  assert(!Object.hasOwn(session.workspace.assistantChats, "a"));
  get("#assistant-page-input").value = "unsent A";
  open(b, "assistant");
  await setImmediate();
  assert.deepEqual(reads, ["historyA", "historyB"]);
  assert.equal(get("#assistant-page-input").value, "");
  assert(!get("#send").disabled);
  assert.deepEqual(visible(get("#assistant-chat-history")), ["c0"]);
  assert.equal(get("#assistant-widget-history-list").children.length, 0);
  pending.resolve(conversations(200));
  await setImmediate();
  assert(!Object.hasOwn(session.workspace.assistantChats, "a"));
  assert.deepEqual(visible(get("#assistant-chat-history")), ["c0"]);
  open(a, "overview");
  assert.equal(get("#assistant-page-input").value, "unsent A");
  assert.equal(get("#assistant-chat-history").children.length, 0);
  resetAdvisorSession();
  open(a, "overview");
  assert.equal(get("#assistant-page-input").value, "");
});
