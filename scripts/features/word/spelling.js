import { data } from "../../app/session.js";
import {
  createSpellingDictionaryIndex,
  findChapterSpellingTokenMatch,
  getSpellingSegmenters,
} from "../vocabulary.js";
import { chapterWordBuildTextIndex, chapterWordTextPoint } from "./pagination.js";
import { wordSession } from "./session.js";
import { chapterWordUpdateFormatControls } from "./toolbar.js";
import { chapterWordCreateEditableRunContents, chapterWordReadEditableRunText } from "./xml.js";
import { $, escapeHTML } from "../../ui/dom.js";

export function chapterWordClearSpellingHighlights(state) {
  if (state?.page.classList.contains("has-spelling-highlights")) {
    state.page.querySelectorAll(".spelling-highlight-mark[data-word-spelling-result]").forEach(mark => {
      const parent = mark.parentNode;
      while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
      mark.remove();
    });
    state.page.classList.remove("has-spelling-highlights");
  }
  const popup = $("#chapter-word-spelling-popup");
  if (popup) {
    popup.hidden = true;
    popup.replaceChildren();
  }
}

function chapterWordWrapSpellingRange(span, start, end, resultIndex, occurrenceIndex) {
  const startPoint = chapterWordTextPoint(span, start);
  const endPoint = chapterWordTextPoint(span, end);
  const range = document.createRange();
  range.setStart(startPoint.node, startPoint.offset);
  range.setEnd(endPoint.node, endPoint.offset);
  if (range.collapsed) return;
  const mark = document.createElement("mark");
  mark.className = "spelling-highlight-mark";
  mark.dataset.wordSpellingResult = String(resultIndex);
  mark.dataset.wordSpellingOccurrence = String(occurrenceIndex);
  mark.append(range.extractContents());
  range.insertNode(mark);
}

export function chapterWordApplySpellingHighlights(state) {
  chapterWordClearSpellingHighlights(state);
  if (!state?.spellingResults?.length) return;
  const { entries, text } = chapterWordBuildTextIndex(state);
  if (text !== state.spellingText) return;
  state.spellingResults.forEach((match, resultIndex) => {
    match.occurrences.forEach((offset, occurrenceIndex) => {
      const end = offset + match.word.length;
      entries.forEach(entry => {
        const startInRun = Math.max(offset, entry.start);
        const endInRun = Math.min(end, entry.end);
        if (endInRun > startInRun) {
          chapterWordWrapSpellingRange(
            entry.span,
            startInRun - entry.start,
            endInRun - entry.start,
            resultIndex,
            occurrenceIndex
          );
        }
      });
    });
  });
  state.page.classList.add("has-spelling-highlights");
}

function chapterWordPositionSpellingPopup(popup, anchor) {
  if (!popup || !anchor) return;
  const rect = anchor.getBoundingClientRect();
  window.requestAnimationFrame(() => {
    if (popup.hidden) return;
    const bounds = popup.getBoundingClientRect();
    const margin = 8;
    const left = Math.max(margin, Math.min(rect.left, window.innerWidth - bounds.width - margin));
    let top = rect.bottom + margin;
    if (top + bounds.height > window.innerHeight - margin) top = rect.top - bounds.height - margin;
    popup.style.left = `${left}px`;
    popup.style.top = `${Math.max(margin, Math.min(top, window.innerHeight - bounds.height - margin))}px`;
  });
}

export function chapterWordShowSpellingPopup(state, mark) {
  if (chapterWordBuildTextIndex(state).text !== state.spellingText) return;
  const resultIndex = Number(mark.dataset.wordSpellingResult);
  const occurrenceIndex = Number(mark.dataset.wordSpellingOccurrence);
  const match = state.spellingResults[resultIndex];
  if (!match || !Number.isInteger(occurrenceIndex)) return;
  const popup = $("#chapter-word-spelling-popup");
  if (!popup) return;
  const options = match.suggestions
    .map(
      (word, suggestionIndex) => `
        <div class="chapter-spelling-selection-option">
          <button type="button" class="button primary" data-word-spelling-replace="${resultIndex}" data-word-spelling-occurrence="${occurrenceIndex}" data-word-spelling-suggestion="${suggestionIndex}">แทนคำนี้ด้วย “${escapeHTML(word)}”</button>
          <button type="button" class="button" data-word-spelling-replace="${resultIndex}" data-word-spelling-replace-all data-word-spelling-suggestion="${suggestionIndex}">แทนทั้งหมด ${match.occurrences.length} จุด</button>
        </div>`
    )
    .join("");
  popup.innerHTML = `<div class="chapter-spelling-selection-heading">สงสัยว่า “${escapeHTML(match.word)}” สะกดผิด</div><div class="chapter-spelling-selection-options">${options}</div>`;
  popup.hidden = false;
  chapterWordPositionSpellingPopup(popup, mark);
}

export function chapterWordClearSpellReview(state, message = "") {
  if (!state) return;
  state.spellingGeneration = (state.spellingGeneration || 0) + 1;
  if (state.spellingTask) {
    if (state.spellingTaskIsIdle && typeof window.cancelIdleCallback === "function")
      window.cancelIdleCallback(state.spellingTask);
    else window.clearTimeout(state.spellingTask);
  }
  state.spellingTask = 0;
  state.spellingTaskIsIdle = false;
  state.spellingResults = [];
  state.spellingText = "";
  state.spellingNavigation = null;
  chapterWordClearSpellingHighlights(state);
  const button = $("#chapter-word-spellcheck");
  if (button) {
    button.textContent = "ตรวจคำผิด";
    button.setAttribute("aria-pressed", "false");
  }
  const status = $("#chapter-word-editor-tools .chapter-word-editor-status");
  if (status && message) status.textContent = message;
  chapterWordRenderSpellingResults(state);
}

export function chapterWordGoToSpellingResult(state, resultIndex) {
  const match = state?.spellingResults?.[resultIndex];
  if (!state || !match || chapterWordBuildTextIndex(state).text !== state.spellingText) return;
  const previous = state.spellingNavigation;
  const occurrenceIndex =
    previous?.resultIndex === resultIndex ? (previous.occurrenceIndex + 1) % match.occurrences.length : 0;
  const offset = match.occurrences[occurrenceIndex];
  const end = offset + match.word.length;
  const { entries } = chapterWordBuildTextIndex(state);
  const first = entries.find(entry => offset >= entry.start && offset < entry.end);
  const last = [...entries].reverse().find(entry => end > entry.start && end <= entry.end);
  if (!first || !last) return;
  const startPoint = chapterWordTextPoint(first.span, offset - first.start);
  const endPoint = chapterWordTextPoint(last.span, end - last.start);
  const range = document.createRange();
  range.setStart(startPoint.node, startPoint.offset);
  range.setEnd(endPoint.node, endPoint.offset);
  state.page.focus();
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
  state.savedSelection = range.cloneRange();
  state.selectAllActive = false;
  state.spellingNavigation = { resultIndex, occurrenceIndex };
  first.span.scrollIntoView({ block: "center", inline: "nearest", behavior: "smooth" });
  const mark = state.page.querySelector(
    `mark[data-word-spelling-result="${resultIndex}"][data-word-spelling-occurrence="${occurrenceIndex}"]`
  );
  if (mark) chapterWordShowSpellingPopup(state, mark);
  chapterWordUpdateFormatControls(state);
}

export function chapterWordReplaceSpellingRange(state, start, end, replacement) {
  const index = chapterWordBuildTextIndex(state);
  const first = index.entries.find(entry => start >= entry.start && start < entry.end);
  const last = [...index.entries].reverse().find(entry => end > entry.start && end <= entry.end);
  if (!first || !last) return false;
  const range = document.createRange();
  const startPoint = chapterWordTextPoint(first.span, start - first.start);
  const endPoint = chapterWordTextPoint(last.span, end - last.start);
  range.setStart(startPoint.node, startPoint.offset);
  range.setEnd(endPoint.node, endPoint.offset);
  const replacementContents = chapterWordCreateEditableRunContents(
    replacement,
    JSON.parse(first.span.dataset.docxFontSlots || "{}"),
    first.span.dataset.docxEastAsiaLanguage || "",
    JSON.parse(first.span.dataset.docxScriptFormatting || "{}")
  );
  const lastInsertedNode = replacementContents.lastChild;
  range.deleteContents();
  const insertionPoint = chapterWordTextPoint(
    first.span,
    Math.min(start - first.start, chapterWordReadEditableRunText(first.span).length)
  );
  range.setStart(insertionPoint.node, insertionPoint.offset);
  range.collapse(true);
  range.insertNode(replacementContents);
  if (lastInsertedNode) range.setStartAfter(lastInsertedNode);
  range.collapse(true);
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
  state.savedSelection = range.cloneRange();
  state.selectAllActive = false;
  first.span.focus();
  return true;
}

export function chapterWordApproveSpellingResult(state, resultIndex) {
  const match = state?.spellingResults?.[resultIndex];
  const word = match?.word.trim();
  if (!state || !word) return;
  if (!(state.approvedSpellingWords instanceof Set)) state.approvedSpellingWords = new Set();
  state.approvedSpellingWords.add(word.normalize("NFC").toLocaleLowerCase("th"));
  state.spellingResults = state.spellingResults.filter((_, index) => index !== resultIndex);
  chapterWordRenderSpellingResults(state);
  chapterWordApplySpellingHighlights(state);
  const status = state.editing
    ? $("#chapter-word-editor-tools .chapter-word-editor-status")
    : $("#chapter-word-preview-note");
  if (status) status.textContent = `ยืนยันว่า “${word}” ถูกต้องแล้ว`;
}

function chapterWordRenderSpellingResults(state) {
  const results = state.spellingResults || [];
  const panel = $("#chapter-word-spelling-results");
  if (!panel) return;
  panel.hidden = !results.length;
  if (!results.length) {
    panel.replaceChildren();
    return;
  }
  panel.innerHTML = results
    .slice(0, 20)
    .map(
      (match, index) => `
        <div class="chapter-word-spelling-item">
          <button type="button" class="button" data-word-spelling-go="${index}" aria-label="ไปยังคำที่สงสัยว่า ${escapeHTML(match.word)}">ไปยัง “${escapeHTML(match.word)}”</button><span>พบ ${match.occurrences.length} จุด</span>
          ${match.suggestions
            .slice(0, 3)
            .map(
              (word, suggestionIndex) =>
                `<button type="button" class="button" data-word-spelling-replace="${index}" data-word-spelling-suggestion="${suggestionIndex}">แทนด้วย “${escapeHTML(word)}”</button>`
            )
            .join("")}
          <button type="button" class="button" data-word-spelling-approve="${index}" aria-label="ยืนยันว่า ${escapeHTML(match.word)} ถูกต้องแล้ว">คำนี้ถูกต้องแล้ว</button>
        </div>`
    )
    .join("");
}

export function chapterWordStartSpellingCheck() {
  const state = wordSession.state;
  const button = $("#chapter-word-spellcheck");
  const status = state?.editing
    ? $("#chapter-word-editor-tools .chapter-word-editor-status")
    : $("#chapter-word-preview-note");
  if (!state || !button) return;
  if (button.getAttribute("aria-pressed") === "true") {
    chapterWordClearSpellReview(state);
    if (status) status.textContent = "ปิดการตรวจคำผิดแล้ว";
    return;
  }
  chapterWordClearSpellingHighlights(state);
  state.spellingResults = [];
  state.spellingText = "";
  state.spellingNavigation = null;
  chapterWordRenderSpellingResults(state);
  const segmenters = getSpellingSegmenters();
  if (!segmenters) {
    if (status) status.textContent = "เบราว์เซอร์นี้ไม่รองรับการแบ่งคำเพื่อตรวจสะกด";
    return;
  }
  if (!data?.spellingDictionary?.entries.length) {
    if (status) status.textContent = "เพิ่มคำสะกดถูกต้องในคลังคำศัพท์ก่อน";
    return;
  }
  const { text } = chapterWordBuildTextIndex(state);
  if (!text.trim()) {
    if (status) status.textContent = "เอกสารนี้ยังไม่มีข้อความให้ตรวจ";
    return;
  }
  const index = createSpellingDictionaryIndex(segmenters);
  const generation = (state.spellingGeneration || 0) + 1;
  state.spellingGeneration = generation;
  const iterator = segmenters.words.segment(text)[Symbol.iterator]();
  const tokenBuffer = [];
  const matchGroups = new Map();
  let iteratorFinished = false;
  let totalOccurrences = 0;
  button.textContent = "ปิดตรวจคำผิด";
  button.setAttribute("aria-pressed", "true");
  if (status) status.textContent = "กำลังตรวจคำในเอกสาร Word…";
  const processChunk = deadline => {
    state.spellingTask = 0;
    state.spellingTaskIsIdle = false;
    let processed = 0;
    while (
      processed < 200 &&
      (processed === 0 || !deadline || deadline.didTimeout || deadline.timeRemaining() > 3)
    ) {
      while (tokenBuffer.length < 12 && !iteratorFinished) {
        const next = iterator.next();
        if (next.done) iteratorFinished = true;
        else tokenBuffer.push(next.value);
      }
      if (!tokenBuffer.length) break;
      processed++;
      const part = tokenBuffer[0];
      if (!part.isWordLike || part.segment.length > 160) {
        tokenBuffer.shift();
        continue;
      }
      const { best, consumedSegments } = findChapterSpellingTokenMatch(tokenBuffer, segmenters, index);
      const approvedWord = best?.word.normalize("NFC").toLocaleLowerCase("th");
      if (best && !state.approvedSpellingWords?.has(approvedWord)) {
        totalOccurrences++;
        const group = matchGroups.get(best.word);
        if (group) group.occurrences.push(best.index);
        else
          matchGroups.set(best.word, {
            word: best.word,
            distance: best.distance,
            suggestions: best.suggestions,
            occurrences: [best.index],
          });
      }
      tokenBuffer.splice(0, consumedSegments);
    }
    if (generation !== state.spellingGeneration) return;
    if (!iteratorFinished || tokenBuffer.length) {
      if (typeof window.requestIdleCallback === "function") {
        state.spellingTask = window.requestIdleCallback(processChunk, { timeout: 50 });
        state.spellingTaskIsIdle = true;
      } else state.spellingTask = window.setTimeout(() => processChunk(null), 20);
      return;
    }
    state.spellingResults = [...matchGroups.values()];
    state.spellingText = text;
    if (status)
      status.textContent = totalOccurrences
        ? `ตรวจเสร็จแล้ว พบ ${totalOccurrences} จุด จาก ${state.spellingResults.length} รูปคำ`
        : "ตรวจเสร็จแล้ว ไม่พบคำที่ใกล้เคียงกับคำในคลัง";
    chapterWordRenderSpellingResults(state);
    chapterWordApplySpellingHighlights(state);
  };
  if (typeof window.requestIdleCallback === "function") {
    state.spellingTask = window.requestIdleCallback(processChunk, { timeout: 50 });
    state.spellingTaskIsIdle = true;
  } else state.spellingTask = window.setTimeout(() => processChunk(null), 20);
}
