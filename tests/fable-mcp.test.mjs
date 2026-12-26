import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { transfer } from "../mcp/transfer.mjs";
import { makeNovel, projectSectionPayload } from "../scripts/data/models.js";
import { execute } from "../functions/_shared/fable-records.js";
import { deviceId } from "../functions/_shared/fable-access.js";
import { onRequest as access } from "../functions/api/mcp/access.js";
import { onRequest as novel } from "../functions/api/mcp/novel.js";

const endpoint = "https://mynovel-app.pages.dev";
const deviceSecret = "ab".repeat(32);
const device = await deviceId(deviceSecret);
const book = makeNovel("ทะเลยามค่ำ");
const project = book.id;
const timeline = book.treatment.timelines[0].id;
const uid = "some-user";
const prefix = "/users/" + uid + "/workspaceV3/";

function fixture(t, { redirectHost } = {}) {
  const kv = new Map();
  const env = {
    FIREBASE_API_KEY: "mock",
    DRIVE_TOKEN_ENCRYPTION_KEY: btoa("k".repeat(32)),
    DRIVE_TOKENS: {
      async get(key) { return kv.has(key) ? JSON.parse(kv.get(key)) : null; },
      async put(key, text) { kv.set(key, text); },
      async delete(key) { kv.delete(key); },
    },
  };
  const parts = { treatment: "t1", characters: "c1", worldbuilding: "w1", maps: "untouched" };
  const row = { id: project, parts, title: book.title, extra: { image: "keep" } };
  const state = { catalog: { version: 3, projects: [row, { id: "forbidden" }] }, records: {} };
  for (const k of ["treatment","characters","worldbuilding"]) {
    state.records[parts[k]] = [JSON.stringify(projectSectionPayload(book, k))];
  }
  const path = "catalog/projects/0";
  const payload = section => JSON.parse(state.records[state.catalog.projects[0].parts[section]].join(""));
  let beforeSave;
  const puts = [];
  async function db(key, body, expected) {
    const parts = key.split("/");
    const field = parts.pop();
    const parent = parts.reduce((x, prop) => x[prop], state);
    if (key === path && body && beforeSave) await beforeSave();
    const value = parent[field] ?? null;
    const tag = value == null ? "null_etag" : Buffer.from(JSON.stringify(value)).toString("base64");
    if (body === undefined) return { value: structuredClone(value), tag };
    assert.equal(expected, tag, "rejected stale ETag");
    puts.push(key);
    parent[field] = structuredClone(body);
  }
  const scope = { db, active: async () => {}, project, write: true };
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  globalThis.fetch = async (url, options) => {
    const address = new URL(url);
    if (address.hostname === "identitytoolkit.googleapis.com") return Response.json({ users: [{ localId: uid }] });
    // Match the Workers compatibility date in wrangler.toml. These two
    // requests must work without fetch_redirect_error and never follow 3xx.
    if (options.redirect === "error") throw new TypeError("Unsupported redirect mode");
    assert.equal(options.redirect, "manual");
    if (address.hostname === redirectHost) {
      return Response.redirect("https://example.invalid/other", 307);
    }
    if (address.hostname === "securetoken.googleapis.com") {
      const refresh = options.body.get("refresh_token");
      return Response.json({ id_token: "new-id", user_id: refresh === "renew" ? uid : "other", refresh_token: refresh });
    }
    assert.equal(address.hostname, "fable-novel-default-rtdb.firebaseio.com");
    assert(address.pathname.startsWith(prefix));
    assert(["login", "new-id"].includes(address.searchParams.get("auth")));
    const key = address.pathname.slice(prefix.length, -5);
    if (options.method === "GET") {
      const { value, tag } = await db(key);
      return Response.json(value, { headers: { ETag: tag } });
    }
    try {
      await db(key, JSON.parse(options.body), options.headers["If-Match"]);
      return Response.json({});
    } catch { return Response.json({}, { status: 412 }); }
  };
  const call = (handler, body, headers = {}) => handler({ env, request: new Request(endpoint + "/api/mcp", {
    method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body),
  }) });
  const web = body => call(access, body, { Origin: endpoint, Authorization: "Bearer login" });
  const mcp = body => call(novel, body, { Authorization: "Bearer " + deviceSecret });
  return { scope, db, state, puts, payload, web, mcp, call, kv, race: fn => { beforeSave = fn; } };
}

const connect = { action: "connect", project, write: false, device, refreshToken: "renew" };
const episode = { project, action: "create", type: "episode", revision: "t1", changes: { title: "ดวงดาว" } };

test("MCP file round trip through the authenticated endpoint, backup, shared storage and replay", async t => {
  const { web, mcp, state, puts, payload } = fixture(t);
  assert.equal((await web({ ...connect, write: true })).status, 200);
  const dir = await mkdtemp(join(tmpdir(), "fable-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const run = args => transfer({ project, ...args }, async body => {
    const res = await mcp(body);
    const result = await res.json();
    assert.equal(res.status, 200, result.error);
    return result;
  }, dir);
  const { path, fileId } = await run({ action: "export" });
  const read = async path => JSON.parse(await readFile(path, "utf8"));
  const doc = await read(path);
  const original = structuredClone(doc.data);
  const text = "ฝน🌧".repeat(35000);
  doc.data.episode.push({ id: "new-1", fields: { title: "หน้าฝน", details: text } });
  doc.data.event.push({ id: "new-2", parentId: timeline, fields: { title: "เช้า" } });
  doc.data.character.push({ id: "new-3", fields: { name: "ลิน" } });
  await writeFile(path, JSON.stringify(doc));
  const count = puts.length;
  const { review, valid } = await run({ action: "validate", fileId });
  assert.ok(valid && review);
  assert.equal(puts.length, count);
  const args = { action: "import", review, fileId };
  const failedBackup = await transfer({ ...args, project }, async body => {
    assert.equal(body.action, "export");
    // Simulate a disk error between reading the user's file and saving a backup.
    await rm(dir, { recursive: true });
    await writeFile(dir, "unavailable");
    return (await mcp(body)).json();
  }, dir);
  assert.ok(failedBackup.isError);
  assert.equal(puts.length, count);
  await rm(dir);
  await mkdir(dir);
  await writeFile(path, JSON.stringify(doc));
  const result = await run(args);
  assert.ok(result.changed);
  assert.deepEqual((await read(result.backupPath)).data, original);
  assert.equal(puts.length, count + 3);
  assert.equal(payload("treatment").treatment.episodes.at(-1).details, text);
  assert.equal(payload("treatment").treatment.timelines[0].events.at(-1).title, "เช้า");
  assert.equal(state.catalog.projects[0].parts.maps, "untouched");
  assert.equal(state.catalog.projects[0].characterCount, original.character.length + 1);
  assert.ok((await run(args)).isError);
  const replay = await run({ action: "validate", fileId });
  assert.equal(replay.count, 0);
  assert.equal((await run({ ...args, review: replay.review })).changed, false);
  assert.equal(puts.length, count + 3);
});

test("file operations enforce consent, review binding and all-or-nothing conflict checks", async t => {
  const { scope, puts, state } = fixture(t);
  const run = args => execute(scope, { project, ...args });
  await assert.rejects(run({ action: "export", sections: ["maps"] }), { status: 403 });
  await assert.rejects(run({ action: "export", project: "forbidden" }), { status: 403 });
  const { document } = await run({ action: "export" });
  document.data.timeline[0].fields.name = "ใหม่";
  document.data.character.push({ id: "new-a", fields: { name: "ปั้น" } });
  const { review } = await run({ action: "validate", document });
  const args = { project, action: "import", document, review };
  await assert.rejects(execute({ ...scope, write: false }, args), { status: 403 });
  document.data.timeline[0].fields.name = "ต่าง";
  await assert.rejects(run(args), { status: 409 });
  assert.equal(puts.length, 0);
  await run({ action: "update", type: "timeline", id: timeline, revision: "t1", changes: { name: "สด" } });
  const check = await run({ action: "validate", document });
  assert.equal(check.conflicts, 1);
  assert.equal(check.valid, false);
  await assert.rejects(run(args), { status: 409 });
  assert.equal(state.catalog.projects[0].parts.characters, "c1");
});

test("the signed-in status check can show the pairing form before a grant exists on Workers", async t => {
  const { web, puts, kv } = fixture(t);
  const response = await web({ action: "status" });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { connected: false });
  assert.deepEqual(puts, []);
  assert.equal(kv.size, 0);
});

for (const redirectHost of ["fable-novel-default-rtdb.firebaseio.com", "securetoken.googleapis.com"]) {
  test("MCP refuses redirects from " + redirectHost + " without granting access", async t => {
    const { web, puts, kv } = fixture(t, { redirectHost });
    const response = await web(connect);
    assert.equal(response.status, 502);
    assert.match((await response.json()).error, /เปลี่ยนเส้นทาง/);
    assert.deepEqual(puts, []);
    assert.equal(kv.size, 0);
  });
}

test("cloud grant works without a browser, has no Drive scope, rejects other accounts and revokes despite KV lag", async t => {
  const { call, web, mcp, kv, puts } = fixture(t);
  assert.equal((await call(access, connect)).status, 403);
  assert.equal((await web({ ...connect, refreshToken: "differentUser" })).status, 401);
  assert.equal((await mcp({ action: "status" })).status, 401);
  const grant = await (await web(connect)).json();
  assert(grant.connected);
  assert.equal(grant.refreshToken, undefined);
  assert.equal(kv.size, 1);
  const [[key, cipher]] = kv;
  assert(!cipher.includes("renew"));
  assert.equal((await call(novel, { action: "status" }, { Authorization: "Bearer " + device })).status, 401);
  assert.equal((await (await mcp({ action: "status" })).json()).title, book.title);
  assert.equal((await mcp({ action: "list", type: "character", project: "forbidden" })).status, 403);
  assert.equal((await mcp({ action: "list", type: "drive", project })).status, 400);
  assert.equal((await mcp(episode)).status, 403);
  assert.deepEqual(puts, ["codexAccess"]);
  assert.equal((await web({ action: "revoke", id: grant.id })).status, 200);
  kv.set(key, cipher);
  assert.equal((await mcp({ action: "status" })).status, 401);
  kv.set(key, JSON.stringify({ value: "AA==", iv: "AAAA" }));
  const failure = await mcp({ action: "status" });
  assert(failure.status >= 400 && !(await failure.text()).includes("renew"));
});

test("scope, revision, ETag and fresh authorization are required even when a backup record was uploaded", async t => {
  const { web, mcp, state, race, payload, scope, puts } = fixture(t);
  assert.equal((await web({ ...connect, write: true })).status, 200);
  assert.equal((await mcp({ ...episode, revision: "old" })).status, 409);
  assert.equal((await mcp({ ...episode, changes: { title: "x", id: "changed" } })).status, 400);
  assert.equal((await mcp({ ...episode, changes: { title: "x", constructor: "injected" } })).status, 400);
  assert.equal((await mcp({ ...episode, type: "__proto__" })).status, 400);
  assert.equal(puts.length, 1);
  race(() => { state.catalog.projects[0].extra.image = "other"; });
  assert.equal((await mcp(episode)).status, 409);
  assert.equal(state.catalog.projects[0].extra.image, "other");
  assert.equal(payload("treatment").treatment.episodes.length, 0);
  await assert.rejects(execute({ ...scope, active: async () => { throw Error("revoked"); } }, episode), /revoked/);
  assert.equal(payload("treatment").treatment.episodes.length, 0);
});

test("MCP creates and edits scoped text without dropping unrelated fields, links or Unicode data", async t => {
  const { web, mcp, payload, state } = fixture(t);
  await web({ ...connect, write: true });
  async function run(body) {
    const response = await mcp({ project, ...body });
    assert.equal(response.status, 200, await response.clone().text());
    return response.json();
  }
  const created = await run(episode);
  const long = "ก".repeat(11999) + "🌸" + "ไผ่".repeat(8300);
  const saved = await run({ action: "update", type: "episode", revision: created.revision, id: created.id,
    changes: { details: long, notes: long } });
  const read = { action: "read", type: "episode", id: created.id };
  assert.equal((await run(read)).fields, undefined);
  let text = "", offset = 0;
  do {
    const result = await run({ ...read, field: "details", offset, revision: saved.revision });
    assert(result.text.isWellFormed());
    text += result.text;
    offset = result.nextOffset;
  } while (offset !== null);
  assert.equal(text, long);
  assert.equal((await run({ action: "list", type: "episode", query: "ไผ่" })).total, 1);
  assert.equal(state.records[saved.revision].length, 2);
  assert(state.records[created.revision]);
  await run({ action: "create", type: "event", revision: saved.revision, parentId: timeline, changes: { title: "เวลา" } });
  assert.equal(payload("treatment").treatment.timelines[0].events[0].title, "เวลา");
  assert.equal(payload("treatment").treatment.episodes[0].title, "ดวงดาว");
  const c = await run({ action: "create", type: "character", revision: "c1", changes: { name: "บัว" } });
  await run({ action: "update", type: "character", revision: c.revision, id: c.id, changes: { details: "นักเขียน" } });
  assert.equal(state.catalog.projects[0].characterCount, 1);
  assert.equal(payload("characters").characterMaps.length, 1);
  const category = await run({ action: "create", type: "category", revision: "w1", changes: { title: "เมือง" } });
  const article = await run({ action: "create", type: "article", revision: category.revision,
    parentId: category.id, changes: { title: "ฝน" } });
  await run({ action: "update", type: "article", revision: article.revision, id: article.id, changes: { title: "หมอก" } });
  assert.deepEqual(payload("worldbuilding").worldbuilding.customSections[0].details[0].aliases, ["ฝน"]);
  assert.equal(state.catalog.projects[0].parts.maps, "untouched");
  assert.deepEqual(state.catalog.projects[1], { id: "forbidden" });
});
