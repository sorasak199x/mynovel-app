import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
  authGeneration, nextAuthGeneration, setActiveProject, setAuthenticatedUser, setCloudWorkspaceLoaded, setDatabase,
} from "../scripts/app/session.js";
import {
  deleteChapterWordArchiveFile, deleteChapterWordArchiveFilesForNovel,
  legacyWordFileCount, recoverLegacyWordFiles,
  listChapterWordArchiveFiles, loadChapterWordArchiveFile, saveChapterWordArchiveFile,
} from "../scripts/features/word/archive.js";
import {
  bindDriveConnection, syncActiveNovelFolder, chapterWordDriveReady, resetDriveAccess, restoreChapterWordDriveAccess,
} from "../scripts/features/word/drive.js";

// Exercise the production storage code and header index without opening a browser.
const stores = { files: new Map(), headers: new Map() };
globalThis.IDBKeyRange = { only: key => key };
function fakeCursor(rows, store, transaction) {
  const request = {};
  function advance() {
    const value = rows.shift();
    request.result = value && {
      value,
      primaryKey: value.id,
      continue: advance,
      delete: () => store.delete(value.id),
    };
    request.onsuccess();
  }
  queueMicrotask(() => {
    advance();
    transaction.oncomplete();
  });
  return request;
}

function requestFor(result, transaction) {
  const request = { result: structuredClone(result) };
  queueMicrotask(() => {
    request.onsuccess();
    transaction?.oncomplete?.();
  });
  return request;
}
globalThis.indexedDB = {
  open() {
    const request = {};
    queueMicrotask(() => {
      request.result = {
        transaction() {
          return {
            abort() { this.onabort(); },
            objectStore(name) {
              const store = stores[name];
              return {
                get: id => requestFor(store.get(id), this),
                put: row => store.set(row.id, structuredClone(row)),
                add(row) {
                  assert.ok(!store.has(row.id));
                  store.set(row.id, structuredClone(row));
                },
                delete: id => store.delete(id),
                index: key => ({
                  getAll: value => requestFor([...store.values()].filter(row => row[key] === value), this),
                  openCursor: value => fakeCursor([...store.values()].filter(row => row[key] === value), store, this),
                }),
              };
            },
          };
        },
      };
      request.onsuccess();
    });
    return request;
  },
};
globalThis.document = { querySelector: () => null };

const user = { uid: "author", getIdToken: async () => "fake" };
const load = () => loadChapterWordArchiveFile("n", "doc");
const save = saveChapterWordArchiveFile;
const rename = (file, name = "new.docx") => save({ ...file, name }, { uploadBlob: false });
function draft(text) {
  const blob = new Blob([text]);
  return { id: "doc", novelId: "n", name: "old.docx", createdAt: 1, type: "docx", size: blob.size, blob,
    driveFileId: "drive", updatedAt: 2 };
}

let remote, media, uploads, downloads, beforeDownload, beforeUpload, beforeSet, beforeInitiation, authorize;
let afterSet, driveMethod, renamed, trashCalls, trashConfirmed;
beforeEach(async t => {
  trashCalls = [];
  trashConfirmed = true;
  stores.files.clear();
  stores.headers.clear();
  remote = { ...draft("A"), driveFileId: "drive", updatedAt: 2 };
  delete remote.blob;
  media = new Blob(["A"]);
  uploads = downloads = 0;
  beforeDownload = beforeUpload = beforeSet = beforeInitiation = authorize = null;
  afterSet = driveMethod = renamed = null;
  setActiveProject(null);
  resetDriveAccess();
  setAuthenticatedUser(user);
  setCloudWorkspaceLoaded(true);
  setDatabase({
    ref: (_, path) => path,
    get: async path => {
      const snapshot = structuredClone(remote);
      return {
        exists: () => Boolean(snapshot),
        val: () => path.endsWith("/doc") ? snapshot : snapshot && { doc: snapshot },
      };
    },
    runTransaction: async (_, update, opts) => {
      assert.equal(opts.applyLocally, false);
      await beforeSet?.();
      const value = update(structuredClone(remote));
      if (value === undefined) return { committed: false };
      remote = value;
      await afterSet?.();
      return { committed: true, snapshot: { exists: () => Boolean(remote) } };
    },
  }, {});
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (url === "/api/drive/authorize") return authorize();
    if (url === "/api/drive/token") return Response.json({ accessToken: "fake", expiresIn: 60 });
    if (url.includes("alt=media")) {
      downloads++;
      const response = new Response(media);
      await beforeDownload?.();
      return response;
    }
    if (url.includes("uploadType=resumable")) {
      driveMethod = options.method;
      await beforeInitiation?.();
      return new Response("", { headers: { Location: "https://fake.invalid/upload" } });
    }
    if (url === "https://fake.invalid/upload") {
      uploads++;
      await beforeUpload?.();
      media = options.body;
      return Response.json({ id: driveMethod === "POST" ? "new-drive" : "drive" });
    }
    if (options.method === "PATCH" && JSON.parse(options.body).trashed) {
      trashCalls.push([url, options.method, JSON.parse(options.body)]);
      return Response.json({ id: "drive", trashed: trashConfirmed });
    }
    if (options.method === "PATCH") {
      renamed = JSON.parse(options.body).name;
      return Response.json({ id: "drive" });
    }
    if (url.includes("/files/drive?") || url.includes("/files/new-drive?"))
      return Response.json({ parents: ["folder"] });
    assert.match(url, /\/files\?q=/);
    return Response.json({ files: [{
      id: "folder", name: "นิยายไม่มีชื่อ", mimeType: "application/vnd.google-apps.folder",
      appProperties: { fableWordArchive: "1", fableWordNovelFolder: "1", fableNovelId: "n" },
    }] });
  });
  await restoreChapterWordDriveAccess(user, authGeneration, () => {});
  assert.ok(chapterWordDriveReady());
});

test("rename after an offline edit keeps the new content pending until it is actually uploaded", async () => {
  setCloudWorkspaceLoaded(false);
  await save(draft("AB"));
  setCloudWorkspaceLoaded(true);
  const result = await rename(await load());
  assert.equal(result.cloudSynced, false);
  assert.equal(remote.name, "new.docx");
  assert.equal(remote.size, 1);
  assert.equal(await media.text(), "A");
  const [header] = await listChapterWordArchiveFiles("n");
  assert.equal(header.name, "new.docx");
  assert.equal(header.size, 2);
  assert.equal(header.cloudSynced, false);
  assert.ok(header.hasBlob);
  assert.ok(!("blob" in header));
  const reopened = await load();
  assert.equal(reopened.cloudPendingSync, true);
  assert.equal(await reopened.blob.text(), "AB");
  assert.equal(downloads, 0);
  assert.equal(uploads, 0);
  assert.equal((await save(reopened)).cloudSynced, true);
  assert.equal(await media.text(), "AB");
  assert.equal(remote.size, 2);
  assert.equal(uploads, 1);
  assert.equal((await load()).cloudPendingSync, false);
  assert.equal(downloads, 0);
});

test("offline name changes on a clean cache never upload stale bytes over newer Drive content", async () => {
  const cached = await load();
  setCloudWorkspaceLoaded(false);
  await rename(cached);
  remote = { ...remote, size: 3, updatedAt: 3 };
  media = new Blob(["ABC"]);
  setCloudWorkspaceLoaded(true);
  assert.equal((await listChapterWordArchiveFiles("n"))[0].name, "new.docx");
  assert.equal((await save(await load())).cloudSynced, true);
  assert.equal(uploads, 0);
  assert.equal(remote.size, 3);
  assert.equal(remote.name, "new.docx");
  assert.equal(await (await load()).blob.text(), "ABC");
});

test("a stale rename cannot replace a different pending revision", async () => {
  const old = await load();
  stores.files.set("doc", { ...draft("ABC"), ownerUid: user.uid, cloudPendingSync: true });
  await assert.rejects(rename(old), /เปลี่ยนแปลง/);
  const current = await load();
  assert.equal(current.cloudPendingSync, true);
  assert.equal(await current.blob.text(), "ABC");
  await assert.rejects(save(old), /เปลี่ยนแปลง/);
  assert.equal(uploads, 0);
});

test("finishing a stale download returns and preserves a newer local edit", async () => {
  beforeDownload = async () => {
    setCloudWorkspaceLoaded(false);
    await save(draft("AB"));
    setCloudWorkspaceLoaded(true);
  };
  const opened = await load();
  assert.equal(await opened.blob.text(), "AB");
  assert.equal(opened.cloudPendingSync, true);
  assert.equal(stores.headers.get("doc").size, 2);
});

test("a slow upload cannot mark a later edit synced or overtake its upload", async () => {
  const firstStarted = Promise.withResolvers();
  const releaseFirst = Promise.withResolvers();
  beforeUpload = () => {
    firstStarted.resolve();
    return releaseFirst.promise;
  };
  const first = save(draft("AB"));
  await firstStarted.promise;
  const next = save(draft("ABC"));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(uploads, 1);
  assert.equal(await (await load()).blob.text(), "ABC");
  releaseFirst.resolve();
  assert.equal((await first).cloudSynced, false);
  assert.equal((await next).cloudSynced, true);
  assert.equal(await media.text(), "ABC");
  assert.equal(uploads, 2);
  assert.equal((await load()).cloudPendingSync, false);
});

test("a failed rename leaves the pending file available to reopen and retry", async () => {
  setCloudWorkspaceLoaded(false);
  await save(draft("AB"));
  setCloudWorkspaceLoaded(true);
  beforeSet = () => { throw new Error("offline"); };
  await assert.rejects(rename(await load()), /offline/);
  assert.equal((await listChapterWordArchiveFiles("n"))[0].name, "new.docx");
  assert.equal(await (await load()).blob.text(), "AB");
  assert.equal((await load()).cloudPendingSync, true);
});

test("switching accounts before the local transaction finishes blocks cloud writes", async () => {
  const saving = save(draft("AB"));
  nextAuthGeneration();
  setAuthenticatedUser({ ...user, uid: "another" });
  await assert.rejects(saving, /บัญชี/);
  assert.equal(uploads, 0);
  assert.equal(await media.text(), "A");
});

test("account ownership protects new local drafts during read, write, rename and deletion", async () => {
  setCloudWorkspaceLoaded(false);
  await save(draft("AB"));
  const stale = await load();
  nextAuthGeneration();
  setAuthenticatedUser({ ...user, uid: "other" });
  assert.deepEqual(await listChapterWordArchiveFiles("n"), []);
  await assert.rejects(load(), /ไม่พบไฟล์/);
  await assert.rejects(save(draft("X")), /บัญชีอื่น/);
  await assert.rejects(rename(stale), /บัญชีอื่น/);
  await deleteChapterWordArchiveFile("doc", "n");
  await save({ ...draft("X"), id: "other" });
  await deleteChapterWordArchiveFilesForNovel("n");
  assert.deepEqual([...stores.files.keys()], ["doc"]);
  assert.deepEqual([...stores.headers.keys()], ["doc"]);
  nextAuthGeneration();
  setAuthenticatedUser(user);
  assert.equal(await (await load()).blob.text(), "AB");
  await deleteChapterWordArchiveFile("doc", "n");
  assert.equal(stores.files.size, 0);
  assert.equal(stores.headers.size, 0);
});

test("two writers on the same baseline race at the transaction, only the winner may touch Drive", async () => {
  const opened = await load();
  const other = { ...remote, wordRevision: "another-device", size: 5 };
  beforeSet = () => {
    remote = other;
    media = new Blob(["other"]);
  };
  const saved = await save({ ...opened, blob: new Blob(["mine"]) }, { editor: true });
  assert.ok(saved.conflict);
  assert.notEqual(saved.file.id, "doc");
  assert.equal(await saved.file.blob.text(), "mine");
  assert.equal(saved.file.driveFileId, undefined);
  assert.equal(uploads, 0);
  assert.equal(remote, other);
  assert.equal((await listChapterWordArchiveFiles("n")).length, 2);
  assert.equal(await (await load()).blob.text(), "other");
});

test("an unsynced offline change cannot overwrite or rename a newer version on retry", async () => {
  const opened = await load();
  setCloudWorkspaceLoaded(false);
  const draft = await save({ ...opened, blob: new Blob(["offline"]) }, { editor: true });
  await rename(draft.file);
  const latest = await load();
  setCloudWorkspaceLoaded(true);
  remote = { ...remote, wordRevision: "remote" };
  const saved = await save(latest);
  assert.ok(saved.conflict);
  assert.equal(renamed, null);
  assert.equal(uploads, 0);
  assert.equal(await saved.file.blob.text(), "offline");
  assert.equal(remote.name, "old.docx");
});

test("an independent rename never overwrites a newer rename", async () => {
  const opened = await load();
  remote = { ...remote, name: "elsewhere.docx" };
  assert.ok((await rename(opened)).conflict);
  assert.equal(renamed, null);
  assert.equal(remote.name, "elsewhere.docx");
});

test("a stale tab can save its own local copy without replacing another tab's edits", async () => {
  const opened = await load();
  setCloudWorkspaceLoaded(false);
  await save({ ...opened, blob: new Blob(["first"]) }, { editor: true });
  const saved = await save({ ...opened, blob: new Blob(["second"]) }, { editor: true });
  assert.ok(saved.conflict);
  assert.equal(await saved.file.blob.text(), "second");
  assert.equal(await (await load()).blob.text(), "first");
});

test("lost acknowledgement is idempotent on retry", async () => {
  const opened = await load();
  afterSet = () => {
    if (!remote.wordWriting) throw Error("response lost");
  };
  await assert.rejects(save({ ...opened, blob: new Blob(["edited"]) }, { editor: true }), /response lost/);
  afterSet = null;
  const retry = await save(await load());
  assert.equal(retry.cloudSynced, true);
  assert.equal(uploads, 1);
  assert.equal(await (await load()).blob.text(), "edited");
});

test("a manually synced draft still open in the editor continues from its own acknowledged version", async () => {
  remote = null;
  setCloudWorkspaceLoaded(false);
  const { driveFileId, updatedAt, ...newFile } = draft("opening");
  const opened = (await save(newFile)).file;
  setCloudWorkspaceLoaded(true);
  assert.equal((await save(opened)).cloudSynced, true);
  assert.equal(remote.driveFileId, "new-drive");
  const next = await save({ ...opened, blob: new Blob(["second"]) }, { editor: true });
  assert.equal(next.cloudSynced, true);
  assert.equal(next.file.id, "doc");
  assert.equal(driveMethod, "PATCH");
});

test("an active reservation always preserves an independent copy", async () => {
  remote = { ...remote, wordWriting: "active", wordWritingAt: Date.now() };
  const opened = await load();
  const saved = await save({ ...opened, blob: new Blob(["new"]) }, { editor: true });
  assert.ok(saved.conflict);
  assert.equal(remote.wordWriting, "active");
  assert.equal(uploads, 0);
});

test("an abandoned reservation recovers by creating a distinct file only after reopening", async () => {
  const loadedBefore = await load();
  remote = { ...remote, wordWriting: "stuck", wordWritingAt: Date.now() - 16 * 60_000 };
  const edited = await save({ ...loadedBefore, blob: new Blob(["draft"]) }, { editor: true });
  assert.ok(edited.conflict);
  assert.equal(uploads, 0);
  const reopened = await load();
  const recovered = await save({ ...reopened, blob: new Blob(["recovered"]) }, { editor: true });
  assert.equal(recovered.cloudSynced, true);
  assert.equal(recovered.recovered, true);
  assert.equal(driveMethod, "POST");
  assert.equal(remote.driveFileId, "new-drive");
  assert.equal(remote.wordWriting, undefined);
  assert.equal(recovered.file.wordWriting, undefined);
});

test("legacy files are isolated until explicit recovery and keep their original content", async () => {
  setCloudWorkspaceLoaded(false);
  const legacy = { ...draft("legacy"), cloudPendingSync: true };
  const { blob, ...header } = legacy;
  stores.files.set(legacy.id, legacy);
  stores.headers.set(legacy.id, { ...header, hasBlob: true });
  assert.deepEqual(await listChapterWordArchiveFiles("n"), []);
  await assert.rejects(load(), /ไม่พบ/);
  await deleteChapterWordArchiveFilesForNovel("n");
  assert.equal(await legacyWordFileCount("n"), 1);
  assert.equal(await recoverLegacyWordFiles("n"), 1);
  assert.equal(await recoverLegacyWordFiles("n"), 0);
  const [copy] = await listChapterWordArchiveFiles("n");
  assert.notEqual(copy.id, "doc");
  assert.equal(copy.ownerUid, user.uid);
  assert.equal(copy.driveFileId, undefined);
  assert.equal(await (await loadChapterWordArchiveFile("n", copy.id)).blob.text(), "legacy");
  assert.equal(uploads, 0);
  setAuthenticatedUser({ uid: "other" });
  assert.deepEqual(await listChapterWordArchiveFiles("n"), []);
});

test("delete checks the displayed version and waits for a competing reservation", async () => {
  const [shown] = await listChapterWordArchiveFiles("n");
  remote = { ...remote, wordRevision: "changed-on-second-device" };
  await assert.rejects(deleteChapterWordArchiveFile("doc", "n", shown), /เปลี่ยนแปลง/);
  const [latest] = await listChapterWordArchiveFiles("n");
  beforeSet = () => {
    remote.wordWriting = "other-device";
  };
  await assert.rejects(deleteChapterWordArchiveFile("doc", "n", latest), /กำลังซิงก์/);
  await assert.rejects(deleteChapterWordArchiveFilesForNovel("n"), /กำลังซิงก์/);
  assert.equal(remote.wordWriting, "other-device");
});

test("a changed session prevents the second step of a resumable upload", async () => {
  beforeInitiation = () => nextAuthGeneration();
  await assert.rejects(save(draft("AB")), /บัญชี/);
  assert.equal(uploads, 0);
  assert.equal((await load()).cloudPendingSync, true);
});

for (const successful of [true, false]) {
  test(`late Drive consent ${successful ? "success" : "failure"} cannot replace a subsequent account's token`, async t => {
    let click;
    const button = {
      addEventListener: (_, fn) => { click = fn; },
      removeAttribute() {},
    };
    t.mock.method(document, "querySelector", selector => selector === "#chapter-word-connect-drive" ? button : null);
    globalThis.window = {
      FABLE_FIREBASE_CONFIG: { googleOAuthClientId: "fake" },
      google: { accounts: { oauth2: {
        initCodeClient: ({ callback }) => ({ requestCode: () => callback({ code: "fake" }) }),
      } } },
    };
    t.after(() => { delete globalThis.window; });
    const started = Promise.withResolvers();
    const delayed = Promise.withResolvers();
    authorize = () => {
      started.resolve();
      return delayed.promise;
    };
    bindDriveConnection(() => assert.fail("must not refresh the other account"));
    const pending = click({ currentTarget: button });
    await started.promise;
    nextAuthGeneration();
    resetDriveAccess();
    const other = { ...user, uid: "other" };
    setAuthenticatedUser(other);
    await restoreChapterWordDriveAccess(other, authGeneration, () => {});
    assert.ok(chapterWordDriveReady());
    if (successful) delayed.resolve(Response.json({ accessToken: "stale", expiresIn: 60 }));
    else delayed.reject(new Error("stale"));
    await pending;
    assert.ok(chapterWordDriveReady());
    assert.equal(button.disabled, false);
  });
}

test("a title change updates only the existing novel folder, without an upload", async () => {
  setActiveProject({ id: "n", title: "ชื่อใหม่" });
  await syncActiveNovelFolder();
  assert.equal(renamed, "ชื่อใหม่");
  assert.equal(uploads, 0);
  renamed = null;
  setActiveProject({ id: "another", title: "ชื่อใหม่" });
  await syncActiveNovelFolder();
  assert.equal(renamed, null);
  setActiveProject(null);
});

for (const wholeNovel of [false, true]) {
  test("trash Drive files on " + (wholeNovel ? "novel" : "manuscript") + " removal", async () => {
    if (wholeNovel) await deleteChapterWordArchiveFilesForNovel("n");
    else await deleteChapterWordArchiveFile("doc", "n");
    assert.deepEqual(trashCalls, [["https://www.googleapis.com/drive/v3/files/drive?fields=id,trashed", "PATCH", { trashed: true }]]);
    assert.equal(remote, null);
  });
}

test("unconfirmed trash restores the archive metadata", async () => {
  const original = structuredClone(remote);
  trashConfirmed = false;
  await assert.rejects(deleteChapterWordArchiveFile("doc", "n"), /ถังขยะ/);
  assert.deepEqual(remote, original);
});
