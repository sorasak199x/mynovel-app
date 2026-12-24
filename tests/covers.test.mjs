import assert from "node:assert/strict";
import test from "node:test";
import { fakeFirebase, installBrowser } from "./storage-fixtures.cjs";
import * as session from "../scripts/app/session.js";
import { LibraryStore } from "../scripts/data/library-store.js";
import { coverIndex, coverPresets, isCoverPhoto } from "../scripts/data/covers.js";
import { makeNovel, normalizeNovel, summarizeProject } from "../scripts/data/models.js";

test("covers fall back in shelf order until the user makes a choice", () => {
  assert.equal(coverPresets.length, 6);
  for (const [index, { id }] of coverPresets.entries()) {
    assert.equal(coverIndex(undefined, index + 6), index);
    assert.equal(coverIndex(id, index + 1), index);
    assert.equal(summarizeProject(normalizeNovel({ id: "n", cover: id })).cover, id);
  }
  assert.equal(isCoverPhoto("https://example.invalid/photo.jpg"), false);
  assert.equal(isCoverPhoto("data:image/svg+xml;base64,ABCD"), false);
  assert.equal(isCoverPhoto("data:image/jpeg;base64,/9j/" + "a".repeat(330000)), false);
});

test("a cover has its own record, survives reload and backup, and is retired when replaced", async () => {
  installBrowser();
  const { records, reads, uploads, api } = fakeFirebase();
  const user = { uid: "covers" };
  session.setDatabase(api, {});
  session.setAuthenticatedUser(user);
  const store = new LibraryStore(user, { setStatus() {}, onApply() {} });
  session.setLibraryStore(store);
  const library = session.workspace;
  library.projects = [makeNovel("ดาว"), makeNovel("ทะเล")];
  const start = structuredClone(store.pack());
  await store.uploadAll(store.pending);
  records.set(store.index, structuredClone(start));
  store.base = start;
  store.pending.clear();
  store.values.clear();
  library.projects = [];
  store.apply(start);
  uploads.clear();

  const photo = "data:image/jpeg;base64,/9j/" + "A".repeat(106000);
  library.projects[0].cover = photo;
  library.projects[1].cover = "moon";
  const packed = store.pack();
  const first = packed.projects[0];
  assert.deepEqual(store.pack(), packed, "unrelated edits reuse the image record");
  assert.equal(packed.projects[1].cover, "moon");
  assert.doesNotMatch(JSON.stringify(packed), /data:image/);
  assert.deepEqual(first.parts, start.projects[0].parts);
  const key = first.cover.slice("image:".length);
  assert.ok(store.references(packed).has(key));
  await store.commit();
  const path = store.root + "/records/" + key;
  assert.deepEqual([...uploads], [path]);
  assert.equal(records.get(path).length, 2);
  library.projects = [];
  store.values.clear();
  store.apply(store.base);
  assert.deepEqual(reads, [], "opening the catalog does not read all photos");
  const [book, other] = library.projects;
  assert.equal(other.cover, "moon");
  assert.equal(store.coverRef(book), key);
  await store.hydrate(book, ["overview"]);
  book.tagline = "ใหม่";
  await store.commit();
  assert.equal(store.base.projects[0].cover, first.cover);
  assert.ok(!reads.includes(path));
  const exported = await store.full(book);
  assert.equal(exported.cover, photo);
  assert.equal(normalizeNovel(exported).cover, photo);
  store.release(book);
  assert.equal(store.coverRef(library.projects[0]), key);
  library.projects[0].cover = "tide";
  await store.commit();
  assert.equal(store.base.projects[0].cover, "tide");
  assert.equal(records.has(path), false);
  assert.equal((await store.full(library.projects[0])).cover, "tide");
});
