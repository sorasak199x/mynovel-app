import { $ } from "./dom.js";

let pendingDeleteAction = null;
let pendingChapterWordDiscardAction = null;
const deleteConfirmDialog = $("#delete-confirm-dialog");

export function requestDeleteConfirmation(message, action, title = "ยืนยันการลบ", confirmLabel = "ยืนยันการลบ") {
  pendingDeleteAction = action;
  $("#delete-confirm-title").textContent = title;
  $("#delete-confirm-message").textContent = message;
  $("#accept-delete-confirm").textContent = confirmLabel;
  deleteConfirmDialog.showModal();
}

const chapterWordDiscardDialog = $("#chapter-word-discard-dialog");

export function requestChapterWordDiscardConfirmation(action) {
  pendingChapterWordDiscardAction = action;
  chapterWordDiscardDialog.showModal();
}

function closeChapterWordDiscardConfirmation() {
  pendingChapterWordDiscardAction = null;
  if (chapterWordDiscardDialog.open) chapterWordDiscardDialog.close();
}

$("#close-chapter-word-discard").addEventListener("click", closeChapterWordDiscardConfirmation);

$("#keep-chapter-word-edits").addEventListener("click", closeChapterWordDiscardConfirmation);

chapterWordDiscardDialog.addEventListener("close", () => {
  pendingChapterWordDiscardAction = null;
});

$("#confirm-chapter-word-discard").addEventListener("click", () => {
  const action = pendingChapterWordDiscardAction;
  pendingChapterWordDiscardAction = null;
  chapterWordDiscardDialog.close();
  action?.();
});

function closeDeleteConfirmation() {
  pendingDeleteAction = null;
  if (deleteConfirmDialog.open) deleteConfirmDialog.close();
}

export function clearAccountConfirmations() {
  closeDeleteConfirmation();
  for (const id of [
    "character-dialog", "character-field-dialog", "delete-character-record-dialog", "edge-dialog",
    "diagram-dialog", "spelling-batch-dialog", "phrase-entry-dialog", "phrase-category-dialog",
  ]) {
    const dialog = $("#" + id);
    if (dialog?.open) dialog.close();
  }
  closeChapterWordDiscardConfirmation();
  $("#delete-confirm-message").textContent = "";
}

$("#close-delete-confirm").addEventListener("click", closeDeleteConfirmation);

$("#cancel-delete-confirm").addEventListener("click", closeDeleteConfirmation);

deleteConfirmDialog.addEventListener("close", () => {
  pendingDeleteAction = null;
});

$("#accept-delete-confirm").addEventListener("click", () => {
  const action = pendingDeleteAction;
  pendingDeleteAction = null;
  deleteConfirmDialog.close();
  action?.();
});
