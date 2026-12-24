import { authGeneration, authenticatedUser, data } from "../../app/session.js";
import { legacyChapterWriterEnabled } from "../../data/schema.js";
import {
  MAX_CHAPTER_WORD_FILE_SIZE,
  createChapterWordArchiveId,
  deleteChapterWordArchiveFile,
  formatChapterWordFileSize,
  legacyWordFileCount,
  listChapterWordArchiveFiles,
  loadChapterWordArchiveFile,
  recoverLegacyWordFiles,
  saveChapterWordArchiveFile,
} from "./archive.js";
import { chapterWordDriveReady, chapterWordDriveSetupMessage, updateChapterWordDriveButton } from "./drive.js";
import {
  chapterWordApplySelectedFormat,
  chapterWordCaptureRunSelection,
  chapterWordInsertLineBreak,
  chapterWordInsertParagraph,
  chapterWordIsCaretAfterTrailingBreak,
  chapterWordMarkPreviewDirty,
  chapterWordPlaceRangeInRun,
  chapterWordRecordTextEdit,
  chapterWordRefreshEditedFontNode,
  chapterWordReplaceWholeDocument,
  chapterWordRunAtSelection,
  chapterWordSetPreviewEditing,
  chapterWordUndoRedo,
} from "./editing.js";
import { chapterFontFamilyOptions } from "./fonts.js";
import {
  chapterWordBuildTextIndex,
  chapterWordCapturePreviewSelection,
  chapterWordReflowPages,
  chapterWordRestorePreviewSelection,
} from "./pagination.js";
import { chapterWordRenderDocx } from "./render.js";
import { beginChapterWordSave, captureWordProject, chapterWordSaveInProgress, wordSession } from "./session.js";
import {
  chapterWordApproveSpellingResult,
  chapterWordClearSpellReview,
  chapterWordClearSpellingHighlights,
  chapterWordGoToSpellingResult,
  chapterWordReplaceSpellingRange,
  chapterWordShowSpellingPopup,
  chapterWordStartSpellingCheck,
} from "./spelling.js";
import { chapterWordUpdateFormatControls } from "./toolbar.js";
import { chapterWordReadEditableRunText, chapterWordReplaceRunText } from "./xml.js";
import { chapterWordCreateEditedDocx } from "./zip.js";
import { requestChapterWordDiscardConfirmation, requestDeleteConfirmation } from "../../ui/dialogs.js";
import { $, escapeHTML } from "../../ui/dom.js";

const legacy = legacyChapterWriterEnabled ? await import("../legacy-chapters.js") : null;
if (legacy) legacy.bindLegacyWriter(renderChapters);

export function cancelChapterScan() {
  legacy?.cancelSpellingScan();
}

let chapterWordRenameFileId = null;
let chapterWordRenameNovelId = null;
let chapterWordRenameExtension = "";
let renameSource = null;
const conflictNotice = name =>
  `ไฟล์บนคลาวด์หรืออีกหน้าต่างมีการเปลี่ยนแปลง เก็บ “${name}” แยกในเครื่องแล้ว เปิดไฟล์เดิมเพื่อเปรียบเทียบ หรือซิงก์สำเนาเป็นไฟล์ใหม่`;

function showSavedWordFile(file) {
  $("#chapter-word-preview-title").textContent = file.name;
  const readerTitle = $("#chapter-editor .chapter-word-reader-toolbar strong");
  if (readerTitle) readerTitle.textContent = file.name;
  const download = $("#chapter-editor [data-download-chapter-word-file]");
  if (download) download.dataset.downloadChapterWordFile = file.id;
}

function chapterWordOpenReader() {
  const state = wordSession.state;
  const reader = $("[data-word-reader-dialog]");
  const content = $("[data-word-reader-content]");
  if (!state || !reader || !content) return;
  const copy = state.page.cloneNode(true);
  copy.contentEditable = "false";
  copy.querySelectorAll("[contenteditable]").forEach(node => node.removeAttribute("contenteditable"));
  copy.querySelectorAll(".is-editing").forEach(node => node.classList.remove("is-editing"));
  content.replaceChildren(copy);
  reader.hidden = false;
  reader.querySelector("[data-word-reader-close]")?.focus();
}

function chapterWordCloseReader() {
  const reader = $("[data-word-reader-dialog]");
  if (!reader || reader.hidden) return;
  reader.hidden = true;
  reader.querySelector("[data-word-reader-content]")?.replaceChildren();
  $("#chapter-word-preview-reader")?.focus();
}

async function saveChapterWordPreviewEdits() {
  const state = wordSession.state;
  const save = beginChapterWordSave(state);
  if (!save) return;
  const { file } = save;
  const saveButton = $("#chapter-word-preview-save");
  const status = $("#chapter-word-archive-status");
  if (saveButton) saveButton.disabled = true;
  if (status) status.textContent = "กำลังบันทึกทับไฟล์ Word เดิม…";
  try {
    const runText = new Map();
    state.page.querySelectorAll("[data-docx-run-id]").forEach(span => {
      const id = Number(span.dataset.docxRunId);
      runText.set(id, (runText.get(id) || "") + chapterWordReadEditableRunText(span));
    });
    state.runs.forEach((run, index) => chapterWordReplaceRunText(run, runText.get(index) || ""));
    const xmlBytes = new TextEncoder().encode(new XMLSerializer().serializeToString(state.xml));
    const blob = await chapterWordCreateEditedDocx(state.entries, xmlBytes);
    if (!save.isCurrent()) return;
    const rendered = await chapterWordRenderDocx(blob, save.isCurrent);
    if (!save.isCurrent()) return;
    const record = {
      ...file,
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      size: blob.size,
      createdAt: file.createdAt,
      blob,
    };
    const syncResult = await saveChapterWordArchiveFile(record, { editor: true });
    if (!save.isCurrent()) return;
    const savedFile = syncResult.file;
    if (save.apply(savedFile, rendered)) {
      $("#chapter-word-preview-stage")?.replaceChildren(rendered.page);
      chapterWordSetPreviewEditing(state, false);
    }
    showSavedWordFile(savedFile);
    if (status) {
      status.textContent = syncResult.cloudSynced
        ? `บันทึกและซิงก์ไฟล์ไปยัง Google Drive แล้ว${syncResult.cacheWarning ? " แต่บันทึกสถานะสำเนาในเครื่องไม่สำเร็จ" : ""}`
        : "บันทึกไฟล์ในเบราว์เซอร์นี้แล้ว · ไฟล์ยังไม่ซิงก์ข้ามอุปกรณ์";
      if (syncResult.conflict) status.textContent = conflictNotice(savedFile.name);
      if (syncResult.recovered) status.textContent = "กู้การซิงก์ที่ค้างโดยเก็บเป็นไฟล์ใหม่ใน Drive ลิงก์เดิมยังเปิดฉบับก่อนหน้าได้";
      if (state.dirty) status.textContent += " · มีการแก้ไขเพิ่มเติมที่ยังไม่ได้บันทึก";
    }
  } catch (error) {
    if (!save.isCurrent()) return;
    if (error.localFile) {
      state.file = error.localFile;
      state.blob = error.localFile.blob;
      if (status) status.textContent = "เก็บร่างในเครื่องแล้ว แต่ยังไม่ซิงก์ กรุณาลองอีกครั้ง";
      return;
    }
    if (status) status.textContent = error.message || "บันทึกไฟล์ Word ไม่สำเร็จ";
    throw error;
  } finally {
    if (save.finish()) {
      if (saveButton) saveButton.disabled = !state.dirty;
      await renderChapterWordArchive();
    }
  }
}

function downloadChapterWordArchiveFile(file) {
  const url = URL.createObjectURL(file.blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  link.rel = "noopener";
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}

async function showChapterWordPreview(file) {
  const isCurrentProject = captureWordProject(file.novelId);
  if (!isCurrentProject()) return false;
  const editor = $("#chapter-editor");
  editor.hidden = false;
  chapterWordClearSpellReview(wordSession.state);
  wordSession.state = null;
  wordSession.fileId = file.id;
  editor.replaceChildren();
  const preview = document.createElement("section");
  preview.className = "chapter-word-preview";
  const toolbar = document.createElement("header");
  toolbar.className = "chapter-word-preview-toolbar";
  const titleWrap = document.createElement("div");
  const title = document.createElement("h2");
  title.className = "chapter-word-preview-title";
  title.id = "chapter-word-preview-title";
  title.textContent = file.name;
  const note = document.createElement("p");
  note.className = "chapter-word-preview-note";
  note.id = "chapter-word-preview-note";
  note.textContent = "";
  titleWrap.append(title, note);
  const controls = document.createElement("div");
  controls.className = "chapter-word-preview-controls";
  const edit = document.createElement("button");
  edit.type = "button";
  edit.className = "button";
  edit.id = "chapter-word-preview-edit";
  edit.dataset.editChapterWordPreview = "";
  edit.textContent = "แก้ไขข้อความ";
  const spellCheck = document.createElement("button");
  spellCheck.type = "button";
  spellCheck.className = "button";
  spellCheck.id = "chapter-word-spellcheck";
  spellCheck.dataset.wordSpellcheck = "";
  spellCheck.setAttribute("aria-pressed", "false");
  spellCheck.textContent = "ตรวจคำผิด";
  const save = document.createElement("button");
  save.type = "button";
  save.className = "button primary";
  save.id = "chapter-word-preview-save";
  save.dataset.saveChapterWordPreview = "";
  save.textContent = "บันทึกการแก้ไข";
  save.hidden = true;
  save.disabled = true;
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "button";
  cancel.id = "chapter-word-preview-cancel";
  cancel.dataset.cancelChapterWordPreview = "";
  cancel.textContent = "ยกเลิก";
  cancel.hidden = true;
  const download = document.createElement("button");
  download.type = "button";
  download.className = "button";
  download.dataset.downloadChapterWordFile = file.id;
  download.textContent = "ดาวน์โหลด";
  const read = document.createElement("button");
  read.type = "button";
  read.className = "button";
  read.id = "chapter-word-preview-reader";
  read.dataset.wordReader = "";
  read.textContent = "โหมดอ่าน";
  const families = [...chapterFontFamilyOptions]
    .map(family => `<option value="${escapeHTML(family)}">${escapeHTML(family)}</option>`)
    .join("");
  const editorTools = document.createElement("section");
  editorTools.className = "chapter-word-editor-tools";
  editorTools.id = "chapter-word-editor-tools";
  editorTools.hidden = true;
  editorTools.setAttribute("aria-label", "เครื่องมือแก้ไขเอกสาร Word");
  editorTools.innerHTML = `
        <div class="chapter-format-toolbar chapter-word-format-toolbar" role="toolbar" aria-label="เครื่องมือจัดรูปแบบข้อความ Word">
          <div class="chapter-format-controls">
            <div class="chapter-format-font-control"><select class="chapter-word-font-family" aria-label="เลือกแบบอักษร">
              ${families}
            </select></div>
            <button type="button" class="button chapter-format-button" data-word-format="bold" aria-label="ตัวหนา" aria-pressed="false"><strong>B</strong></button>
            <button type="button" class="button chapter-format-button" data-word-format="italic" aria-label="ตัวเอียง" aria-pressed="false"><em>I</em></button>
          </div>
          <span class="chapter-format-status chapter-word-editor-status" role="status" aria-live="polite">เลือกข้อความในเอกสารเพื่อจัดรูปแบบ</span>
        </div>`;
  const spellingResults = document.createElement("div");
  spellingResults.id = "chapter-word-spelling-results";
  spellingResults.className = "chapter-word-spelling-results";
  spellingResults.dataset.wordSpellingResults = "";
  spellingResults.hidden = true;
  controls.append(edit, spellCheck, download, read, cancel, save);
  toolbar.append(titleWrap, controls);
  const stage = document.createElement("div");
  stage.className = "chapter-word-preview-stage";
  stage.id = "chapter-word-preview-stage";
  stage.setAttribute("aria-live", "polite");
  stage.textContent = "กำลังอ่านไฟล์ Word…";
  const spellingPopup = document.createElement("div");
  spellingPopup.id = "chapter-word-spelling-popup";
  spellingPopup.className = "chapter-spelling-selection";
  spellingPopup.setAttribute("role", "region");
  spellingPopup.setAttribute("aria-label", "คำแนะนำการแก้คำสะกดในเอกสาร Word");
  spellingPopup.setAttribute("aria-live", "polite");
  spellingPopup.hidden = true;
  const reader = document.createElement("section");
  reader.className = "chapter-word-reader";
  reader.dataset.wordReaderDialog = "";
  reader.setAttribute("role", "dialog");
  reader.setAttribute("aria-modal", "true");
  reader.setAttribute("aria-label", "โหมดอ่านเอกสาร Word");
  reader.hidden = true;
  reader.innerHTML = `<header class="chapter-word-reader-toolbar"><strong>${escapeHTML(file.name)}</strong><button type="button" class="button" data-word-reader-close>กลับไปหน้าแก้ไข</button></header><div class="chapter-word-reader-content" data-word-reader-content></div>`;
  preview.append(toolbar, editorTools, spellingResults, stage, spellingPopup, reader);
  editor.append(preview);
  edit.focus();
  const isCurrent = () => isCurrentProject() && wordSession.fileId === file.id && stage.isConnected;
  try {
    const rendered = await chapterWordRenderDocx(file.blob, isCurrent);
    if (!isCurrent()) return false;
    wordSession.state = {
      ...rendered,
      file,
      isCurrentProject,
      blob: file.blob,
      page: rendered.page,
      editing: false,
      dirty: false,
      editRevision: 0,
      saving: false,
      savingRevision: null,
      undoStack: [],
      redoStack: [],
      pendingEdit: null,
      spellingGeneration: 0,
      spellingTask: 0,
      spellingTaskIsIdle: false,
      spellingText: "",
      selectAllActive: false,
      spellingResults: [],
    };
    stage.replaceChildren(rendered.page);
  } catch (error) {
    if (!isCurrent()) return false;
    wordSession.state = null;
    const message = document.createElement("div");
    message.className = "chapter-word-preview-error";
    message.setAttribute("role", "alert");
    message.textContent = `แสดงตัวอย่างไฟล์นี้ไม่ได้: ${error.message || "เกิดข้อผิดพลาดในการอ่านไฟล์"} · ใช้ปุ่มดาวน์โหลดด้านบนเพื่อเปิดด้วย Word`;
    stage.replaceChildren(message);
  }
  return true;
}

let archiveRender = 0;
const archiveRows = new WeakMap();

export async function renderChapterWordArchive() {
  const renderId = ++archiveRender;
  const list = $("#chapter-word-archive-list");
  const status = $("#chapter-word-archive-status");
  const migrateButton = $("#chapter-word-migrate-local");
  if (!list) return;
  if (!data) {
    list.innerHTML = `<div class="chapter-word-empty">เลือกนิยายก่อนเพื่อเก็บไฟล์ Word</div>`;
    if (migrateButton) migrateButton.hidden = true;
    return;
  }
  const novelId = data.id;
  const isCurrentProject = captureWordProject(novelId);
  list.innerHTML = `<div class="chapter-word-empty">กำลังโหลดคลังไฟล์…</div>`;
  try {
    const [files, legacyCount] = await Promise.all([listChapterWordArchiveFiles(novelId), legacyWordFileCount(novelId)]);
    if (!list.isConnected || !isCurrentProject() || renderId !== archiveRender) return;
    const recovery = legacyCount && authenticatedUser
      ? `<button type="button" class="button" id="chapter-word-recover-local">กู้ไฟล์เดิมที่ยังไม่ได้ระบุเจ้าของ (${legacyCount})</button>`
      : "";
    if (
      status &&
      chapterWordDriveReady() &&
      /^(กำลังเชื่อมต่อคลังไฟล์บนคลาวด์|กด “เชื่อมต่อ Google Drive”|ยังไม่ได้เตรียมโฟลเดอร์)/.test(status.textContent)
    ) {
      status.textContent = "";
    }
    updateChapterWordDriveButton();
    const pendingFiles = files.filter(file => !file.cloudSynced && file.hasBlob);
    if (migrateButton) {
      migrateButton.hidden = !pendingFiles.length || !chapterWordDriveReady();
      migrateButton.textContent = `ซิงก์ไฟล์เดิมขึ้น Google Drive (${pendingFiles.length})`;
    }
    if (status && !chapterWordDriveReady() && !status.textContent) {
      status.textContent = chapterWordDriveSetupMessage();
    }
    if (!files.length) {
      list.innerHTML = recovery || `<div class="chapter-word-empty">ยังไม่มีไฟล์ Word เพิ่มไฟล์ด้านบนเพื่อเริ่มต้น</div>`;
      return;
    }
    list.innerHTML = recovery + files
      .map(
        file => `
          <article class="chapter-word-file">
            ${
              /\.docx$/i.test(file.name)
                ? `<button type="button" class="chapter-word-file-name chapter-word-file-open" data-open-chapter-word-file="${escapeHTML(file.id)}" aria-label="เปิดตัวอย่าง ${escapeHTML(file.name)}" title="${escapeHTML(file.name)}">${escapeHTML(file.name)}</button>`
                : `<div class="chapter-word-file-name" title="${escapeHTML(file.name)}">${escapeHTML(file.name)}</div>`
            }
            <div class="chapter-word-file-meta">${formatChapterWordFileSize(file.size)} · ${new Date(file.createdAt).toLocaleDateString("th-TH")} · ${file.cloudSynced ? "ซิงก์แล้ว" : "อยู่ในเครื่องนี้"}</div>
            <div class="chapter-word-file-actions">
              <button type="button" class="button" data-rename-chapter-word-file="${escapeHTML(file.id)}">แก้ไขชื่อ</button>
              <button type="button" class="button delete-button" data-delete-chapter-word-file="${escapeHTML(file.id)}" aria-label="ลบ ${escapeHTML(file.name)}">ลบ</button>
            </div>
          </article>`
      )
      .join("");
    list.querySelectorAll("[data-delete-chapter-word-file]").forEach((button, index) => {
      archiveRows.set(button, files[index]);
    });
  } catch (error) {
    if (!isCurrentProject() || renderId !== archiveRender) return;
    console.error("Could not load chapter Word archive:", error);
    list.innerHTML = `<div class="chapter-word-empty">โหลดคลังไฟล์ไม่สำเร็จ กรุณารีเฟรชหน้าแล้วลองอีกครั้ง</div>`;
    if (status) status.textContent = error.message || "เกิดข้อผิดพลาดในการอ่านคลังไฟล์";
  }
}

const chapterWordRenameDialog = $("#chapter-word-rename-dialog");
const chapterWordRenameForm = $("#chapter-word-rename-form");
const chapterWordRenameInput = $("#chapter-word-rename-input");

$("#chapter-word-archive-list").addEventListener("click", async event => {
  const button = event.target.closest("#chapter-word-recover-local");
  if (!button || !data || !authenticatedUser) return;
  const isCurrent = captureWordProject();
  const status = $("#chapter-word-archive-status");
  const owner = authenticatedUser.email || authenticatedUser.displayName || authenticatedUser.uid;
  if (!window.confirm(
    `ไฟล์ Word รุ่นเก่าในเครื่องของเรื่อง “${data.title}” ไม่มีข้อมูลเจ้าของ หากเป็นไฟล์ของคุณ ให้ยืนยันเพื่อผูกกับบัญชี ${owner} ในเครื่องนี้ ไฟล์จะไม่ถูกส่งไป Drive จนกว่าคุณจะสั่งซิงก์`
  )) return;
  button.disabled = true;
  try {
    const count = await recoverLegacyWordFiles(data.id);
    if (isCurrent()) status.textContent = `กู้คืน ${count} ไฟล์ในเครื่องแล้ว ตรวจไฟล์ก่อนซิงก์ไปยัง Google Drive`;
  } catch (error) {
    if (isCurrent()) status.textContent = error.message || "กู้คืนไฟล์ไม่สำเร็จ กรุณาลองใหม่";
  } finally {
    if (isCurrent()) await renderChapterWordArchive();
  }
});

function closeChapterWordRenameDialog() {
  if (chapterWordRenameDialog.open) chapterWordRenameDialog.close();
}

function openChapterWordRenameDialog(file, novelId) {
  renameSource = file;
  const extensionMatch = file.name.match(/(\.[^.]+)$/);
  chapterWordRenameFileId = file.id;
  chapterWordRenameNovelId = novelId;
  chapterWordRenameExtension = extensionMatch?.[1] || "";
  chapterWordRenameInput.value = chapterWordRenameExtension
    ? file.name.slice(0, -chapterWordRenameExtension.length)
    : file.name;
  $("#chapter-word-rename-extension").textContent = chapterWordRenameExtension
    ? `นามสกุล ${chapterWordRenameExtension} จะคงเดิม`
    : "ไม่เปลี่ยนนามสกุลไฟล์";
  const error = $("#chapter-word-rename-error");
  error.textContent = "";
  error.hidden = true;
  chapterWordRenameDialog.showModal();
  chapterWordRenameInput.focus();
  chapterWordRenameInput.select();
}

$("#close-chapter-word-rename").addEventListener("click", closeChapterWordRenameDialog);

$("#cancel-chapter-word-rename").addEventListener("click", closeChapterWordRenameDialog);

chapterWordRenameDialog.addEventListener("close", () => {
  renameSource = null;
  chapterWordRenameFileId = null;
  chapterWordRenameNovelId = null;
  chapterWordRenameExtension = "";
});

chapterWordRenameForm.addEventListener("submit", async event => {
  event.preventDefault();
  const error = $("#chapter-word-rename-error");
  const status = $("#chapter-word-archive-status");
  const submitButton = chapterWordRenameForm.querySelector('[type="submit"]');
  let newName = chapterWordRenameInput.value.trim();
  if (chapterWordRenameExtension && newName.toLowerCase().endsWith(chapterWordRenameExtension.toLowerCase())) {
    newName = newName.slice(0, -chapterWordRenameExtension.length).trim();
  }
  if (!newName || /[<>:"/\\|?*\u0000-\u001f]/.test(newName)) {
    error.textContent = "กรุณากรอกชื่อไฟล์ที่ถูกต้อง โดยไม่ใช้เครื่องหมายพิเศษ";
    error.hidden = false;
    chapterWordRenameInput.focus();
    return;
  }
  const fileId = chapterWordRenameFileId;
  const novelId = chapterWordRenameNovelId;
  if (!fileId || !novelId || data?.id !== novelId) {
    error.textContent = "ไม่พบไฟล์ที่ต้องการเปลี่ยนชื่อ กรุณาปิดแล้วลองใหม่";
    error.hidden = false;
    return;
  }
  if (chapterWordSaveInProgress(fileId)) {
    error.textContent = "รอให้บันทึกเอกสารเสร็จก่อนเปลี่ยนชื่อไฟล์";
    error.hidden = false;
    return;
  }
  const generation = authGeneration;
  const isCurrentProject = captureWordProject(novelId);
  const name = `${newName}${chapterWordRenameExtension}`;
  submitButton.disabled = true;
  error.hidden = true;
  try {
    const file = renameSource;
    if (!file || file.id !== fileId) return;
    const renamedFile = { ...file, name };
    const syncResult = await saveChapterWordArchiveFile(renamedFile, { uploadBlob: false });
    if (!isCurrentProject()) return;
    if (wordSession.state?.file.id === file.id && syncResult.file) {
      const state = wordSession.state;
      if (state.file.archiveRevision === file.archiveRevision) {
        state.file = syncResult.file;
        state.blob = state.file.blob;
        wordSession.fileId = state.file.id;
        showSavedWordFile(state.file);
      }
    }
    status.textContent = `เปลี่ยนชื่อไฟล์เป็น ${renamedFile.name} แล้ว${syncResult.cloudSynced ? " และซิงก์ไปยังบัญชีแล้ว" : " · ยังอยู่ในเบราว์เซอร์นี้เท่านั้น"}`;
    if (syncResult.conflict) status.textContent = conflictNotice(syncResult.file.name);
    closeChapterWordRenameDialog();
    await renderChapterWordArchive();
  } catch (renameError) {
    if (!isCurrentProject()) return;
    console.error("Could not rename chapter Word file:", renameError);
    error.textContent = renameError.message || "เปลี่ยนชื่อไฟล์ไม่สำเร็จ กรุณาลองอีกครั้ง";
    error.hidden = false;
    status.textContent = error.textContent;
    await renderChapterWordArchive();
  } finally {
    if (generation === authGeneration) submitButton.disabled = false;
  }
});

async function deleteChapterWordFileFromArchive(fileId, isOpenFile, expected) {
  const status = $("#chapter-word-archive-status");
  const novelId = data?.id;
  const isCurrentProject = captureWordProject(novelId);
  try {
    await deleteChapterWordArchiveFile(fileId, novelId, expected);
    if (!isCurrentProject()) return;
    if (isOpenFile && wordSession.fileId === fileId) {
      wordSession.state = null;
      wordSession.fileId = null;
      renderChapters();
    }
    status.textContent = "ลบไฟล์ออกจากคลังแล้ว";
    await renderChapterWordArchive();
  } catch (error) {
    if (!isCurrentProject()) return;
    status.textContent = error.message || "ลบไฟล์ไม่สำเร็จ";
    await renderChapterWordArchive();
  }
}

const chapterWordUploadForm = $("#chapter-word-upload-form");
const chapterWordFileInput = $("#chapter-word-file");
const chapterWordUploadButton = $("#chapter-word-upload-button");

export function resetWordSession() {
  chapterWordClearSpellReview(wordSession.state);
  wordSession.state = null;
  wordSession.fileId = null;
  const editor = $("#chapter-editor");
  editor.replaceChildren();
  editor.hidden = true;
  $("#chapter-word-archive-list").replaceChildren();
  $("#chapter-word-archive-status").textContent = "";
  closeChapterWordRenameDialog();
  chapterWordRenameForm.reset();
  chapterWordRenameForm.querySelector('[type="submit"]').disabled = false;
  chapterWordUploadForm.reset();
  chapterWordUploadButton.disabled = false;
  const migrateButton = $("#chapter-word-migrate-local");
  migrateButton.hidden = true;
  migrateButton.disabled = false;
}

chapterWordUploadButton.addEventListener("click", () => chapterWordFileInput.click());

const submitSelectedChapterWordFile = () => {
  if (chapterWordFileInput.files?.length) chapterWordUploadForm.requestSubmit();
};

chapterWordFileInput.addEventListener("change", submitSelectedChapterWordFile);

chapterWordUploadForm.addEventListener("submit", async event => {
  event.preventDefault();
  const status = $("#chapter-word-archive-status");
  const file = chapterWordFileInput.files?.[0];
  if (!data || !file) return;
  if (!/\.(docx|doc)$/i.test(file.name)) {
    status.textContent = "รองรับเฉพาะไฟล์ Word .docx และ .doc";
    return;
  }
  if (file.size > MAX_CHAPTER_WORD_FILE_SIZE) {
    status.textContent = "ไฟล์มีขนาดเกิน 100 MB ซึ่งเกินขนาดสูงสุดที่กำหนดไว้";
    return;
  }
  const novelId = data.id;
  const generation = authGeneration;
  const isCurrentProject = captureWordProject(novelId);
  status.textContent = chapterWordDriveReady() ? "กำลังบันทึกไฟล์และซิงก์ไปยัง Google Drive…" : "กำลังเก็บไฟล์ในเบราว์เซอร์…";
  chapterWordUploadButton.disabled = true;
  try {
    const syncResult = await saveChapterWordArchiveFile({
      id: createChapterWordArchiveId(),
      novelId,
      category: "ทั่วไป",
      name: file.name,
      type: file.type || "application/octet-stream",
      size: file.size,
      createdAt: Date.now(),
      blob: file,
    });
    if (!isCurrentProject()) return;
    chapterWordFileInput.value = "";
    status.textContent = syncResult.cloudSynced
      ? `บันทึกและซิงก์ไฟล์แล้ว · เปิดได้เมื่อเชื่อม Google Drive บัญชีเดียวกันบนอุปกรณ์อื่น${syncResult.cacheWarning ? " แต่บันทึกสถานะสำเนาในเครื่องไม่สำเร็จ" : ""}`
      : `บันทึกไฟล์ในเบราว์เซอร์นี้แล้ว · ยังไม่ซิงก์ข้ามอุปกรณ์${chapterWordDriveSetupMessage() ? ` (${chapterWordDriveSetupMessage()})` : ""}`;
    await renderChapterWordArchive();
  } catch (error) {
    if (!isCurrentProject()) return;
    console.error("Could not save chapter Word file:", error);
    status.textContent =
      error.name === "QuotaExceededError"
        ? "พื้นที่จัดเก็บของเบราว์เซอร์ไม่พอ ลบไฟล์เก่าหรือลองไฟล์ที่เล็กลง"
        : `บันทึกหรือซิงก์ไฟล์ไม่สำเร็จ: ${error.message || "กรุณาลองอีกครั้ง"}`;
    await renderChapterWordArchive();
  } finally {
    if (generation === authGeneration) chapterWordUploadButton.disabled = false;
  }
});

$("#chapter-word-migrate-local").addEventListener("click", async event => {
  const button = event.currentTarget;
  const status = $("#chapter-word-archive-status");
  const novelId = data?.id;
  if (!novelId) return;
  const generation = authGeneration;
  const isCurrentProject = captureWordProject(novelId);
  try {
    const files = await listChapterWordArchiveFiles(novelId);
    if (!isCurrentProject()) return;
    const pendingFiles = files.filter(file => !file.cloudSynced && file.hasBlob);
    if (!pendingFiles.length) {
      status.textContent = "ไม่มีไฟล์ในเครื่องที่ต้องซิงก์";
      await renderChapterWordArchive();
      return;
    }
    const totalSize = pendingFiles.reduce((sum, file) => sum + file.size, 0);
    const confirmed = window.confirm(
      `จะอัปโหลดไฟล์เดิม ${pendingFiles.length} ไฟล์ (${formatChapterWordFileSize(totalSize)}) ไปยังบัญชี Google นี้ ต้องการดำเนินการต่อหรือไม่?`
    );
    if (!confirmed) return;
    if (!chapterWordDriveReady()) throw new Error(chapterWordDriveSetupMessage());
    button.disabled = true;
    for (let index = 0; index < pendingFiles.length; index++) {
      if (!isCurrentProject()) return;
      status.textContent = `กำลังซิงก์ไฟล์เดิม ${index + 1}/${pendingFiles.length}: ${pendingFiles[index].name}`;
      const file = await loadChapterWordArchiveFile(novelId, pendingFiles[index].id);
      if (!isCurrentProject()) return;
      const result = await saveChapterWordArchiveFile(file);
      if (!isCurrentProject()) return;
      if (result.conflict) {
        status.textContent = conflictNotice(result.file.name);
        await renderChapterWordArchive();
        return;
      }
      if (!result.cloudSynced) throw new Error(chapterWordDriveSetupMessage() || "ไฟล์ยังไม่ถูกซิงก์");
    }
    status.textContent = `ซิงก์ไฟล์เดิมขึ้น Google Drive แล้ว ${pendingFiles.length} ไฟล์`;
    await renderChapterWordArchive();
  } catch (error) {
    if (!isCurrentProject()) return;
    console.error("Could not migrate local chapter Word files:", error);
    status.textContent = `ซิงก์ไฟล์เดิมไม่สำเร็จ: ${error.message || "กรุณาลองอีกครั้ง"}`;
    await renderChapterWordArchive();
  } finally {
    if (generation === authGeneration) button.disabled = false;
  }
});

$("#chapters").addEventListener("click", async event => {
  const openButton = event.target.closest("[data-open-chapter-word-file]");
  const downloadButton = event.target.closest("[data-download-chapter-word-file]");
  const renameButton = event.target.closest("[data-rename-chapter-word-file]");
  const editPreviewButton = event.target.closest("[data-edit-chapter-word-preview]");
  const savePreviewButton = event.target.closest("[data-save-chapter-word-preview]");
  const cancelPreviewButton = event.target.closest("[data-cancel-chapter-word-preview]");
  const deleteButton = event.target.closest("[data-delete-chapter-word-file]");
  const status = $("#chapter-word-archive-status");
  const state = wordSession.state;
  const spellingPopup = $("#chapter-word-spelling-popup");
  const spellingMark = event.target.closest("mark.spelling-highlight-mark[data-word-spelling-result]");
  if (spellingMark && state?.spellingResults?.length) {
    chapterWordShowSpellingPopup(state, spellingMark);
    return;
  }
  if (!event.target.closest("#chapter-word-spelling-popup") && spellingPopup) spellingPopup.hidden = true;
  if (event.target.closest("[data-word-spellcheck]")) {
    chapterWordStartSpellingCheck();
    return;
  }
  if (event.target.closest("[data-word-reader-close]")) {
    chapterWordCloseReader();
    return;
  }
  if (event.target.closest("[data-word-reader]")) {
    chapterWordOpenReader();
    return;
  }
  const spellingGo = event.target.closest("[data-word-spelling-go]");
  if (spellingGo && state?.spellingResults?.length) {
    chapterWordGoToSpellingResult(state, Number(spellingGo.dataset.wordSpellingGo));
    return;
  }
  const spellingApprove = event.target.closest("[data-word-spelling-approve]");
  if (spellingApprove && state) {
    chapterWordApproveSpellingResult(state, Number(spellingApprove.dataset.wordSpellingApprove));
    return;
  }
  const spellingReplacement = event.target.closest("[data-word-spelling-replace]");
  if (spellingReplacement && state) {
    const match = state.spellingResults[Number(spellingReplacement.dataset.wordSpellingReplace)];
    const suggestion = match?.suggestions[Number(spellingReplacement.dataset.wordSpellingSuggestion)];
    if (!match || !suggestion) return;
    if (chapterWordBuildTextIndex(state).text !== state.spellingText) {
      const message = $("#chapter-word-editor-tools .chapter-word-editor-status");
      if (message) message.textContent = "ข้อความเปลี่ยนไปแล้ว กำลังตรวจคำสะกดใหม่";
      const spellButton = $("#chapter-word-spellcheck");
      if (spellButton) {
        spellButton.textContent = "ตรวจคำผิด";
        spellButton.setAttribute("aria-pressed", "false");
        chapterWordStartSpellingCheck();
      }
      return;
    }
    if (!state.editing) chapterWordSetPreviewEditing(state, true);
    const replaceAll =
      spellingReplacement.hasAttribute("data-word-spelling-replace-all") ||
      !spellingReplacement.hasAttribute("data-word-spelling-occurrence");
    const occurrenceIndex = Number(spellingReplacement.dataset.wordSpellingOccurrence);
    const offsets = replaceAll ? match.occurrences : [match.occurrences[occurrenceIndex]].filter(Number.isInteger);
    if (!offsets.length) return;
    chapterWordClearSpellingHighlights(state);
    state.pendingEdit = null;
    const beforeTexts = [...state.page.querySelectorAll(".chapter-word-edit-run")].map(span => ({
      span,
      before: chapterWordReadEditableRunText(span),
    }));
    [...offsets]
      .sort((left, right) => right - left)
      .forEach(offset => {
        chapterWordReplaceSpellingRange(state, offset, offset + match.word.length, suggestion);
      });
    const selectionAfterReplace = chapterWordCapturePreviewSelection(state);
    const changes = beforeTexts
      .map(change => ({ ...change, after: chapterWordReadEditableRunText(change.span) }))
      .filter(change => change.before !== change.after);
    if (changes.length) {
      state.undoStack.push({ type: "multi-text", changes, time: Date.now() });
      if (state.undoStack.length > 100) state.undoStack.shift();
      state.redoStack = [];
      chapterWordMarkPreviewDirty(state);
      chapterWordReflowPages(state, changes.length === 1 ? changes[0].span : null, true);
    }
    chapterWordClearSpellReview(state, "แทนคำแล้ว · กำลังตรวจคำสะกดใหม่");
    const spellButton = $("#chapter-word-spellcheck");
    if (spellButton) {
      chapterWordStartSpellingCheck();
    }
    if (state.editing && selectionAfterReplace) {
      state.page.focus();
      chapterWordRestorePreviewSelection(state, selectionAfterReplace);
    }
    return;
  }
  const wordFormatButton = event.target.closest("[data-word-format]");
  if (wordFormatButton) {
    chapterWordApplySelectedFormat(wordFormatButton.dataset.wordFormat);
    return;
  }
  if (editPreviewButton && wordSession.state) {
    chapterWordSetPreviewEditing(wordSession.state, true);
    wordSession.state.page.querySelector(".chapter-word-edit-run")?.focus();
    return;
  }
  const targetFileId =
    openButton?.dataset.openChapterWordFile ||
    renameButton?.dataset.renameChapterWordFile ||
    deleteButton?.dataset.deleteChapterWordFile ||
    (cancelPreviewButton && wordSession.fileId);
  if (targetFileId && chapterWordSaveInProgress(targetFileId)) {
    status.textContent = "กำลังบันทึกไฟล์นี้ กรุณารอให้บันทึกเสร็จก่อน";
    return;
  }
  if (cancelPreviewButton && wordSession.state) {
    const state = wordSession.state;
    if (state.dirty) {
      requestChapterWordDiscardConfirmation(async () => {
        if (state !== wordSession.state || !state.isCurrentProject()) return;
        chapterWordSetPreviewEditing(state, false);
        if (await showChapterWordPreview(state.file)) $("#chapter-word-preview-edit")?.focus();
      });
      return;
    }
    chapterWordSetPreviewEditing(state, false);
    $("#chapter-word-preview-edit")?.focus();
    return;
  }
  if (savePreviewButton) {
    try {
      await saveChapterWordPreviewEdits();
    } catch (error) {
      console.error("Could not save edited chapter Word file:", error);
    }
    return;
  }
  if (!openButton && !downloadButton && !renameButton && !deleteButton) return;
  const isCurrentProject = captureWordProject();
  if (openButton) {
    try {
      const novelId = data?.id;
      if (!novelId) throw new Error("เลือกนิยายก่อนเปิดไฟล์");
      const file = await loadChapterWordArchiveFile(novelId, openButton.dataset.openChapterWordFile);
      if (!isCurrentProject() || !openButton.isConnected) return;
      const openPreview = async () => {
        if (!isCurrentProject() || !(await showChapterWordPreview(file))) return;
        status.textContent = `กำลังแสดงตัวอย่าง ${file.name} ในพื้นที่เขียน${file.cacheWarning ? " · แต่เก็บสำเนาในเบราว์เซอร์ไม่ได้" : ""}`;
      };
      if (wordSession.state?.dirty) {
        requestChapterWordDiscardConfirmation(openPreview);
        return;
      }
      await openPreview();
    } catch (error) {
      if (!isCurrentProject()) return;
      console.error("Could not open chapter Word file:", error);
      status.textContent = error.message || "เปิดไฟล์ไม่สำเร็จ";
    }
    return;
  }
  if (downloadButton) {
    try {
      const novelId = data?.id;
      if (!novelId) throw new Error("เลือกนิยายก่อนดาวน์โหลดไฟล์");
      const file = await loadChapterWordArchiveFile(novelId, downloadButton.dataset.downloadChapterWordFile);
      if (!isCurrentProject() || !downloadButton.isConnected) return;
      downloadChapterWordArchiveFile(file);
      status.textContent = `ดาวน์โหลดไฟล์แล้ว · เปิดไฟล์จากรายการดาวน์โหลดเพื่อใช้ใน Word${file.cacheWarning ? " · แต่เก็บสำเนาในเบราว์เซอร์ไม่ได้" : ""}`;
    } catch (error) {
      if (!isCurrentProject()) return;
      console.error("Could not download chapter Word file:", error);
      status.textContent = error.message || "ดาวน์โหลดไฟล์ไม่สำเร็จ";
    }
    return;
  }
  if (renameButton) {
    try {
      const novelId = data?.id;
      const files = await listChapterWordArchiveFiles(novelId);
      if (!isCurrentProject() || !renameButton.isConnected) return;
      const file = files.find(item => item.id === renameButton.dataset.renameChapterWordFile);
      if (!file) throw new Error("ไม่พบไฟล์ อาจถูกลบไปแล้ว");
      openChapterWordRenameDialog(file, novelId);
    } catch (error) {
      if (!isCurrentProject()) return;
      console.error("Could not rename chapter Word file:", error);
      status.textContent = error.message || "เปลี่ยนชื่อไฟล์ไม่สำเร็จ";
    }
    return;
  }
  if (deleteButton) {
    const fileId = deleteButton.dataset.deleteChapterWordFile;
    const isOpenFile = wordSession.fileId === fileId || wordSession.state?.file.id === fileId;
    const fileName =
      deleteButton.closest(".chapter-word-file")?.querySelector(".chapter-word-file-name")?.textContent?.trim() ||
      "ไฟล์นี้";
    const confirmation =
      wordSession.state?.dirty && isOpenFile
        ? `ไฟล์ “${fileName}” มีการแก้ไขที่ยังไม่บันทึก ต้องการละทิ้งและลบไฟล์นี้หรือไม่?`
        : `ต้องการลบไฟล์ “${fileName}” ออกจากคลังหรือไม่?`;
    requestDeleteConfirmation(
      confirmation + (archiveRows.get(deleteButton)?.driveFileId
        ? " ไฟล์ที่ซิงก์ไว้จะย้ายไปถังขยะ Google Drive และกู้คืนได้จากที่นั่น"
        : " ข้อมูลที่เก็บไว้เฉพาะในเครื่องจะกู้คืนไม่ได้"),
      () => {
        if (isCurrentProject()) deleteChapterWordFileFromArchive(fileId, isOpenFile, archiveRows.get(deleteButton));
      },
      "ยืนยันการลบไฟล์",
      "ลบไฟล์"
    );
  }
});

$("#chapters").addEventListener("input", event => {
  const state = wordSession.state;
  const run = event.target.closest?.(".chapter-word-edit-run") || chapterWordRunAtSelection(state);
  if (!state?.editing || !run) return;
  const pendingEdit = state.pendingEdit?.span === run ? state.pendingEdit : null;
  const beforeLength = pendingEdit?.before.length ?? null;
  if (!event.isComposing) {
    chapterWordRefreshEditedFontNode(run);
    if (!chapterWordReadEditableRunText(run).endsWith("\n")) {
      run.querySelectorAll("[data-docx-caret-placeholder]").forEach(placeholder => placeholder.remove());
    }
  }
  const afterLength = chapterWordReadEditableRunText(run).length;
  if (state.pendingEdit?.span === run) chapterWordRecordTextEdit(state, run);
  else chapterWordMarkPreviewDirty(state);
  chapterWordClearSpellReview(state, "ข้อความเปลี่ยนแล้ว · ตรวจคำผิดใหม่ได้ทุกเมื่อ");
  if (!event.isComposing) {
    const shrank = beforeLength !== null && afterLength < beforeLength;
    // An internal, unsplit paragraph that retained its height still has
    // exactly the same amount of room on both sides of the page.
    const { block, height } = pendingEdit || {};
    if (shrank && block?.contains(run) && block.getBoundingClientRect().height === height) return;
    chapterWordReflowPages(state, run, shrank);
  }
});

$("#chapters").addEventListener("compositionstart", () => {
  const state = wordSession.state;
  if (state?.editing) state.composing = true;
});

$("#chapters").addEventListener("compositionend", event => {
  const state = wordSession.state;
  if (state) state.composing = false;
  const run = event.target.closest?.(".chapter-word-edit-run") || chapterWordRunAtSelection(state);
  if (state?.editing) {
    if (run) chapterWordRefreshEditedFontNode(run);
    chapterWordReflowPages(state, run, true);
  }
});

$("#chapters").addEventListener("beforeinput", event => {
  const state = wordSession.state;
  if (!state?.editing) return;
  if (state.selectAllActive) {
    if (event.inputType === "insertFromPaste") return;
    const wholeDocumentText = {
      insertText: event.data,
      insertReplacementText: event.data,
      insertParagraph: "\n",
      insertLineBreak: "\n",
      deleteContentBackward: "",
      deleteContentForward: "",
    };
    if (Object.prototype.hasOwnProperty.call(wholeDocumentText, event.inputType)) {
      if ((event.inputType === "insertText" || event.inputType === "insertReplacementText") && event.data === null)
        return;
      event.preventDefault();
      chapterWordReplaceWholeDocument(state, wholeDocumentText[event.inputType] || "");
      return;
    }
  }
  const run = event.target.closest?.(".chapter-word-edit-run") || chapterWordRunAtSelection(state);
  if (!run) return;
  const isLineBreak = event.inputType === "insertParagraph" || event.inputType === "insertLineBreak";
  const selection = window.getSelection();
  const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
  if (isLineBreak) {
    if (!range || !chapterWordPlaceRangeInRun(state, selection, range, run)) return;
    event.preventDefault();
    if (!chapterWordInsertParagraph(state, run, selection, range)) {
      chapterWordInsertLineBreak(state, run, selection, range);
    }
    return;
  }
  state.pendingEdit = {
    span: run,
    before: chapterWordReadEditableRunText(run),
    selectionBefore: chapterWordCaptureRunSelection(run),
    inputType: event.inputType || "",
    time: Date.now(),
  };
  if (!event.isComposing && range?.collapsed && event.inputType?.startsWith("delete")) {
    const block = run.closest("p,h1,h2,h3");
    const page = block?.parentElement;
    if (page?.matches(".chapter-word-preview-page") && !block.dataset.docxLayoutParagraphId &&
        (block.previousElementSibling || !page.previousElementSibling)) {
      state.pendingEdit.block = block;
      state.pendingEdit.height = block.getBoundingClientRect().height;
    }
  }
  if (event.inputType === "insertText" && event.data !== null && !event.isComposing) {
    if (
      range &&
      (run.contains(range.commonAncestorContainer) || range.commonAncestorContainer === run) &&
      chapterWordIsCaretAfterTrailingBreak(run, range)
    ) {
      event.preventDefault();
      run.querySelectorAll("[data-docx-caret-placeholder]").forEach(placeholder => placeholder.remove());
      range.deleteContents();
      const insertedText = document.createTextNode(event.data);
      range.insertNode(insertedText);
      range.setStartAfter(insertedText);
      range.collapse(true);
      selection.removeAllRanges();
      selection.addRange(range);
      run.dispatchEvent(new Event("input", { bubbles: true }));
      return;
    }
  }
});

$("#chapters").addEventListener("paste", event => {
  const state = wordSession.state;
  const run = event.target.closest?.(".chapter-word-edit-run") || chapterWordRunAtSelection(state);
  if (!state?.editing || !event.clipboardData) return;
  const text = event.clipboardData.getData("text/plain");
  if (state.selectAllActive) {
    event.preventDefault();
    chapterWordReplaceWholeDocument(state, text);
    return;
  }
  if (!run) return;
  const selection = window.getSelection();
  if (!selection?.rangeCount) return;
  const range = selection.getRangeAt(0);
  if (!run.contains(range.commonAncestorContainer) && range.commonAncestorContainer !== run) return;
  event.preventDefault();
  state.pendingEdit = {
    span: run,
    before: chapterWordReadEditableRunText(run),
    selectionBefore: chapterWordCaptureRunSelection(run),
    inputType: "insertFromPaste",
    time: Date.now(),
  };
  range.deleteContents();
  const fragment = document.createDocumentFragment();
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  lines.forEach((line, index) => {
    if (line) fragment.append(document.createTextNode(line));
    if (index < lines.length - 1) {
      const lineBreak = document.createElement("br");
      lineBreak.dataset.docxLineBreak = "";
      fragment.append(lineBreak);
    }
  });
  const lastNode = fragment.lastChild;
  range.insertNode(fragment);
  if (lastNode) {
    range.setStartAfter(lastNode);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
  }
  run.dispatchEvent(new Event("input", { bubbles: true }));
});

$("#chapters").addEventListener("mousedown", event => {
  if (event.target.closest("[data-word-format]")) event.preventDefault();
});

$("#chapters").addEventListener("change", event => {
  const state = wordSession.state;
  if (!state?.editing) return;
  if (event.target.matches(".chapter-word-font-family")) {
    const family = event.target.value;
    if (family) chapterWordApplySelectedFormat("fontFamily", family);
  }
});

$("#chapters").addEventListener("keydown", event => {
  const state = wordSession.state;
  if (!state?.editing) return;
  const inPreview = state.page.contains(event.target) || $("#chapter-word-editor-tools")?.contains(event.target);
  if (!inPreview) return;
  const key = event.key.toLowerCase();
  const isShortcutKey = letter => key === letter || event.code === `Key${letter.toUpperCase()}`;
  if (
    event.key === "Enter" &&
    !event.isComposing &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    state.page.contains(event.target)
  ) {
    if (state.selectAllActive) {
      event.preventDefault();
      chapterWordReplaceWholeDocument(state, "\n");
      return;
    }
    const run = event.target.closest?.(".chapter-word-edit-run") || chapterWordRunAtSelection(state);
    const selection = window.getSelection();
    const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
    if (run && range && chapterWordPlaceRangeInRun(state, selection, range, run)) {
      event.preventDefault();
      if (!chapterWordInsertParagraph(state, run, selection, range)) {
        chapterWordInsertLineBreak(state, run, selection, range);
      }
    }
  } else if ((event.ctrlKey || event.metaKey) && isShortcutKey("a") && state.page.contains(event.target)) {
    event.preventDefault();
    const range = document.createRange();
    range.selectNodeContents(state.page);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    state.savedSelection = range.cloneRange();
    state.selectAllActive = true;
    chapterWordUpdateFormatControls(state);
  } else if ((event.ctrlKey || event.metaKey) && isShortcutKey("z")) {
    event.preventDefault();
    chapterWordUndoRedo(!event.shiftKey);
  } else if ((event.ctrlKey || event.metaKey) && isShortcutKey("y")) {
    event.preventDefault();
    chapterWordUndoRedo(false);
  } else if ((event.ctrlKey || event.metaKey) && (isShortcutKey("b") || isShortcutKey("i"))) {
    event.preventDefault();
    chapterWordApplySelectedFormat(isShortcutKey("b") ? "bold" : "italic");
  }
});

document.addEventListener("selectionchange", () => {
  const state = wordSession.state;
  const selection = window.getSelection();
  if (!state?.editing || !selection?.rangeCount) return;
  const range = selection.getRangeAt(0);
  if (!state.page.contains(range.startContainer) || !state.page.contains(range.endContainer)) return;
  if (
    state.selectAllActive &&
    !(
      range.startContainer === state.page &&
      range.startOffset === 0 &&
      range.endContainer === state.page &&
      range.endOffset === state.page.childNodes.length
    )
  )
    state.selectAllActive = false;
  state.savedSelection = range.cloneRange();
  chapterWordUpdateFormatControls(state);
});

export function renderChapters(discardUnsavedWordEdits = false) {
  if (!data) {
    $("#chapter-editor").hidden = true;
    return;
  }
  if (wordSession.state?.dirty && !discardUnsavedWordEdits) {
    requestChapterWordDiscardConfirmation(() => renderChapters(true));
    return;
  }
  wordSession.state = null;
  wordSession.fileId = null;
  legacy?.resetLegacyPagination();
  renderChapterWordArchive();
  if (!legacyChapterWriterEnabled) {
    $("#chapter-editor").replaceChildren();
    $("#chapter-editor").hidden = true;
    return;
  }
  legacy.renderLegacyChapters();
}
