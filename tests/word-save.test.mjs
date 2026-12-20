import assert from "node:assert/strict";
import test from "node:test";
import { nextAuthGeneration, setActiveProject, setAuthenticatedUser } from "../scripts/app/session.js";
import {
  beginChapterWordSave,
  captureWordProject,
  chapterWordSaveInProgress,
  wordSession,
} from "../scripts/features/word/session.js";

function openEditor(id = "file-a") {
  const file = { id, novelId: "novel", blob: new Blob(["original"]) };
  wordSession.fileId = id;
  wordSession.state = {
    file,
    blob: file.blob,
    isCurrentProject: captureWordProject(file.novelId),
    editing: true,
    dirty: true,
    saving: false,
    savingRevision: null,
    editRevision: 1,
    page: { text: "A" },
    xml: {},
    undoStack: ["A"],
    redoStack: [],
  };
  return wordSession.state;
}

test.beforeEach(() => {
  nextAuthGeneration();
  setAuthenticatedUser({ uid: "writer" });
  setActiveProject({ id: "novel" });
});

test("typing during a Word save preserves the live document and undo history until the next save", () => {
  const state = openEditor();
  const save = beginChapterWordSave(state);
  assert.equal(state.saving, true);
  assert.equal(state.savingRevision, state.editRevision);
  state.editRevision++;
  state.page.text = "AB";
  state.undoStack.push("AB");
  state.pendingEdit = { before: "AB" };
  const edited = { ...state };
  assert.equal(beginChapterWordSave(state), null);

  const snapshot = { ...save.file, blob: new Blob(["A"]) };
  assert.equal(save.apply(snapshot, { page: { text: "A" }, xml: {} }), false);
  save.finish();
  assert.equal(state.page, edited.page);
  assert.equal(state.xml, edited.xml);
  assert.equal(state.undoStack, edited.undoStack);
  assert.equal(state.pendingEdit, edited.pendingEdit);
  assert.equal(state.page.text, "AB");
  assert.equal(state.dirty, true);
  assert.equal(state.saving, false);
  assert.equal(state.file, snapshot);
  assert.equal(state.blob, snapshot.blob);

  const retry = beginChapterWordSave(state);
  assert.equal(save.isCurrent(), false);
  assert.equal(save.finish(), false);
  assert.equal(retry.isCurrent(), true);
  const rendered = { page: { text: "AB" }, xml: {} };
  assert.equal(retry.apply({ ...retry.file, blob: new Blob(["AB"]) }, rendered), true);
  retry.finish();
  assert.equal(state.page, rendered.page);
  assert.equal(state.dirty, false);
  assert.deepEqual(state.undoStack, []);
  assert.equal(beginChapterWordSave(state), null);
});

test("an unsuccessful save releases the button without marking the draft saved", () => {
  const state = openEditor();
  const before = { ...state };
  beginChapterWordSave(state).finish();
  assert.deepEqual(state, before);
  const retry = beginChapterWordSave(state);
  assert.ok(retry);
  retry.finish();
});

test("a conflict switches to the separate copy while keeping later typing editable", () => {
  const state = openEditor();
  const save = beginChapterWordSave(state);
  state.editRevision++;
  state.page.text = "AB";
  const copy = { ...state.file, id: "copy", blob: new Blob(["A"]) };
  assert.equal(save.apply(copy, {}), false);
  assert.equal(save.finish(), true);
  assert.equal(state.page.text, "AB");
  assert.equal(wordSession.fileId, "copy");
  const second = beginChapterWordSave(state);
  assert.equal(second.file.id, "copy");
  second.finish();
});

test("an old Word save cannot replace another editor or race a second save of the same file", () => {
  const first = openEditor();
  const save = beginChapterWordSave(first);
  const second = openEditor("file-b");
  const other = beginChapterWordSave(second);
  assert.ok(other);
  assert.equal(save.isCurrent(), false);
  other.finish();

  const reopened = openEditor();
  assert.equal(chapterWordSaveInProgress(first.file.id), true);
  assert.equal(beginChapterWordSave(reopened), null);
  assert.equal(save.apply({ ...save.file, blob: new Blob(["A"]) }, { page: {} }), false);
  save.finish();
  assert.equal(wordSession.state, reopened);
  assert.equal(reopened.dirty, true);
  assert.equal(chapterWordSaveInProgress(first.file.id), false);
});

test("switching projects or accounts invalidates Word callbacks even if file IDs match", () => {
  const state = openEditor();
  const save = beginChapterWordSave(state);
  setActiveProject({ id: "other" });
  assert.equal(save.isCurrent(), false);
  setActiveProject({ id: "novel" });
  setAuthenticatedUser({ uid: "someone-else" });
  assert.equal(save.isCurrent(), false);
  setAuthenticatedUser({ uid: "writer" });
  nextAuthGeneration();
  assert.equal(save.isCurrent(), false);
  const reopened = openEditor();
  const fresh = beginChapterWordSave(reopened);
  assert.ok(fresh);
  save.finish();
  assert.equal(chapterWordSaveInProgress(reopened.file.id), true);
  fresh.finish();
});
