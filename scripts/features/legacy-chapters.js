import { data } from "../app/session.js";
import { sectionSaver } from "../data/save.js";
import {
  createSpellingDictionaryIndex,
  findChapterSpellingTokenMatch,
  getSpellingSegmenters,
} from "./vocabulary.js";
import { chapterFontFamilyOptions } from "./word/fonts.js";
import { requestDeleteConfirmation } from "../ui/dialogs.js";
import { $, escapeHTML } from "../ui/dom.js";

const save = sectionSaver("chapters");

// Preserved for legacy projects. The active editor is loaded separately.
let refreshChapters;
export function bindLegacyWriter(render) {
  refreshChapters = render;
}

let spellingScanTask = 0;
let spellingScanTaskIsIdle = false;
let spellingScanGeneration = 0;
let chapterSpellingResults = [];
let chapterSpellingText = "";
let activeChapterId = null;
let chapterPageRanges = [];
let chapterPageMeasureTextarea = null;
let chapterContentFormatting = [];
let chapterFormattingSelection = null;
let chapterPendingTextEdit = null;
let chapterPendingFormattingEdit = null;
let chapterPendingFormattingReplacements = null;
let chapterPendingPastedFormatting = null;
let chapterSelectAllActive = false;
let chapterWholeDocumentMode = false;
let chapterPageReflowTimer = 0;
let chapterPendingReflowFromPage = 0;
const chapterUndoHistory = new Map();
const chapterFontSizeOptions = new Set([8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 72]);
const chapterFontSizeToPixels = pointSize => (Number(pointSize) * 4) / 3;

function chapterFontSizeToPoints(pixelSize) {
  const points = (Number(pixelSize) * 3) / 4;
  return [...chapterFontSizeOptions].find(size => Math.abs(size - points) < 0.01) ?? null;
}

function isValidChapterFontSizePixels(size) {
  return Number.isFinite(Number(size)) && Number(size) > 0 && Number(size) <= 200;
}

export function renderLegacyChapters() {
  if (!data.chapters.some(chapter => chapter.id === activeChapterId))
    activeChapterId = data.chapters[0]?.id || null;
  $("#chapter-count").textContent = `${data.chapters.length} ตอน`;
  $("#chapter-list").innerHTML = data.chapters.length
    ? data.chapters
        .map(
          (chapter, index) => `
    <button type="button" class="${chapter.id === activeChapterId ? "active" : ""}" data-select-chapter="${escapeHTML(chapter.id)}">
      <span class="chapter-name">${escapeHTML(chapter.title || `ตอนที่ ${index + 1}`)}</span><small>${(chapter.content || "").length.toLocaleString("th-TH")} อักขระ</small>
    </button>`
        )
        .join("")
    : `<div class="chapter-empty">ยังไม่มีตอน<br>กด “เพิ่มตอน” เพื่อเริ่มเขียน</div>`;
  const chapter = data.chapters.find(item => item.id === activeChapterId);
  $("#add-chapter").hidden = Boolean(chapter);
  chapterContentFormatting = normalizeChapterContentFormatting(
    chapter?.contentFormatting,
    chapter?.content?.length || 0
  );
  if (chapter) chapter.contentFormatting = chapterContentFormatting.map(range => ({ ...range }));
  chapterFormattingSelection = null;
  chapterSelectAllActive = false;
  chapterWholeDocumentMode = false;
  chapterPendingTextEdit = null;
  chapterPendingFormattingEdit = null;
  chapterPendingFormattingReplacements = null;
  $("#chapter-editor").innerHTML = chapter
    ? `
    <div class="chapter-editor-toolbar">
      <div class="field chapter-title-field"><label for="chapter-title">ชื่อตอน</label><input id="chapter-title" data-chapter-field="title" value="${escapeHTML(chapter.title)}" placeholder="เช่น ตอนที่ 1 · จุดเริ่มต้น"></div>
      <div class="chapter-editor-actions"><button type="button" class="button primary" data-add-chapter-inline>＋ เพิ่มตอน</button><button type="button" class="button" id="check-chapter-spelling" aria-pressed="false">ตรวจคำผิด</button><button type="button" class="button" id="open-chapter-reader">โหมดอ่าน</button></div>
    </div>
    <div class="chapter-spelling-status" id="chapter-spelling-status" role="status" aria-live="polite"></div>
    <div class="chapter-format-toolbar" role="toolbar" aria-label="เครื่องมือจัดรูปแบบข้อความ">
      <div class="chapter-format-controls">
        <div class="chapter-format-font-control"><select id="chapter-font-family" aria-label="เลือกแบบอักษร">
          <option value="Sarabun">Sarabun</option><option value="Noto Sans Thai">Noto Sans Thai</option><option value="Leelawadee UI">Leelawadee UI</option><option value="Arial">Arial</option><option value="Aptos">Aptos</option><option value="Calibri">Calibri</option><option value="Times New Roman">Times New Roman</option><option value="Tahoma">Tahoma</option><option value="Verdana">Verdana</option><option value="Georgia">Georgia</option><option value="Cordia New">Cordia New</option><option value="TH Sarabun New">TH Sarabun New</option><option value="TH SarabunPSK">TH SarabunPSK</option><option value="Angsana New">Angsana New</option><option value="Browallia New">Browallia New</option>
        </select></div>
        <div class="chapter-format-size-control"><select id="chapter-font-size" aria-label="ขนาดตัวอักษร (pt)">
          <option value="">—</option><option value="8">8</option><option value="9">9</option><option value="10">10</option><option value="10.5">10.5</option><option value="11">11</option><option value="12" selected>12</option><option value="14">14</option><option value="16">16</option><option value="18">18</option><option value="20">20</option><option value="22">22</option><option value="24">24</option><option value="26">26</option><option value="28">28</option><option value="36">36</option><option value="48">48</option><option value="72">72</option>
        </select></div>
        <button type="button" class="button chapter-format-button" id="chapter-format-bold" data-chapter-format="bold" aria-label="ตัวหนา" aria-pressed="false"><strong>B</strong></button>
        <button type="button" class="button chapter-format-button" id="chapter-format-italic" data-chapter-format="italic" aria-label="ตัวเอียง" aria-pressed="false"><em>I</em></button>
      </div>
      <span class="chapter-format-status" id="chapter-format-status" role="status" aria-live="polite">ลากเลือกข้อความในหน้าเดียวเพื่อจัดรูปแบบ</span>
    </div>
    <div class="field"><label class="chapter-content-label" for="chapter-content-highlight"><span>เนื้อหานิยาย</span><span class="chapter-page-count" id="chapter-page-count" aria-live="polite">1 หน้า</span></label><div class="spelling-editor-wrap"><div class="chapter-content-viewport"><div class="chapter-content-pages" id="chapter-content-highlight" contenteditable="true" spellcheck="false" role="textbox" aria-multiline="true" aria-label="เนื้อหานิยายแบ่งหน้ากระดาษ"></div></div><textarea id="chapter-content" data-chapter-field="content" class="chapter-content-source" spellcheck="false" hidden aria-hidden="true">${escapeHTML(chapter.content)}</textarea><div class="chapter-spelling-selection" id="chapter-spelling-selection" role="region" aria-label="คำแนะนำการแก้คำสะกด" aria-live="polite" hidden></div></div></div>
    <div class="spelling-alert" id="chapter-spelling-alert" hidden><span id="chapter-spelling-summary"></span></div>
    <div class="chapter-editor-footer"><span id="chapter-character-count">${(chapter.content || "").length.toLocaleString("th-TH")} อักขระ</span><button type="button" class="button delete-button" id="delete-chapter">ลบตอนนี้</button></div>
    <section class="chapter-reading-view" id="chapter-reading-view" role="dialog" aria-modal="true" aria-labelledby="chapter-reader-title" hidden>
      <header class="chapter-reader-toolbar"><span class="chapter-reader-toolbar-label">โหมดอ่าน</span><button type="button" class="button" id="close-chapter-reader">กลับหน้าเขียน</button></header>
      <div class="chapter-reader-main"><h1 class="chapter-reader-title" id="chapter-reader-title" tabindex="-1"></h1><div class="chapter-reader-content" id="chapter-reader-content"></div></div>
    </section>`
    : `<div class="empty-note">เพิ่มตอนใหม่เพื่อเริ่มเขียนเนื้อหานิยาย</div>`;
  const textarea = $("#chapter-content");
  if (textarea) {
    resizeChapterContent(textarea);
  }
  updateChapterFormattingToolbar();
}

export function resetLegacyPagination() {
  if (chapterPageReflowTimer) {
    clearTimeout(chapterPageReflowTimer);
    chapterPageReflowTimer = 0;
    chapterPendingReflowFromPage = 0;
  }
  cancelSpellingScan();
}

function chapterPageFits(text, start = 0) {
  const wrapper = $("#chapter-content-highlight")?.closest(".spelling-editor-wrap");
  if (!wrapper) return true;
  if (!chapterPageMeasureTextarea || !chapterPageMeasureTextarea.isConnected) {
    chapterPageMeasureTextarea = document.createElement("div");
    chapterPageMeasureTextarea.className = "chapter-page-input spelling-editor-input chapter-page-measure";
    chapterPageMeasureTextarea.tabIndex = -1;
    chapterPageMeasureTextarea.setAttribute("aria-hidden", "true");
    wrapper.append(chapterPageMeasureTextarea);
  }
  const ranges = chapterContentFormatting
    .filter(range => range.end > start && range.start < start + text.length)
    .map(range => ({
      ...range,
      start: Math.max(0, range.start - start),
      end: Math.min(text.length, range.end - start),
    }));
  chapterPageMeasureTextarea.innerHTML = renderChapterFormattedText(text, ranges);
  return chapterPageMeasureTextarea.scrollHeight <= chapterPageMeasureTextarea.clientHeight + 1;
}

function splitChapterTextRangeIntoPages(text, rangeStart, rangeEnd) {
  if (rangeStart >= rangeEnd)
    return [{ start: rangeStart, end: rangeEnd, text: text.slice(rangeStart, rangeEnd) }];
  const boundaries = [];
  const rangeText = text.slice(rangeStart, rangeEnd);
  if (typeof Intl.Segmenter === "function") {
    const segmenter = new Intl.Segmenter("th", { granularity: "word" });
    for (const part of segmenter.segment(rangeText))
      boundaries.push(rangeStart + part.index + part.segment.length);
  } else {
    let offset = rangeStart;
    for (const character of Array.from(rangeText)) {
      offset += character.length;
      boundaries.push(offset);
    }
  }
  if (boundaries[boundaries.length - 1] !== rangeEnd) boundaries.push(rangeEnd);
  const pages = [];
  let start = rangeStart;
  let firstBoundary = 0;
  while (start < rangeEnd) {
    while (firstBoundary < boundaries.length && boundaries[firstBoundary] <= start) firstBoundary++;
    let low = firstBoundary;
    let high = boundaries.length - 1;
    let bestBoundary = -1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      if (chapterPageFits(text.slice(start, boundaries[middle]), start)) {
        bestBoundary = middle;
        low = middle + 1;
      } else high = middle - 1;
    }
    let end;
    if (bestBoundary >= firstBoundary) {
      end = boundaries[bestBoundary];
      firstBoundary = bestBoundary + 1;
    } else {
      const graphemeEnds = [];
      if (typeof Intl.Segmenter === "function") {
        const segmenter = new Intl.Segmenter("th", { granularity: "grapheme" });
        for (const part of segmenter.segment(text.slice(start, rangeEnd)))
          graphemeEnds.push(start + part.index + part.segment.length);
      } else {
        let offset = start;
        for (const character of Array.from(text.slice(start, rangeEnd))) {
          offset += character.length;
          graphemeEnds.push(offset);
        }
      }
      let graphemeLow = 0;
      let graphemeHigh = graphemeEnds.length - 1;
      let bestGrapheme = -1;
      while (graphemeLow <= graphemeHigh) {
        const middle = (graphemeLow + graphemeHigh) >> 1;
        if (chapterPageFits(text.slice(start, graphemeEnds[middle]), start)) {
          bestGrapheme = middle;
          graphemeLow = middle + 1;
        } else graphemeHigh = middle - 1;
      }
      end = graphemeEnds[Math.max(0, bestGrapheme)] || start + 1;
      while (firstBoundary < boundaries.length && boundaries[firstBoundary] <= end) firstBoundary++;
    }
    pages.push({ start, end, text: text.slice(start, end) });
    start = end;
  }
  return pages;
}

function splitChapterContentIntoPages(text) {
  if (!text) return [{ start: 0, end: 0, text: "" }];
  return splitChapterTextRangeIntoPages(text, 0, text.length);
}

function updateChapterPageRangesFromEditors() {
  const pages = $("#chapter-content-highlight");
  if (!pages) return;
  let offset = 0;
  chapterPageRanges = [...pages.querySelectorAll("[data-chapter-page]")].map((editor, index) => {
    const text = chapterEditableNodeText(editor);
    const range = { start: offset, end: offset + text.length, text };
    editor.dataset.chapterPage = String(index);
    editor.setAttribute("aria-label", `เนื้อหานิยาย หน้า ${index + 1}`);
    offset = range.end;
    return range;
  });
  const pageLabel = $("#chapter-page-count");
  if (pageLabel) pageLabel.textContent = `${chapterPageRanges.length.toLocaleString("th-TH")} หน้า`;
}

function chapterEditableNodeText(node) {
  if (node.nodeType === Node.TEXT_NODE) return node.nodeValue;
  if (node.nodeType !== Node.ELEMENT_NODE) return "";
  if (node.tagName === "BR") return "\n";
  let text = "";
  for (const child of node.childNodes) {
    const isBlock = child.nodeType === Node.ELEMENT_NODE && ["DIV", "P"].includes(child.tagName);
    if (isBlock && text && !text.endsWith("\n")) text += "\n";
    text += chapterEditableNodeText(child);
    if (isBlock && text && !text.endsWith("\n")) text += "\n";
  }
  return text.replace(/\u200b/g, "");
}

function guardChapterPageTrailingWhitespace(editor) {
  if (!/[ \t]$/.test(chapterEditableNodeText(editor))) return;
  const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
  let node;
  let lastNode = null;
  while ((node = walker.nextNode())) lastNode = node;
  if (!lastNode?.nodeValue.endsWith("\u200b")) editor.append(document.createTextNode("\u200b"));
}

function restoreChapterPageTrailingWhitespace(editor, expectedText) {
  const currentText = chapterEditableNodeText(editor);
  const missing = expectedText.slice(currentText.length);
  if (expectedText.startsWith(currentText) && /^[ \t]+$/.test(missing)) {
    editor.append(document.createTextNode(missing + "\u200b"));
  }
}

function getChapterContentEditableText() {
  const pages = $("#chapter-content-highlight");
  return pages ? [...pages.querySelectorAll("[data-chapter-page]")].map(chapterEditableNodeText).join("") : "";
}

function chapterContentEditableSelection() {
  const root = $("#chapter-content-highlight");
  const selection = window.getSelection();
  if (
    !root ||
    !selection ||
    !selection.rangeCount ||
    !root.contains(selection.anchorNode) ||
    !root.contains(selection.focusNode)
  )
    return null;
  const pointOffset = (node, offset) => {
    if (node === root) {
      let total = 0;
      const containers = [...root.querySelectorAll("[data-chapter-page-container]")];
      for (let index = 0; index < Math.min(offset, containers.length); index++) {
        total += chapterEditableNodeText(containers[index].querySelector("[data-chapter-page]")).length;
      }
      return total;
    }
    const element = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    const editor = element?.closest("[data-chapter-page]");
    if (!editor) return null;
    const page = chapterPageRanges[Number(editor.dataset.chapterPage)];
    if (!page) return null;
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.setEnd(node, offset);
    return page.start + range.toString().replace(/\u200b/g, "").length;
  };
  const anchor = pointOffset(selection.anchorNode, selection.anchorOffset);
  const focus = pointOffset(selection.focusNode, selection.focusOffset);
  if (!Number.isInteger(anchor) || !Number.isInteger(focus)) return null;
  return { start: Math.min(anchor, focus), end: Math.max(anchor, focus) };
}

function setChapterContentEditableSelection(start, end, focus = false) {
  const root = $("#chapter-content-highlight");
  if (!root) return;
  const pointAt = (globalOffset, preferPrevious) => {
    let pageIndex = chapterPageRanges.findIndex((page, index) =>
      preferPrevious
        ? globalOffset <= page.end && (globalOffset > page.start || index === 0)
        : globalOffset < page.end || index === chapterPageRanges.length - 1
    );
    if (pageIndex < 0) pageIndex = chapterPageRanges.length - 1;
    const page = chapterPageRanges[pageIndex];
    const editor = root.querySelector(`[data-chapter-page="${pageIndex}"]`);
    if (!page || !editor) return null;
    const target = Math.max(0, Math.min(page.text.length, globalOffset - page.start));
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
    if (target === page.text.length && page.text.endsWith("\n")) {
      let lastTextNode = null;
      let currentTextNode;
      while ((currentTextNode = walker.nextNode())) lastTextNode = currentTextNode;
      if (lastTextNode?.textContent.endsWith("\u200b"))
        return { node: lastTextNode, offset: lastTextNode.textContent.length - 1 };
      walker.currentNode = editor;
    }
    let cursor = 0;
    let node;
    while ((node = walker.nextNode())) {
      const text = node.textContent;
      const visibleText = text.replace(/\u200b/g, "");
      const next = cursor + visibleText.length;
      if (target <= next) {
        let offset = 0;
        let visibleOffset = cursor;
        while (offset < text.length && visibleOffset < target) {
          if (text[offset] !== "\u200b") visibleOffset++;
          offset++;
        }
        if (target === next && text.endsWith("\u200b")) offset = text.length - 1;
        return { node, offset };
      }
      cursor = next;
    }
    return { node: editor, offset: editor.childNodes.length };
  };
  const collapsed = start === end;
  const startPoint = pointAt(start, false);
  const endPoint = pointAt(end, !collapsed);
  if (!startPoint || !endPoint) return;
  const range = document.createRange();
  range.setStart(startPoint.node, startPoint.offset);
  range.setEnd(endPoint.node, endPoint.offset);
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
  if (focus) root.focus({ preventScroll: true });
}

function chapterPageTextPointAt(editor, target, preferNext = false) {
  const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
  let cursor = 0;
  let node;
  while ((node = walker.nextNode())) {
    const text = node.textContent || "";
    const next = cursor + text.replace(/\u200b/g, "").length;
    if (target === cursor && preferNext) {
      let offset = 0;
      while (offset < text.length && text[offset] === "\u200b") offset++;
      return offset < text.length ? { node, offset } : null;
    }
    if (target < next || (target === next && !preferNext)) {
      let offset = 0;
      let visibleOffset = cursor;
      while (offset < text.length && visibleOffset < target) {
        if (text[offset] !== "\u200b") visibleOffset++;
        offset++;
      }
      if (target === next && text.endsWith("\u200b")) offset = text.length - 1;
      return { node, offset };
    }
    cursor = next;
  }
  return null;
}

function setChapterVisualCaretAffinity(editor, clientX, clientY) {
  const selection = window.getSelection();
  if (!editor || !selection?.isCollapsed || !selection.rangeCount) return;
  const caretRect = selection.getRangeAt(0).getBoundingClientRect();
  if (
    caretRect.height > 0 &&
    clientY >= caretRect.top - 2 &&
    clientY <= caretRect.bottom + 2 &&
    Math.abs(caretRect.left - clientX) <= 48
  )
    return;
  const page = chapterPageRanges[Number(editor.dataset.chapterPage)];
  if (!page) return;
  let closest = null;
  let closestScore = Infinity;
  let parts;
  if (typeof Intl.Segmenter === "function") {
    parts = [...new Intl.Segmenter("th", { granularity: "grapheme" }).segment(page.text)];
  } else {
    parts = [];
    let index = 0;
    for (const segment of Array.from(page.text)) {
      parts.push({ index, segment });
      index += segment.length;
    }
  }
  for (const part of parts) {
    if (/^\s+$/.test(part.segment)) continue;
    const startPoint = chapterPageTextPointAt(editor, part.index);
    const endPoint = chapterPageTextPointAt(editor, part.index + part.segment.length);
    if (!startPoint || !endPoint) continue;
    const range = document.createRange();
    range.setStart(startPoint.node, startPoint.offset);
    range.setEnd(endPoint.node, endPoint.offset);
    const rect = range.getBoundingClientRect();
    if (!rect.width || !rect.height) continue;
    const verticalDistance = Math.max(rect.top - clientY, 0, clientY - rect.bottom);
    if (verticalDistance > 2) continue;
    const horizontalDistance = Math.max(rect.left - clientX, 0, clientX - rect.right);
    const score = verticalDistance * 1000 + horizontalDistance;
    if (score < closestScore) {
      closest = { part, rect, horizontalDistance };
      closestScore = score;
    }
  }
  if (!closest || closest.horizontalDistance > 48) return;
  const preferNext = clientX < (closest.rect.left + closest.rect.right) / 2;
  const offset = closest.part.index + (preferNext ? 0 : closest.part.segment.length);
  const caretPoint = chapterPageTextPointAt(editor, offset, preferNext);
  if (!caretPoint || caretPoint.node.nodeType !== Node.TEXT_NODE) return;
  let caretNode = caretPoint.node;
  let caretOffset = caretPoint.offset;
  if (caretPoint.offset > 0 && caretPoint.offset < caretPoint.node.textContent.length) {
    const nextNode = caretNode.splitText(caretOffset);
    caretNode = preferNext ? nextNode : caretNode;
    caretOffset = preferNext ? 0 : caretNode.textContent.length;
  }
  const range = document.createRange();
  range.setStart(caretNode, Math.min(caretOffset, caretNode.textContent.length));
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
  const globalOffset = page.start + offset;
  chapterFormattingSelection = { start: globalOffset, end: globalOffset, pageIndex: 0, allPages: false };
  chapterSelectAllActive = false;
  updateChapterFormattingToolbar();
}

function moveChapterCaretBeforeTrailingGuard() {
  const selection = window.getSelection();
  const node = selection?.anchorNode;
  if (
    !selection?.isCollapsed ||
    node?.nodeType !== Node.TEXT_NODE ||
    selection.anchorOffset === 0 ||
    node.nodeValue[selection.anchorOffset - 1] !== "\u200b"
  )
    return;
  const range = document.createRange();
  range.setStart(node, selection.anchorOffset - 1);
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
}

function activeChapterContentPage() {
  const root = $("#chapter-content-highlight");
  const anchor = window.getSelection()?.anchorNode;
  const element = anchor?.nodeType === Node.ELEMENT_NODE ? anchor : anchor?.parentElement;
  return element?.closest("[data-chapter-page]") || root?.querySelector("[data-chapter-page]") || null;
}

function chapterPageSelection(editor) {
  return chapterContentEditableSelection();
}

function normalizeChapterContentFormatting(ranges, textLength) {
  if (!Array.isArray(ranges) || !Number.isInteger(textLength) || textLength < 1) return [];
  const normalized = ranges
    .filter(range => range && Number.isInteger(range.start) && Number.isInteger(range.end))
    .map(range => {
      const item = {
        start: Math.max(0, Math.min(textLength, range.start)),
        end: Math.max(0, Math.min(textLength, range.end)),
      };
      if (chapterFontFamilyOptions.has(range.fontFamily)) item.fontFamily = range.fontFamily;
      if (isValidChapterFontSizePixels(range.fontSize)) item.fontSize = Number(range.fontSize);
      if (range.bold === true) item.bold = true;
      if (range.italic === true) item.italic = true;
      return item;
    })
    .filter(range => range.end > range.start && (range.fontFamily || range.fontSize || range.bold || range.italic))
    .sort((left, right) => left.start - right.start || left.end - right.end);
  const result = [];
  for (const range of normalized) {
    const previous = result[result.length - 1];
    if (previous && range.start < previous.end) range.start = previous.end;
    if (range.end <= range.start) continue;
    if (
      previous &&
      previous.end === range.start &&
      previous.fontFamily === range.fontFamily &&
      previous.fontSize === range.fontSize &&
      previous.bold === range.bold &&
      previous.italic === range.italic
    )
      previous.end = range.end;
    else result.push(range);
  }
  return result;
}

function chapterFormattingMarkup(text, format) {
  const styles = [];
  if (format.fontFamily && chapterFontFamilyOptions.has(format.fontFamily))
    styles.push(`font-family:${JSON.stringify(format.fontFamily)},sans-serif`);
  if (isValidChapterFontSizePixels(format.fontSize)) styles.push(`font-size:${format.fontSize}px`);
  if (format.bold) styles.push("font-weight:700");
  if (format.italic) styles.push("font-style:italic");
  const content = escapeHTML(text);
  return styles.length ? `<span style="${escapeHTML(styles.join(";"))}">${content}</span>` : content;
}

function renderChapterFormattedText(text, ranges) {
  const formatting = normalizeChapterContentFormatting(ranges, text.length);
  let html = "";
  let cursor = 0;
  for (const range of formatting) {
    html += escapeHTML(text.slice(cursor, range.start));
    html += chapterFormattingMarkup(text.slice(range.start, range.end), range);
    cursor = range.end;
  }
  return html + escapeHTML(text.slice(cursor));
}

function chapterClipboardHtml(text, ranges) {
  const content = renderChapterFormattedText(text, ranges)
    .replace(/\t/g, "&#9;")
    .replace(/ {2,}/g, spaces => "&nbsp;".repeat(spaces.length))
    .replace(/\n/g, "<br>");
  return `<html><head><meta charset="utf-8"></head><body><div style="font-family:&quot;Leelawadee UI&quot;,sans-serif;font-size:12pt;white-space:pre-wrap">${content}</div></body></html>`;
}

function chapterClipboardFontFamily(value) {
  if (!value) return null;
  const names = String(value).split(",");
  for (const name of names) {
    const candidate = name.trim().replace(/^["']|["']$/g, "");
    const match = [...chapterFontFamilyOptions].find(
      family => family.toLocaleLowerCase() === candidate.toLocaleLowerCase()
    );
    if (match) return match;
  }
  return null;
}

function chapterClipboardFontSize(value, parentSize = 16) {
  const match = String(value || "")
    .trim()
    .match(/^([0-9]+(?:\.[0-9]+)?)(px|pt|em|rem|%)?$/i);
  if (!match) return null;
  const amount = Number(match[1]);
  const unit = (match[2] || "px").toLowerCase();
  const pixels =
    unit === "pt"
      ? (amount * 4) / 3
      : unit === "em"
        ? amount * parentSize
        : unit === "rem"
          ? amount * 16
          : unit === "%"
            ? (amount * parentSize) / 100
            : amount;
  return isValidChapterFontSizePixels(pixels) ? pixels : null;
}

function parseChapterClipboardHtml(html) {
  const documentCopy = new DOMParser().parseFromString(html, "text/html");
  const text = "";
  const ranges = [];
  let output = text;
  const blockTags = new Set([
    "ADDRESS",
    "ARTICLE",
    "BLOCKQUOTE",
    "DD",
    "DIV",
    "DL",
    "DT",
    "H1",
    "H2",
    "H3",
    "H4",
    "H5",
    "H6",
    "LI",
    "OL",
    "P",
    "PRE",
    "SECTION",
    "TABLE",
    "TBODY",
    "TD",
    "TFOOT",
    "TH",
    "THEAD",
    "TR",
    "UL",
  ]);
  const ignoredTags = new Set(["SCRIPT", "STYLE", "META", "LINK", "HEAD", "TITLE", "XML"]);
  let hasTextBlock = false;
  const addText = (value, format) => {
    const normalized = value.replace(/\u00a0/g, " ");
    if (!normalized) return;
    const start = output.length;
    output += normalized;
    if (Object.keys(format).length) ranges.push({ start, end: output.length, ...format });
  };
  const appendNode = (node, inherited = {}) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const value = node.nodeValue || "";
      const previous = node.previousElementSibling;
      const next = node.nextElementSibling;
      if (
        !value.trim() &&
        ((previous && blockTags.has(previous.tagName)) ||
          (next && blockTags.has(next.tagName)) ||
          previous?.tagName === "BR" ||
          next?.tagName === "BR")
      )
        return;
      addText(value, inherited);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const tag = node.tagName.toUpperCase();
    if (ignoredTags.has(tag)) return;
    const isBlock = blockTags.has(tag);
    const startsTextBlock =
      isBlock && ![...node.children].some(child => blockTags.has(child.tagName.toUpperCase()));
    if (startsTextBlock) {
      if (hasTextBlock) addText("\n", inherited);
      hasTextBlock = true;
    }
    const format = { ...inherited };
    const style = node.style;
    const fontFamily = chapterClipboardFontFamily(
      style.fontFamily ||
        style.getPropertyValue("mso-bidi-font-family") ||
        style.getPropertyValue("mso-ascii-font-family") ||
        node.getAttribute("face")
    );
    if (fontFamily) format.fontFamily = fontFamily;
    const fontSize = chapterClipboardFontSize(
      style.fontSize ||
        style.getPropertyValue("mso-bidi-font-size") ||
        style.getPropertyValue("mso-ascii-font-size"),
      inherited.fontSize || 16
    );
    if (fontSize) format.fontSize = fontSize;
    else if (tag === "FONT") {
      const legacySizes = { 1: 8, 2: 10, 3: 12, 4: 14, 5: 18, 6: 24, 7: 36 };
      const pointSize = legacySizes[node.getAttribute("size")];
      if (pointSize) format.fontSize = chapterFontSizeToPixels(pointSize);
    }
    const weight = style.fontWeight || style.getPropertyValue("mso-bidi-font-weight");
    if (
      ["B", "STRONG"].includes(tag) ||
      weight === "bold" ||
      weight === "bolder" ||
      Number.parseInt(weight, 10) >= 600
    )
      format.bold = true;
    else if (weight === "normal" || Number(weight) === 400) delete format.bold;
    const fontStyle = style.fontStyle;
    if (["I", "EM"].includes(tag) || fontStyle === "italic" || fontStyle === "oblique") format.italic = true;
    else if (fontStyle === "normal") delete format.italic;
    if (tag === "BR") {
      addText("\n", inherited);
      return;
    }
    for (const child of node.childNodes) appendNode(child, format);
  };
  for (const child of documentCopy.body.childNodes) appendNode(child, {});
  return {
    text: output,
    ranges: normalizeChapterContentFormatting(ranges, output.length),
  };
}

function applyChapterPastedFormatting(start, end, pastedRanges, textLength) {
  const boundaries = [start, end];
  chapterContentFormatting.forEach(range => boundaries.push(range.start, range.end));
  pastedRanges.forEach(range => boundaries.push(start + range.start, start + range.end));
  const points = [...new Set(boundaries)]
    .filter(point => point >= 0 && point <= textLength)
    .sort((left, right) => left - right);
  const updated = [];
  for (let index = 0; index < points.length - 1; index++) {
    const segmentStart = points[index];
    const segmentEnd = points[index + 1];
    if (segmentEnd <= segmentStart) continue;
    const inPaste = segmentStart >= start && segmentEnd <= end;
    const format = inPaste
      ? pastedRanges.find(range => start + range.start <= segmentStart && start + range.end >= segmentEnd)
      : chapterContentFormatting.find(range => range.start <= segmentStart && range.end >= segmentEnd);
    if (format) {
      const style = { ...format };
      delete style.start;
      delete style.end;
      updated.push({ start: segmentStart, end: segmentEnd, ...style });
    }
  }
  chapterContentFormatting = normalizeChapterContentFormatting(updated, textLength);
}

function adjustChapterFormattingRangesForEdit(ranges, start, end, insertedLength) {
  const delta = insertedLength - (end - start);
  const adjusted = [];
  const add = (range, rangeStart, rangeEnd) => {
    if (rangeEnd > rangeStart) adjusted.push({ ...range, start: rangeStart, end: rangeEnd });
  };
  for (const range of ranges) {
    if (start === end && insertedLength > 0 && range.start < start && range.end === start) {
      add(range, range.start, start + insertedLength);
    } else if (range.end <= start) {
      add(range, range.start, range.end);
    } else if (range.start >= end) {
      add(range, range.start + delta, range.end + delta);
    } else {
      if (range.start < start) add(range, range.start, start);
      if (insertedLength > 0 && range.start <= start && range.end >= end)
        add(range, start, start + insertedLength);
      if (range.end > end) add(range, Math.max(range.start, end) + delta, range.end + delta);
    }
  }
  return normalizeChapterContentFormatting(adjusted, Number.MAX_SAFE_INTEGER);
}

function updateChapterContentFormattingAfterEdit(oldText, newText, edit = null, replacements = null) {
  if (oldText === newText || !chapterContentFormatting.length) return;
  if (Array.isArray(replacements) && replacements.length) {
    for (const replacement of [...replacements].sort((left, right) => right.start - left.start)) {
      chapterContentFormatting = adjustChapterFormattingRangesForEdit(
        chapterContentFormatting,
        replacement.start,
        replacement.end,
        replacement.end - replacement.start + replacement.delta
      );
    }
    chapterContentFormatting = normalizeChapterContentFormatting(chapterContentFormatting, newText.length);
    return;
  }
  let start = edit?.start;
  let end = edit?.end;
  let insertedLength = edit?.insertedLength;
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    !Number.isInteger(insertedLength) ||
    start < 0 ||
    end < start ||
    end > oldText.length ||
    insertedLength < 0 ||
    newText.length !== oldText.length - (end - start) + insertedLength
  ) {
    start = 0;
    while (start < oldText.length && start < newText.length && oldText[start] === newText[start]) start++;
    let suffix = 0;
    while (
      suffix < oldText.length - start &&
      suffix < newText.length - start &&
      oldText[oldText.length - 1 - suffix] === newText[newText.length - 1 - suffix]
    )
      suffix++;
    end = oldText.length - suffix;
    insertedLength = newText.length - start - suffix;
  }
  chapterContentFormatting = adjustChapterFormattingRangesForEdit(
    chapterContentFormatting,
    start,
    end,
    insertedLength
  );
  chapterContentFormatting = normalizeChapterContentFormatting(chapterContentFormatting, newText.length);
}

function chapterFormattingStyleCovers(start, end, property) {
  let cursor = start;
  for (const range of chapterContentFormatting) {
    if (range.end <= cursor) continue;
    if (range.start > cursor || range[property] !== true) return false;
    cursor = Math.min(end, range.end);
    if (cursor === end) return true;
  }
  return false;
}

function recordChapterUndoState(chapter, selectionStart = 0, typingEdit = null, insertedLength = 0) {
  if (!chapter) return;
  let history = chapterUndoHistory.get(chapter.id);
  if (!history) {
    history = { undo: [], redo: [] };
    chapterUndoHistory.set(chapter.id, history);
  }
  const now = Date.now();
  const inputType = typingEdit?.inputType;
  const isTextTyping = inputType === "insertText" && typingEdit.start === typingEdit.end;
  const isCompositionTyping = inputType === "insertCompositionText";
  const isTyping = isTextTyping || isCompositionTyping;
  const continuesTyping =
    isTyping &&
    history.lastTyping &&
    history.lastTyping.inputType === inputType &&
    now - history.lastTyping.time <= 1000 &&
    (isCompositionTyping || history.lastTyping.caret === typingEdit.start);
  if (!continuesTyping) {
    history.undo.push({
      content: chapter.content,
      contentFormatting: chapterContentFormatting.map(range => ({ ...range })),
      selectionStart,
    });
    if (history.undo.length > 100) history.undo.shift();
  }
  history.lastTyping = isTyping ? { time: now, caret: typingEdit.start + insertedLength, inputType } : null;
  history.redo = [];
}

function enterChapterWholeDocumentMode(source) {
  if (!source) return;
  source.hidden = false;
  source.classList.add("chapter-content-source-capture");
  chapterWholeDocumentMode = true;
  chapterSelectAllActive = true;
  chapterFormattingSelection = { start: 0, end: source.value.length, pageIndex: 0, allPages: true };
  source.focus({ preventScroll: true });
  source.setSelectionRange(0, source.value.length);
  renderChapterSpellingHighlights(source.value);
  updateChapterFormattingToolbar();
}

function exitChapterWholeDocumentMode() {
  if (!chapterWholeDocumentMode) return;
  const source = $("#chapter-content");
  const pages = $("#chapter-content-highlight");
  if (!source || !pages) return;
  const selection = { start: source.selectionStart, end: source.selectionEnd };
  const selectAll = selection.start === 0 && selection.end === source.value.length;
  chapterWholeDocumentMode = false;
  source.hidden = true;
  source.classList.remove("chapter-content-source-capture");
  if (selectAll) {
    chapterSelectAllActive = true;
    chapterFormattingSelection = { start: 0, end: source.value.length, pageIndex: 0, allPages: true };
    pages
      .querySelectorAll("[data-chapter-page]")
      .forEach(editor => editor.setSelectionRange(0, editor.value.length));
    renderChapterSpellingHighlights(source.value);
    updateChapterFormattingToolbar();
  } else {
    chapterSelectAllActive = false;
    renderChapterPages(source.value, selection.start, selection.end, true);
  }
}

function restoreChapterUndoState(chapter, snapshot) {
  if (!chapter || !snapshot) return;
  chapterSelectAllActive = false;
  chapter.content = snapshot.content;
  chapterContentFormatting = normalizeChapterContentFormatting(
    snapshot.contentFormatting,
    snapshot.content.length
  );
  chapter.contentFormatting = chapterContentFormatting.map(range => ({ ...range }));
  const source = $("#chapter-content");
  if (source) source.value = chapter.content;
  cancelSpellingScan();
  const caret = Math.max(0, Math.min(chapter.content.length, snapshot.selectionStart));
  if (chapterWholeDocumentMode) {
    chapterWholeDocumentMode = false;
    source.hidden = true;
    source.classList.remove("chapter-content-source-capture");
    renderChapterPages(chapter.content, caret, caret, true);
  } else renderChapterPages(chapter.content, caret, caret, true);
  $("#chapter-character-count").textContent = `${chapter.content.length.toLocaleString("th-TH")} อักขระ`;
  const listCount = $(`#chapter-list [data-select-chapter="${chapter.id}"] small`);
  if (listCount) listCount.textContent = `${chapter.content.length.toLocaleString("th-TH")} อักขระ`;
  save(0);
}

function undoChapterEdit(chapter, redo = false) {
  if (!chapter) return;
  const history = chapterUndoHistory.get(chapter.id);
  const sourceStack = redo ? history?.redo : history?.undo;
  const targetStack = redo ? history?.undo : history?.redo;
  if (!sourceStack?.length) return;
  history.lastTyping = null;
  targetStack.push({
    content: chapter.content,
    contentFormatting: chapterContentFormatting.map(range => ({ ...range })),
    selectionStart: chapterFormattingSelection?.start || 0,
  });
  restoreChapterUndoState(chapter, sourceStack.pop());
}

function updateChapterFormattingToolbar() {
  const selection = chapterFormattingSelection;
  const start = selection?.start;
  const end = selection?.end;
  const hasRange = Number.isInteger(start) && Number.isInteger(end) && end > start;
  const bold = $("#chapter-format-bold");
  const italic = $("#chapter-format-italic");
  if (bold)
    bold.setAttribute("aria-pressed", String(hasRange && chapterFormattingStyleCovers(start, end, "bold")));
  if (italic)
    italic.setAttribute("aria-pressed", String(hasRange && chapterFormattingStyleCovers(start, end, "italic")));
  const boundaries = hasRange ? [start, end] : [];
  if (hasRange)
    chapterContentFormatting.forEach(range => {
      if (range.end > start && range.start < end)
        boundaries.push(Math.max(start, range.start), Math.min(end, range.end));
    });
  const points = hasRange ? [...new Set(boundaries)].sort((left, right) => left - right) : [];
  const runs = points
    .slice(0, -1)
    .map((point, index) =>
      chapterContentFormatting.find(range => range.start <= point && range.end >= points[index + 1])
    );
  const font = $("#chapter-font-family");
  if (font) {
    const families = hasRange ? runs.map(range => range?.fontFamily || "default") : [];
    font.value = hasRange ? (families.every(family => family === families[0]) ? families[0] : "") : "default";
  }
  const fontSize = $("#chapter-font-size");
  if (fontSize) {
    const sizes = hasRange ? runs.map(range => chapterFontSizeToPoints(range?.fontSize ?? 16)) : [];
    fontSize.value = hasRange
      ? sizes.every(size => size !== null && size === sizes[0])
        ? String(sizes[0])
        : ""
      : "12";
  }
  const status = $("#chapter-format-status");
  if (status)
    status.textContent = hasRange
      ? `เลือก ${(end - start).toLocaleString("th-TH")} อักขระ`
      : "ลากเลือกข้อความในหน้าเดียวเพื่อจัดรูปแบบ";
}

function rememberChapterFormattingSelection() {
  const selection = chapterContentEditableSelection();
  if (!selection) return;
  const text = $("#chapter-content")?.value || "";
  chapterFormattingSelection = {
    ...selection,
    pageIndex: 0,
    allPages: selection.start === 0 && selection.end === text.length,
  };
  chapterSelectAllActive = chapterFormattingSelection.allPages;
  renderChapterSpellingHighlights(text);
  updateChapterFormattingToolbar();
}

function rememberChapterWholeDocumentSelection(editor) {
  const start = editor.selectionStart;
  const end = editor.selectionEnd;
  chapterFormattingSelection = {
    start,
    end,
    pageIndex: 0,
    allPages: start === 0 && end === editor.value.length,
  };
  chapterSelectAllActive = chapterFormattingSelection.allPages;
  renderChapterSpellingHighlights(editor.value);
  updateChapterFormattingToolbar();
}

function restoreChapterFormattingSelection() {
  const selection = chapterFormattingSelection;
  if (!selection) return;
  if (selection.allPages) {
    chapterSelectAllActive = true;
    renderChapterSpellingHighlights($("#chapter-content")?.value || "");
    updateChapterFormattingToolbar();
  }
  setChapterContentEditableSelection(selection.start, selection.end, true);
  updateChapterFormattingToolbar();
}

function clearChapterFormattingSelection() {
  const source = $("#chapter-content");
  const pages = $("#chapter-content-highlight");
  if (chapterWholeDocumentMode && source) {
    chapterWholeDocumentMode = false;
    source.hidden = true;
    source.classList.remove("chapter-content-source-capture");
  }
  const selection = window.getSelection();
  if (pages && selection && pages.contains(selection.anchorNode)) selection.removeAllRanges();
  chapterSelectAllActive = false;
  chapterFormattingSelection = null;
  if (source) renderChapterSpellingHighlights(source.value);
  updateChapterFormattingToolbar();
}

function applyChapterFormatting(property, value = null) {
  const selection = chapterFormattingSelection;
  const status = $("#chapter-format-status");
  const chapter = data?.chapters.find(item => item.id === activeChapterId);
  if (!chapter || !selection || selection.end <= selection.start) {
    if (status) status.textContent = "ลากเลือกข้อความที่ต้องการจัดรูปแบบก่อน";
    updateChapterFormattingToolbar();
    return;
  }
  const start = Math.max(0, Math.min(chapter.content.length, selection.start));
  const end = Math.max(start, Math.min(chapter.content.length, selection.end));
  if (end <= start) return;
  if (property === "bold" || property === "italic")
    value = chapterFormattingStyleCovers(start, end, property) ? null : true;
  else if (property === "fontFamily" && value !== null && !chapterFontFamilyOptions.has(value)) return;
  else if (property === "fontSize" && value !== null && !chapterFontSizeOptions.has(Number(value))) return;
  recordChapterUndoState(chapter, start);
  const boundaries = [start, end];
  chapterContentFormatting.forEach(range => {
    boundaries.push(range.start, range.end);
  });
  const points = [...new Set(boundaries)].sort((left, right) => left - right);
  const updated = [];
  for (let index = 0; index < points.length - 1; index++) {
    const segmentStart = points[index];
    const segmentEnd = points[index + 1];
    if (segmentEnd <= segmentStart) continue;
    const existing = chapterContentFormatting.find(
      range => range.start <= segmentStart && range.end >= segmentEnd
    );
    const style = {};
    if (existing?.fontFamily) style.fontFamily = existing.fontFamily;
    if (isValidChapterFontSizePixels(existing?.fontSize)) style.fontSize = existing.fontSize;
    if (existing?.bold) style.bold = true;
    if (existing?.italic) style.italic = true;
    if (segmentStart >= start && segmentEnd <= end) {
      if (property === "fontFamily") {
        if (value) style.fontFamily = value;
        else delete style.fontFamily;
      } else if (property === "fontSize") {
        if (value !== null) style.fontSize = chapterFontSizeToPixels(value);
        else delete style.fontSize;
      } else if (value) style[property] = true;
      else delete style[property];
    }
    if (Object.keys(style).length) updated.push({ start: segmentStart, end: segmentEnd, ...style });
  }
  chapterContentFormatting = normalizeChapterContentFormatting(updated, chapter.content.length);
  chapter.contentFormatting = chapterContentFormatting.map(range => ({ ...range }));
  renderChapterPages(chapter.content, start, end, true);
  save(0);
  restoreChapterFormattingSelection();
  if (status) status.textContent = "จัดรูปแบบข้อความแล้ว";
}

function renderChapterPages(
  text,
  focusStart = null,
  focusEnd = focusStart,
  restoreFocus = false,
  reflowFromPage = 0
) {
  const pagesElement = $("#chapter-content-highlight");
  if (!pagesElement) return;
  if (reflowFromPage > 0) {
    const previousPages = chapterPageRanges.slice(0, reflowFromPage);
    const pageStart = previousPages[previousPages.length - 1]?.end || 0;
    chapterPageRanges = previousPages.concat(
      pageStart < text.length ? splitChapterTextRangeIntoPages(text, pageStart, text.length) : []
    );
  } else chapterPageRanges = splitChapterContentIntoPages(text);
  pagesElement.innerHTML = chapterPageRanges
    .map(
      (page, index) => `
        <div class="chapter-content-page" data-chapter-page-container="${index}">
          <div class="chapter-page-input spelling-editor-input" data-chapter-page="${index}" aria-label="เนื้อหานิยาย หน้า ${index + 1}"></div>
        </div>`
    )
    .join("");
  pagesElement.querySelectorAll("[data-chapter-page]").forEach((editor, index) => {
    editor.textContent = chapterPageRanges[index].text;
  });
  const pageLabel = $("#chapter-page-count");
  if (pageLabel) pageLabel.textContent = `${chapterPageRanges.length.toLocaleString("th-TH")} หน้า`;
  if (restoreFocus && Number.isInteger(focusStart)) {
    chapterFormattingSelection = {
      start: focusStart,
      end: focusEnd,
      pageIndex: 0,
      allPages: focusStart === 0 && focusEnd === text.length,
    };
  }
  renderChapterSpellingHighlights(text);
  if (restoreFocus && Number.isInteger(focusStart)) {
    setChapterContentEditableSelection(focusStart, focusEnd ?? focusStart, true);
    updateChapterFormattingToolbar();
  }
}

function scheduleChapterPageReflow(pageIndex) {
  chapterPendingReflowFromPage = chapterPageReflowTimer
    ? Math.min(chapterPendingReflowFromPage, pageIndex)
    : pageIndex;
  if (chapterPageReflowTimer) clearTimeout(chapterPageReflowTimer);
  chapterPageReflowTimer = setTimeout(() => {
    chapterPageReflowTimer = 0;
    const source = $("#chapter-content");
    const pages = $("#chapter-content-highlight");
    if (!source || !pages) return;
    const selection = chapterContentEditableSelection();
    const restoreFocus = Boolean(
      selection && (document.activeElement === pages || pages.contains(document.activeElement))
    );
    const start = selection?.start ?? chapterFormattingSelection?.start ?? 0;
    const end = selection?.end ?? chapterFormattingSelection?.end ?? start;
    const reflowFromPage = chapterPendingReflowFromPage;
    chapterPendingReflowFromPage = 0;
    renderChapterPages(source.value, start, end, restoreFocus, reflowFromPage);
  }, 500);
}

function resizeChapterContent(textarea) {
  if (!textarea) return;
  const selection = chapterContentEditableSelection();
  renderChapterPages(textarea.value, selection?.start, selection?.end, Boolean(selection));
}

function handleChapterPageInput(editor, event = null) {
  const source = $("#chapter-content");
  if (!source) return;
  const pageIndex = Number(editor.dataset.chapterPage);
  const pageStart = chapterPageRanges[pageIndex]?.start || 0;
  const selection = chapterContentEditableSelection();
  const focusStart = selection?.start ?? pageStart;
  const focusEnd = selection?.end ?? focusStart;
  const chapter = data?.chapters.find(item => item.id === activeChapterId);
  const pendingEdit = chapterPendingTextEdit;
  const pastedFormatting = chapterPendingPastedFormatting;
  const hadSpellingHighlights = Boolean($("#chapter-content-highlight .spelling-highlight-mark"));
  const hadSelectionHighlights = chapterSelectAllActive;
  const isSimpleInsertion =
    pendingEdit?.inputType === "insertText" && pendingEdit.start === pendingEdit.end && !pendingEdit.replaceAll;
  let expectedPageText = null;
  chapterPendingTextEdit = null;
  chapterPendingPastedFormatting = null;
  const nextContent =
    isSimpleInsertion && typeof event?.data === "string"
      ? source.value.slice(0, pendingEdit.start) + event.data + source.value.slice(pendingEdit.end)
      : getChapterContentEditableText();
  if (isSimpleInsertion && typeof event?.data === "string") {
    const page = chapterPageRanges[pageIndex];
    if (page) {
      const localStart = Math.max(0, Math.min(page.text.length, pendingEdit.start - page.start));
      const localEnd = Math.max(localStart, Math.min(page.text.length, pendingEdit.end - page.start));
      expectedPageText = page.text.slice(0, localStart) + event.data + page.text.slice(localEnd);
      restoreChapterPageTrailingWhitespace(editor, expectedPageText);
    }
  }
  const insertedLength =
    pendingEdit && typeof event?.data === "string"
      ? event.data.length
      : pendingEdit
        ? nextContent.length - source.value.length + (pendingEdit.end - pendingEdit.start)
        : 0;
  if (chapter && nextContent !== source.value)
    recordChapterUndoState(chapter, focusStart, pendingEdit, insertedLength);
  if (pendingEdit) {
    chapterPendingFormattingEdit = {
      ...pendingEdit,
      insertedLength: nextContent.length - source.value.length + (pendingEdit.end - pendingEdit.start),
    };
  }
  source.value = nextContent;
  source.dispatchEvent(new Event("input", { bubbles: true }));
  if (chapter && pastedFormatting && pendingEdit) {
    const pasteStart = pendingEdit.start;
    applyChapterPastedFormatting(
      pasteStart,
      pasteStart + insertedLength,
      pastedFormatting.ranges,
      source.value.length
    );
    chapter.contentFormatting = chapterContentFormatting.map(range => ({ ...range }));
  }
  chapterSelectAllActive = false;
  chapterFormattingSelection = { start: focusStart, end: focusEnd, pageIndex: 0, allPages: false };
  if (event?.isComposing) {
    updateChapterPageRangesFromEditors();
    return;
  }
  if (isSimpleInsertion) {
    guardChapterPageTrailingWhitespace(editor);
    const overflowing = editor.scrollHeight > editor.clientHeight + 1;
    if (expectedPageText) restoreChapterPageTrailingWhitespace(editor, expectedPageText);
    updateChapterPageRangesFromEditors();
    if (expectedPageText) {
      const expectedCaret = pendingEdit.start + event.data.length;
      chapterFormattingSelection = { start: expectedCaret, end: expectedCaret, pageIndex: 0, allPages: false };
      setChapterContentEditableSelection(expectedCaret, expectedCaret, true);
    }
    if (hadSpellingHighlights || hadSelectionHighlights) renderChapterSpellingHighlights(source.value);
    if (getChapterContentEditableText() !== source.value) {
      const expectedCaret = pendingEdit.start + event.data.length;
      renderChapterPages(source.value, expectedCaret, expectedCaret, true, pageIndex);
      return;
    }
    if (overflowing) editor.closest(".chapter-content-page")?.classList.add("chapter-page-overflowing");
    if (overflowing || hadSpellingHighlights) scheduleChapterPageReflow(pageIndex);
    updateChapterFormattingToolbar();
    return;
  }
  if (chapterPageReflowTimer) {
    clearTimeout(chapterPageReflowTimer);
    chapterPageReflowTimer = 0;
    chapterPendingReflowFromPage = 0;
  }
  let reflowFromPage = pageIndex;
  if (Number.isInteger(pendingEdit?.start)) {
    const changedPage = chapterPageRanges.findIndex(
      page => pendingEdit.start >= page.start && pendingEdit.start <= page.end
    );
    if (changedPage >= 0) reflowFromPage = Math.min(reflowFromPage, changedPage);
  }
  renderChapterPages(source.value, focusStart, focusEnd, true, reflowFromPage);
}

function setChapterContentAndRender(text, selectionStart, selectionEnd = selectionStart) {
  const source = $("#chapter-content");
  if (!source) return;
  const chapter = data?.chapters.find(item => item.id === activeChapterId);
  if (chapter && source.value !== text) recordChapterUndoState(chapter, selectionStart);
  source.value = text;
  source.dispatchEvent(new Event("input", { bubbles: true }));
  renderChapterPages(text, selectionStart, selectionEnd, true);
}

function chapterGraphemeBoundary(text, offset, direction) {
  if (typeof Intl.Segmenter === "function") {
    const segmenter = new Intl.Segmenter("th", { granularity: "grapheme" });
    for (const part of segmenter.segment(text)) {
      const end = part.index + part.segment.length;
      if (direction < 0 && end >= offset) return part.index;
      if (direction > 0 && part.index >= offset) return end;
    }
  } else {
    const points = [];
    let cursor = 0;
    for (const character of Array.from(text)) {
      points.push({ start: cursor, end: cursor + character.length });
      cursor += character.length;
    }
    if (direction < 0) return points.find(point => point.end >= offset)?.start || 0;
    return points.find(point => point.start >= offset)?.end || text.length;
  }
  return direction < 0 ? 0 : text.length;
}

document.addEventListener("keydown", event => {
  const contentEditor = event.target.closest?.("#chapter-content-highlight");
  const commandKey = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();
  const undoKey = key === "z" || event.code === "KeyZ";
  const redoKey = key === "y" || event.code === "KeyY";
  const historyCommand = commandKey && (undoKey || redoKey);
  const chapterPageActive = $("#chapters")?.classList.contains("active");
  const textField = event.target.matches?.("input,textarea") && event.target.id !== "chapter-content";
  const readingView = event.target.closest?.("#chapter-reading-view");
  const modalDialog = event.target.closest?.("dialog[open]");
  const chapter = data?.chapters.find(item => item.id === activeChapterId);
  if (historyCommand && chapter && chapterPageActive && !textField && !readingView && !modalDialog) {
    event.preventDefault();
    const redo = redoKey || (undoKey && event.shiftKey);
    undoChapterEdit(chapter, redo);
    return;
  }
  if (!contentEditor) return;
  const pageEditor = event.target.closest?.("[data-chapter-page]") || activeChapterContentPage();
  if (!pageEditor) return;
  const source = $("#chapter-content");
  if (!source) return;
  if (commandKey && event.key.toLowerCase() === "a") {
    event.preventDefault();
    const range = document.createRange();
    range.selectNodeContents(contentEditor);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    chapterFormattingSelection = { start: 0, end: source.value.length, pageIndex: 0, allPages: true };
    chapterSelectAllActive = true;
    renderChapterSpellingHighlights(source.value);
    updateChapterFormattingToolbar();
    return;
  }
  if (event.key === "Tab" && !event.shiftKey) {
    event.preventDefault();
    const selection = window.getSelection();
    const selectedText = chapterContentEditableSelection();
    if (!selection?.rangeCount || !selectedText) return;
    chapterPendingTextEdit = { ...selectedText, inputType: "insertTab" };
    const range = selection.getRangeAt(0);
    range.deleteContents();
    const indentation = document.createTextNode("\t");
    range.insertNode(indentation);
    range.setStartAfter(indentation);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
    pageEditor.dispatchEvent(new Event("input", { bubbles: true }));
    return;
  }
  if (event.key === "Enter" && !event.isComposing) {
    const selection = window.getSelection();
    if (!selection?.rangeCount) return;
    event.preventDefault();
    const selectedText = chapterContentEditableSelection();
    if (!selectedText) return;
    chapterPendingTextEdit = { ...selectedText, inputType: "insertParagraph" };
    const paragraphStart = source.value.lastIndexOf("\n", selectedText.start - 1) + 1;
    const indentation = source.value.slice(paragraphStart).match(/^[\t ]*/)?.[0] || "";
    const range = selection.getRangeAt(0);
    range.deleteContents();
    const newline = document.createTextNode(`\n${indentation}`);
    range.insertNode(newline);
    range.setStartAfter(newline);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
    pageEditor.dispatchEvent(new Event("input", { bubbles: true }));
    return;
  }
});

let chapterResizeFrame = 0;

window.addEventListener(
  "resize",
  () => {
    if (chapterResizeFrame) cancelAnimationFrame(chapterResizeFrame);
    chapterResizeFrame = requestAnimationFrame(() => {
      chapterResizeFrame = 0;
      const textarea = $("#chapter-content");
      if (textarea) resizeChapterContent(textarea);
    });
  },
  { passive: true }
);

function openChapterReader() {
  const chapter = data?.chapters.find(item => item.id === activeChapterId);
  const reader = $("#chapter-reading-view");
  if (!chapter || !reader) return;
  $("#chapter-reader-title").textContent = chapter.title || "เนื้อหานิยาย";
  $("#chapter-reader-content").innerHTML = renderChapterFormattedText(
    chapter.content || "ตอนนี้ยังไม่มีเนื้อหา",
    chapter.contentFormatting
  );
  reader.hidden = false;
  document.body.classList.add("chapter-reading-active");
  $("#chapter-reader-title").focus();
}

function closeChapterReader() {
  const reader = $("#chapter-reading-view");
  if (!reader || reader.hidden) return;
  reader.hidden = true;
  document.body.classList.remove("chapter-reading-active");
  $("#open-chapter-reader")?.focus();
}

function renderChapterSpellingAlert(matches, totalOccurrences, text) {
  const alert = $("#chapter-spelling-alert");
  const summary = $("#chapter-spelling-summary");
  if (!alert || !summary) return;
  alert.hidden = !matches.length;
  summary.textContent = matches.length
    ? `พบคำที่อาจสะกดผิด ${totalOccurrences} จุด ใน ${matches.length} รูปคำ · คลิกคำที่ไฮไลต์เพื่อดูคำแนะนำ`
    : "";
  renderChapterSpellingHighlights(text);
}

function renderChapterSpellingHighlights(text) {
  const highlights = $("#chapter-content-highlight");
  if (!highlights) return;
  const previousSelection = chapterContentEditableSelection() || chapterFormattingSelection;
  const restoreFocus = highlights.contains(document.activeElement);
  const ranges = [];
  if (chapterSpellingText === text) {
    chapterSpellingResults.forEach((match, resultIndex) => {
      match.occurrences.forEach((offset, occurrenceIndex) =>
        ranges.push({ start: offset, end: offset + match.word.length, resultIndex, occurrenceIndex })
      );
    });
  }
  ranges.sort((left, right) => left.start - right.start || left.end - right.end);
  const mergedRanges = [];
  for (const range of ranges) {
    const previous = mergedRanges[mergedRanges.length - 1];
    if (previous && range.start < previous.end) {
      previous.end = Math.max(previous.end, range.end);
      previous.occurrences.push(range);
    } else mergedRanges.push({ start: range.start, end: range.end, occurrences: [range] });
  }
  const pageEditors = highlights.querySelectorAll("[data-chapter-page]");
  const activeSelection = chapterFormattingSelection;
  const selectionStart = Number.isInteger(activeSelection?.start)
    ? Math.max(0, Math.min(text.length, activeSelection.start))
    : 0;
  const selectionEnd = Number.isInteger(activeSelection?.end)
    ? Math.max(selectionStart, Math.min(text.length, activeSelection.end))
    : 0;
  const hasRangeSelection = selectionEnd > selectionStart;
  const hasFormatting = chapterContentFormatting.length > 0 || chapterSelectAllActive || hasRangeSelection;
  let selectionNeedsRestore = false;
  highlights.classList.toggle("has-spelling-highlights", mergedRanges.length > 0);
  highlights.classList.toggle("has-rich-formatting", hasFormatting);
  pageEditors.forEach((pageEditor, pageIndex) => {
    const page = chapterPageRanges[pageIndex];
    if (!page) return;
    const pageRanges = mergedRanges.filter(range => range.end > page.start && range.start < page.end);
    const pageFormats = chapterContentFormatting.filter(range => range.end > page.start && range.start < page.end);
    const boundaries = [page.start, page.end];
    if (hasRangeSelection && selectionEnd > page.start && selectionStart < page.end)
      boundaries.push(Math.max(page.start, selectionStart), Math.min(page.end, selectionEnd));
    pageRanges.forEach(range => boundaries.push(Math.max(page.start, range.start), Math.min(page.end, range.end)));
    pageFormats.forEach(range =>
      boundaries.push(Math.max(page.start, range.start), Math.min(page.end, range.end))
    );
    const points = [...new Set(boundaries)].sort((left, right) => left - right);
    let html = "";
    for (let index = 0; index < points.length - 1; index++) {
      const start = points[index];
      const end = points[index + 1];
      if (end <= start) continue;
      let segment = escapeHTML(text.slice(start, end));
      const format = pageFormats.find(range => range.start <= start && range.end >= end);
      if (format) segment = chapterFormattingMarkup(text.slice(start, end), format);
      const spelling = pageRanges.find(range => range.start <= start && range.end >= end);
      if (spelling) {
        const occurrence = spelling.occurrences[0] || null;
        const attributes = occurrence
          ? ` data-spelling-result-index="${occurrence.resultIndex}" data-spelling-occurrence-index="${occurrence.occurrenceIndex}"`
          : "";
        segment = `<mark class="spelling-highlight-mark"${attributes}>${segment}</mark>`;
      }
      if (chapterSelectAllActive || (hasRangeSelection && selectionStart <= start && selectionEnd >= end))
        segment = `<mark class="chapter-select-all-mark">${segment}</mark>`;
      html += segment;
    }
    if (/\s$/.test(page.text)) html += "\u200b";
    if (pageEditor.innerHTML !== html) {
      pageEditor.innerHTML = html;
      if (previousSelection && previousSelection.start <= page.end && previousSelection.end >= page.start)
        selectionNeedsRestore = true;
    }
    guardChapterPageTrailingWhitespace(pageEditor);
  });
  if (selectionNeedsRestore)
    setChapterContentEditableSelection(previousSelection.start, previousSelection.end, restoreFocus);
}

function getChapterSpellingMatchAtPoint(event) {
  const highlights = $("#chapter-content-highlight");
  if (!highlights) return null;
  const targetMark = event.target?.closest?.(".spelling-highlight-mark[data-spelling-result-index]");
  if (targetMark && highlights.contains(targetMark)) {
    const resultIndex = Number(targetMark.dataset.spellingResultIndex);
    const occurrenceIndex = Number(targetMark.dataset.spellingOccurrenceIndex);
    const match = chapterSpellingResults[resultIndex];
    if (match && Number.isInteger(occurrenceIndex) && Number.isInteger(match.occurrences[occurrenceIndex])) {
      return { match, resultIndex, occurrenceIndex };
    }
  }
  if (!Number.isFinite(event?.clientX) || !Number.isFinite(event?.clientY)) return null;
  for (const mark of highlights.querySelectorAll(".spelling-highlight-mark[data-spelling-result-index]")) {
    const resultIndex = Number(mark.dataset.spellingResultIndex);
    const occurrenceIndex = Number(mark.dataset.spellingOccurrenceIndex);
    const match = chapterSpellingResults[resultIndex];
    if (!match || !Number.isInteger(occurrenceIndex) || !Number.isInteger(match.occurrences[occurrenceIndex]))
      continue;
    for (const rect of mark.getClientRects()) {
      if (
        event.clientX >= rect.left &&
        event.clientX <= rect.right &&
        event.clientY >= rect.top &&
        event.clientY <= rect.bottom
      ) {
        return { match, resultIndex, occurrenceIndex };
      }
    }
  }
  return null;
}

function getChapterSpellingAnchorRect(start, end) {
  const highlights = $("#chapter-content-highlight");
  if (!highlights) return null;
  for (let pageIndex = 0; pageIndex < chapterPageRanges.length; pageIndex++) {
    const page = chapterPageRanges[pageIndex];
    if (start < page.start || start >= page.end || end > page.end) continue;
    const highlight = highlights.querySelector(`[data-chapter-page="${pageIndex}"]`);
    if (!highlight) return null;
    const walker = document.createTreeWalker(highlight, NodeFilter.SHOW_TEXT);
    const localStart = start - page.start;
    const localEnd = end - page.start;
    let cursor = 0;
    let startNode = null;
    let startOffset = 0;
    let endNode = null;
    let endOffset = 0;
    let node;
    while ((node = walker.nextNode())) {
      const nodeEnd = cursor + node.textContent.length;
      if (!startNode && localStart >= cursor && localStart < nodeEnd) {
        startNode = node;
        startOffset = localStart - cursor;
      }
      if (localEnd > cursor && localEnd <= nodeEnd) {
        endNode = node;
        endOffset = localEnd - cursor;
        break;
      }
      cursor = nodeEnd;
    }
    if (!startNode || !endNode) return null;
    const range = document.createRange();
    range.setStart(startNode, startOffset);
    range.setEnd(endNode, endOffset);
    return range.getBoundingClientRect();
  }
  return null;
}

function positionChapterSpellingSuggestion(panel, start, end) {
  const anchor = getChapterSpellingAnchorRect(start, end);
  if (!anchor) return;
  window.requestAnimationFrame(() => {
    if (panel.hidden) return;
    const bounds = panel.getBoundingClientRect();
    const margin = 8;
    const left = Math.max(margin, Math.min(anchor.left, window.innerWidth - bounds.width - margin));
    let top = anchor.bottom + margin;
    if (top + bounds.height > window.innerHeight - margin) top = anchor.top - bounds.height - margin;
    top = Math.max(margin, Math.min(top, window.innerHeight - bounds.height - margin));
    panel.style.left = `${left}px`;
    panel.style.top = `${top}px`;
  });
}

function showChapterSpellingSuggestionAtCursor(editor, clickEvent = null) {
  const panel = $("#chapter-spelling-selection");
  if (!panel) return;
  const source = $("#chapter-content");
  if (!source || !editor || !chapterSpellingResults.length || source.value !== chapterSpellingText) {
    panel.hidden = true;
    panel.replaceChildren();
    return;
  }
  const selection = chapterContentEditableSelection() || chapterFormattingSelection;
  let selected = getChapterSpellingMatchAtPoint(clickEvent);
  if (selection) {
    const selectionStart = selection.start;
    const selectionEnd = selection.end;
    for (let resultIndex = 0; !selected && resultIndex < chapterSpellingResults.length; resultIndex++) {
      const match = chapterSpellingResults[resultIndex];
      for (let occurrenceIndex = 0; occurrenceIndex < match.occurrences.length; occurrenceIndex++) {
        const offset = match.occurrences[occurrenceIndex];
        const end = offset + match.word.length;
        const overlaps =
          selectionStart === selectionEnd
            ? selectionStart >= offset && selectionStart <= end
            : selectionStart < end && selectionEnd > offset;
        if (overlaps && (!selected || match.word.length < selected.match.word.length)) {
          selected = { match, resultIndex, occurrenceIndex };
        }
      }
    }
  }
  if (selected) {
    const { match, resultIndex, occurrenceIndex } = selected;
    const options = match.suggestions
      .map(
        (word, suggestionIndex) => `
          <div class="chapter-spelling-selection-option">
            <button type="button" class="button primary" data-spelling-result-index="${resultIndex}" data-spelling-suggestion-index="${suggestionIndex}" data-spelling-occurrence-index="${occurrenceIndex}">แทนคำนี้ด้วย “${escapeHTML(word)}”</button>
            <button type="button" class="button" data-spelling-replace-all="${resultIndex}" data-spelling-suggestion-index="${suggestionIndex}">แทนทั้งหมด ${match.occurrences.length} จุด</button>
          </div>`
      )
      .join("");
    panel.innerHTML = `<div class="chapter-spelling-selection-heading">สงสัยว่า “${escapeHTML(match.word)}” สะกดผิด</div><div class="chapter-spelling-selection-options">${options}</div>`;
    panel.hidden = false;
    positionChapterSpellingSuggestion(
      panel,
      match.occurrences[occurrenceIndex],
      match.occurrences[occurrenceIndex] + match.word.length
    );
    return;
  }
  panel.hidden = true;
  panel.replaceChildren();
}

export function cancelSpellingScan(renderHighlights = true) {
  spellingScanGeneration++;
  if (spellingScanTask) {
    if (spellingScanTaskIsIdle && typeof window.cancelIdleCallback === "function")
      window.cancelIdleCallback(spellingScanTask);
    else window.clearTimeout(spellingScanTask);
  }
  spellingScanTask = 0;
  spellingScanTaskIsIdle = false;
  chapterSpellingResults = [];
  chapterSpellingText = "";
  const button = $("#check-chapter-spelling");
  if (button) {
    button.disabled = false;
    button.textContent = "ตรวจคำผิด";
    button.setAttribute("aria-pressed", "false");
  }
  const status = $("#chapter-spelling-status");
  if (status) status.textContent = "";
  const alert = $("#chapter-spelling-alert");
  if (alert) {
    alert.hidden = true;
    $("#chapter-spelling-summary").textContent = "";
  }
  const source = $("#chapter-content");
  if (source && renderHighlights) renderChapterSpellingHighlights(source.value);
  const selection = $("#chapter-spelling-selection");
  if (selection) {
    selection.hidden = true;
    selection.replaceChildren();
  }
}

function startChapterSpellingCheck() {
  cancelSpellingScan();
  const textarea = $("#chapter-content");
  const chapter = data?.chapters.find(item => item.id === activeChapterId);
  const button = $("#check-chapter-spelling");
  const status = $("#chapter-spelling-status");
  if (!textarea || !chapter || !button || !status) return;
  const segmenters = getSpellingSegmenters();
  if (!segmenters) {
    status.textContent = "เบราว์เซอร์นี้ไม่รองรับการแบ่งคำเพื่อตรวจสะกด";
    return;
  }
  if (!data.spellingDictionary.entries.length) {
    status.textContent = "เพิ่มคำสะกดถูกต้องในคลังคำศัพท์ก่อน";
    return;
  }
  const index = createSpellingDictionaryIndex(segmenters);
  const generation = spellingScanGeneration;
  const text = textarea.value;
  const chapterId = chapter.id;
  const iterator = segmenters.words.segment(text)[Symbol.iterator]();
  const matchGroups = new Map();
  let totalOccurrences = 0;
  const tokenBuffer = [];
  let iteratorFinished = false;
  const maxWordSegments = 12;
  button.disabled = false;
  button.textContent = "ปิดตรวจคำผิด";
  button.setAttribute("aria-pressed", "true");
  status.textContent = "กำลังตรวจคำในตอนนี้…";
  const processChunk = deadline => {
    spellingScanTask = 0;
    spellingScanTaskIsIdle = false;
    if (
      generation !== spellingScanGeneration ||
      activeChapterId !== chapterId ||
      $("#chapter-content") !== textarea
    )
      return;
    let finished = false;
    let processed = 0;
    while (
      processed < 40 &&
      (processed === 0 || !deadline || deadline.didTimeout || deadline.timeRemaining() > 3)
    ) {
      while (tokenBuffer.length < maxWordSegments && !iteratorFinished) {
        const next = iterator.next();
        if (next.done) iteratorFinished = true;
        else tokenBuffer.push(next.value);
      }
      if (!tokenBuffer.length) {
        finished = iteratorFinished;
        break;
      }
      processed++;
      const part = tokenBuffer[0];
      if (!part.isWordLike || part.segment.length > 160) {
        tokenBuffer.shift();
        continue;
      }
      const { best, consumedSegments } = findChapterSpellingTokenMatch(tokenBuffer, segmenters, index);
      if (best) {
        totalOccurrences++;
        const existingGroup = matchGroups.get(best.word);
        if (existingGroup) {
          existingGroup.occurrences.push(best.index);
          if (best.distance < existingGroup.distance) {
            existingGroup.distance = best.distance;
            existingGroup.suggestions = best.suggestions;
          }
        } else
          matchGroups.set(best.word, {
            word: best.word,
            distance: best.distance,
            suggestions: best.suggestions,
            occurrences: [best.index],
          });
      }
      tokenBuffer.splice(0, consumedSegments);
    }
    if (iteratorFinished && !tokenBuffer.length) finished = true;
    if (!finished) {
      if (typeof window.requestIdleCallback === "function") {
        spellingScanTaskIsIdle = true;
        spellingScanTask = window.requestIdleCallback(processChunk, { timeout: 200 });
      } else spellingScanTask = window.setTimeout(processChunk, 20);
      return;
    }
    if (
      generation !== spellingScanGeneration ||
      activeChapterId !== chapterId ||
      $("#chapter-content") !== textarea
    )
      return;
    chapterSpellingResults = [...matchGroups.values()];
    chapterSpellingText = text;
    button.disabled = false;
    button.textContent = "ปิดตรวจคำผิด";
    button.setAttribute("aria-pressed", "true");
    status.textContent = totalOccurrences
      ? `ตรวจเสร็จแล้ว พบ ${totalOccurrences} จุด จาก ${chapterSpellingResults.length} รูปคำ${chapterSpellingResults.length > 20 ? " (แสดง 20 รูปคำแรก)" : ""}`
      : "ตรวจเสร็จแล้ว ไม่พบคำที่ใกล้เคียงกับคำในคลัง";
    renderChapterSpellingAlert(chapterSpellingResults, totalOccurrences, text);
  };
  if (typeof window.requestIdleCallback === "function") {
    spellingScanTaskIsIdle = true;
    spellingScanTask = window.requestIdleCallback(processChunk, { timeout: 150 });
  } else spellingScanTask = window.setTimeout(processChunk, 0);
}

function adjustChapterSpellingResultsAfterReplacement(results, replacedRanges) {
  return results.flatMap(match => {
    const occurrences = [];
    let rangeIndex = 0;
    let shift = 0;
    for (const offset of match.occurrences) {
      const end = offset + match.word.length;
      while (rangeIndex < replacedRanges.length && replacedRanges[rangeIndex].end <= offset) {
        shift += replacedRanges[rangeIndex].delta;
        rangeIndex++;
      }
      const currentRange = replacedRanges[rangeIndex];
      if (!currentRange || offset >= currentRange.end || end <= currentRange.start)
        occurrences.push(offset + shift);
    }
    return occurrences.length ? [{ ...match, occurrences }] : [];
  });
}

function buildChapterSpellingCorrection(text, word, correction, offsets) {
  if (
    !word ||
    typeof correction !== "string" ||
    !Array.isArray(offsets) ||
    !offsets.length ||
    offsets.some(offset => !Number.isInteger(offset) || offset < 0)
  )
    return null;
  const parts = [];
  const replacedRanges = [];
  const orderedOffsets = [...offsets].sort((left, right) => left - right);
  let cursor = 0;
  let firstOffset = null;
  for (const offset of orderedOffsets) {
    const end = offset + word.length;
    if (offset < cursor || end > text.length || text.slice(offset, end) !== word) return null;
    parts.push(text.slice(cursor, offset), correction);
    cursor = end;
    replacedRanges.push({ start: offset, end, delta: correction.length - word.length });
    if (firstOffset === null) firstOffset = offset;
  }
  parts.push(text.slice(cursor));
  return { text: parts.join(""), replacedRanges, firstOffset };
}

function applySpellingCorrection(resultIndex, suggestionIndex, occurrenceIndex = null, replaceAll = false) {
  const match = chapterSpellingResults[resultIndex];
  const correction = match?.suggestions[suggestionIndex];
  const textarea = $("#chapter-content");
  const chapter = data?.chapters.find(item => item.id === activeChapterId);
  if (!match || !correction || !textarea || !chapter) return;
  const offsets = replaceAll ? match.occurrences : [match.occurrences[occurrenceIndex]];
  const replacement = buildChapterSpellingCorrection(textarea.value, match.word, correction, offsets);
  if (!replacement) {
    startChapterSpellingCheck();
    return;
  }
  const updatedResults = adjustChapterSpellingResultsAfterReplacement(
    chapterSpellingResults,
    replacement.replacedRanges
  );
  recordChapterUndoState(chapter, replacement.firstOffset);
  chapterPendingFormattingReplacements = replacement.replacedRanges;
  textarea.value = replacement.text;
  textarea.dispatchEvent(new Event("input", { bubbles: true }));
  renderChapterPages(replacement.text, replacement.firstOffset, replacement.firstOffset + correction.length, true);
  chapterSpellingResults = updatedResults;
  chapterSpellingText = textarea.value;
  const totalOccurrences = updatedResults.reduce((total, item) => total + item.occurrences.length, 0);
  const status = $("#chapter-spelling-status");
  const button = $("#check-chapter-spelling");
  if (button) {
    button.disabled = false;
    button.textContent = "ปิดตรวจคำผิด";
    button.setAttribute("aria-pressed", "true");
  }
  if (status)
    status.textContent = totalOccurrences
      ? `แทนคำแล้ว · ยังมีคำที่สงสัยอีก ${totalOccurrences} จุด`
      : "แทนคำแล้ว · ไม่มีคำที่ยังถูกไฮไลต์";
  renderChapterSpellingAlert(updatedResults, totalOccurrences, chapterSpellingText);
}

$("#chapter-list").addEventListener("click", event => {
  const button = event.target.closest("[data-select-chapter]");
  if (!button) return;
  activeChapterId = button.dataset.selectChapter;
  refreshChapters();
});

document.addEventListener(
  "pointerdown",
  event => {
    const contentEditor = event.target.closest?.("#chapter-content-highlight");
    if (contentEditor) {
      if (event.button !== 0 || event.shiftKey || (!chapterFormattingSelection && !chapterSelectAllActive)) return;
      if (chapterWholeDocumentMode) {
        const source = $("#chapter-content");
        chapterWholeDocumentMode = false;
        if (source) {
          source.hidden = true;
          source.classList.remove("chapter-content-source-capture");
        }
      }
      const selection = window.getSelection();
      if (selection && contentEditor.contains(selection.anchorNode)) selection.removeAllRanges();
      chapterSelectAllActive = false;
      chapterFormattingSelection = null;
      return;
    }
    if (event.target.closest?.(".chapter-format-controls, #chapter-spelling-selection")) return;
    if (chapterFormattingSelection || chapterSelectAllActive || chapterWholeDocumentMode)
      clearChapterFormattingSelection();
  },
  true
);

$("#chapter-editor").addEventListener("beforeinput", event => {
  const editor = event.target.closest("[data-chapter-page]") || activeChapterContentPage();
  if (!editor) return;
  if (event.inputType === "insertText") moveChapterCaretBeforeTrailingGuard();
  const selection = chapterPageSelection(editor);
  if (!selection) return;
  const source = $("#chapter-content");
  if (chapterSelectAllActive && chapterFormattingSelection?.allPages && source) {
    chapterPendingTextEdit = { start: 0, end: source.value.length, replaceAll: true, inputType: event.inputType };
    return;
  }
  if (chapterSelectAllActive) {
    chapterSelectAllActive = false;
  }
  if (selection.start === selection.end && source && event.inputType === "deleteContentBackward") {
    const start = chapterGraphemeBoundary(source.value, selection.start, -1);
    chapterPendingTextEdit = { start, end: selection.start, inputType: event.inputType };
  } else if (selection.start === selection.end && source && event.inputType === "deleteContentForward") {
    const end = chapterGraphemeBoundary(source.value, selection.end, 1);
    chapterPendingTextEdit = { start: selection.end, end, inputType: event.inputType };
  } else chapterPendingTextEdit = { ...selection, inputType: event.inputType };
});

$("#chapter-editor").addEventListener("copy", event => {
  const editor = event.target.closest("#chapter-content-highlight");
  const source = $("#chapter-content");
  if (!source || !event.clipboardData || (!editor && !chapterSelectAllActive)) return;
  const selection =
    chapterSelectAllActive && chapterFormattingSelection?.allPages
      ? { start: 0, end: source.value.length }
      : chapterContentEditableSelection();
  if (!selection || selection.end <= selection.start) return;
  event.preventDefault();
  const text = source.value.slice(selection.start, selection.end);
  const ranges = chapterContentFormatting
    .filter(range => range.end > selection.start && range.start < selection.end)
    .map(range => ({
      ...range,
      start: Math.max(selection.start, range.start) - selection.start,
      end: Math.min(selection.end, range.end) - selection.start,
    }));
  event.clipboardData.setData("text/plain", text);
  event.clipboardData.setData("text/html", chapterClipboardHtml(text, ranges));
});

$("#chapter-editor").addEventListener("select", event => {
  if (event.target.closest("#chapter-content-highlight")) rememberChapterFormattingSelection();
});

$("#chapter-editor").addEventListener("keyup", event => {
  if (event.target.closest("#chapter-content-highlight")) rememberChapterFormattingSelection();
});

$("#chapter-editor").addEventListener("mouseup", event => {
  const pages = event.target.closest("#chapter-content-highlight");
  if (!pages || event.button !== 0) return;
  const editor = event.target.closest("[data-chapter-page]");
  const clickX = event.clientX;
  const clickY = event.clientY;
  window.setTimeout(() => {
    if (!pages.isConnected) return;
    if (chapterContentEditableSelection()) {
      rememberChapterFormattingSelection();
      setChapterVisualCaretAffinity(editor, clickX, clickY);
    } else clearChapterFormattingSelection();
  }, 0);
});

$("#chapter-editor").addEventListener("paste", event => {
  const editor = event.target.closest("[data-chapter-page]") || activeChapterContentPage();
  if (!editor || !event.clipboardData) return;
  const selection = chapterContentEditableSelection();
  if (!selection) return;
  const html = event.clipboardData.getData("text/html");
  const parsed = html ? parseChapterClipboardHtml(html) : null;
  const text = parsed?.text || event.clipboardData.getData("text/plain").replace(/\r\n?/g, "\n");
  event.preventDefault();
  chapterPendingTextEdit = { ...selection, inputType: "insertFromPaste" };
  chapterPendingPastedFormatting = parsed?.ranges.length ? { ranges: parsed.ranges } : null;
  const range = window.getSelection().getRangeAt(0);
  range.deleteContents();
  range.insertNode(document.createTextNode(text));
  range.collapse(false);
  const currentSelection = window.getSelection();
  currentSelection.removeAllRanges();
  currentSelection.addRange(range);
  editor.dispatchEvent(new Event("input", { bubbles: true }));
});

$("#chapter-editor").addEventListener("mousedown", event => {
  if (event.target.closest(".chapter-format-controls")) rememberChapterFormattingSelection();
  if (event.target.closest("[data-chapter-format]")) event.preventDefault();
});

$("#chapter-editor").addEventListener("input", event => {
  const pageEditor =
    event.target.closest("[data-chapter-page]") ||
    (event.target.closest("#chapter-content-highlight") && activeChapterContentPage());
  if (pageEditor) {
    handleChapterPageInput(pageEditor, event);
    return;
  }
  const field = event.target.closest("[data-chapter-field]");
  const chapter = data?.chapters.find(item => item.id === activeChapterId);
  if (!field || !chapter) return;
  if (field.dataset.chapterField === "content") {
    if (chapterWholeDocumentMode && chapter.content !== field.value) {
      recordChapterUndoState(chapter, field.selectionStart);
      if (chapterPendingTextEdit && !chapterPendingFormattingReplacements?.length) {
        chapterPendingFormattingEdit = {
          ...chapterPendingTextEdit,
          insertedLength:
            field.value.length -
            chapter.content.length +
            (chapterPendingTextEdit.end - chapterPendingTextEdit.start),
        };
      }
    }
    updateChapterContentFormattingAfterEdit(
      chapter.content,
      field.value,
      chapterPendingFormattingEdit,
      chapterPendingFormattingReplacements
    );
    chapterPendingFormattingEdit = null;
    chapterPendingFormattingReplacements = null;
    chapterPendingTextEdit = null;
    chapter.contentFormatting = chapterContentFormatting.map(range => ({ ...range }));
  }
  chapter[field.dataset.chapterField] = field.value;
  if (field.dataset.chapterField === "title") {
    const listLabel = $(`#chapter-list [data-select-chapter="${chapter.id}"] .chapter-name`);
    if (listLabel) listLabel.textContent = chapter.title || `ตอนที่ ${data.chapters.indexOf(chapter) + 1}`;
  } else {
    $("#chapter-character-count").textContent = `${chapter.content.length.toLocaleString("th-TH")} อักขระ`;
    const listButton = $(`#chapter-list [data-select-chapter="${chapter.id}"] small`);
    if (listButton) listButton.textContent = `${chapter.content.length.toLocaleString("th-TH")} อักขระ`;
    cancelSpellingScan(false);
    if (chapterWholeDocumentMode) {
      chapterFormattingSelection = {
        start: field.selectionStart,
        end: field.selectionEnd,
        pageIndex: 0,
        allPages: field.selectionStart === 0 && field.selectionEnd === field.value.length,
      };
      chapterSelectAllActive = chapterFormattingSelection.allPages;
      renderChapterPages(field.value, field.selectionStart, field.selectionEnd, !event.isComposing);
      if (!event.isComposing) {
        chapterWholeDocumentMode = false;
        field.hidden = true;
        field.classList.remove("chapter-content-source-capture");
        chapterSelectAllActive = false;
        renderChapterPages(field.value, field.selectionStart, field.selectionEnd, true);
      }
      updateChapterFormattingToolbar();
    }
  }
  save(field.dataset.chapterField === "content" ? 1000 : 250);
});

$("#chapter-editor").addEventListener("compositionend", event => {
  const pageEditor =
    event.target.closest("[data-chapter-page]") ||
    (event.target.closest("#chapter-content-highlight") && activeChapterContentPage());
  if (pageEditor) window.setTimeout(() => handleChapterPageInput(pageEditor), 0);
});

$("#chapter-editor").addEventListener("click", event => {
  const formatButton = event.target.closest("[data-chapter-format]");
  if (formatButton) {
    applyChapterFormatting(formatButton.dataset.chapterFormat);
    return;
  }
  if (event.target.closest("[data-add-chapter-inline]")) {
    addChapter();
    return;
  }
  if (event.target.closest("#open-chapter-reader")) {
    if (chapterWholeDocumentMode) exitChapterWholeDocumentMode();
    openChapterReader();
    return;
  }
  if (event.target.closest("#close-chapter-reader")) {
    closeChapterReader();
    return;
  }
  if (event.target.closest("#check-chapter-spelling")) {
    if (chapterWholeDocumentMode) exitChapterWholeDocumentMode();
    if (event.target.closest("#check-chapter-spelling").getAttribute("aria-pressed") === "true") {
      cancelSpellingScan();
      return;
    }
    startChapterSpellingCheck();
    return;
  }
  const pageEditor = event.target.closest("[data-chapter-page]");
  if (pageEditor) {
    showChapterSpellingSuggestionAtCursor(pageEditor, event);
    return;
  }
  if (event.target.matches("#chapter-content")) {
    showChapterSpellingSuggestionAtCursor(event.target, event);
    return;
  }
  const replaceAll = event.target.closest("[data-spelling-replace-all]");
  if (replaceAll) {
    applySpellingCorrection(
      Number(replaceAll.dataset.spellingReplaceAll),
      Number(replaceAll.dataset.spellingSuggestionIndex),
      null,
      true
    );
    return;
  }
  const correction = event.target.closest("[data-spelling-result-index]");
  if (correction) {
    applySpellingCorrection(
      Number(correction.dataset.spellingResultIndex),
      Number(correction.dataset.spellingSuggestionIndex),
      Number(correction.dataset.spellingOccurrenceIndex)
    );
    return;
  }
  if (!event.target.closest("#chapter-spelling-selection")) {
    const selection = $("#chapter-spelling-selection");
    if (selection) {
      selection.hidden = true;
      selection.replaceChildren();
    }
  }
  if (!event.target.closest("#delete-chapter") || !data) return;
  const chapter = data.chapters.find(item => item.id === activeChapterId);
  if (!chapter) return;
  requestDeleteConfirmation(
    `ลบ “${chapter.title || "ตอนที่ไม่มีชื่อ"}” และเนื้อหาทั้งหมดในตอนนี้หรือไม่?`,
    () => {
      data.chapters = data.chapters.filter(item => item.id !== chapter.id);
      activeChapterId = data.chapters[0]?.id || null;
      save();
      refreshChapters();
    },
    "ลบตอนนิยาย?",
    "ลบตอน"
  );
});

$("#chapter-editor").addEventListener("focusout", event => {
  if (event.target.id === "chapter-content" && chapterWholeDocumentMode) {
    window.setTimeout(() => {
      if (!$("#chapter-editor")?.contains(document.activeElement)) exitChapterWholeDocumentMode();
    }, 0);
    return;
  }
  const editor =
    event.target.closest("[data-chapter-page]") ||
    (event.target.closest("#chapter-content-highlight") && activeChapterContentPage());
  if (!editor) return;
  window.setTimeout(() => {
    const pages = $("#chapter-content-highlight");
    const panel = $("#chapter-spelling-selection");
    if (
      !pages ||
      pages.contains(document.activeElement) ||
      (panel && !panel.hidden && panel.contains(document.activeElement))
    )
      return;
    const source = $("#chapter-content");
    if (!source) return;
    const nextPages = splitChapterContentIntoPages(source.value);
    const currentPages = [...pages.querySelectorAll("[data-chapter-page]")];
    if (
      nextPages.length !== currentPages.length ||
      nextPages.some((page, index) => page.text !== chapterEditableNodeText(currentPages[index]))
    ) {
      renderChapterPages(source.value);
    }
  }, 0);
});

document.addEventListener("pointerdown", event => {
  if (chapterWholeDocumentMode && !event.target.closest("#chapter-editor")) exitChapterWholeDocumentMode();
});

document.addEventListener("keydown", event => {
  const reader = $("#chapter-reading-view");
  if (!reader || reader.hidden) return;
  if (event.key === "Escape") {
    closeChapterReader();
    return;
  }
  if (event.key === "Tab") {
    event.preventDefault();
    $("#close-chapter-reader").focus();
  }
});

$("#chapter-editor").addEventListener("change", event => {
  if (event.target.matches("#chapter-font-family")) {
    const family = event.target.value;
    if (family) applyChapterFormatting("fontFamily", family === "default" ? null : family);
    return;
  }
  if (event.target.matches("#chapter-font-size")) {
    const size = Number(event.target.value);
    if (chapterFontSizeOptions.has(size)) applyChapterFormatting("fontSize", size);
    return;
  }
  if (event.target.matches("[data-chapter-field='content'],[data-chapter-page]")) save(0);
});

function addChapter() {
  if (!data) return;
  const chapter = {
    id: `chapter-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: `ตอนที่ ${data.chapters.length + 1}`,
    content: "",
  };
  data.chapters.push(chapter);
  activeChapterId = chapter.id;
  save();
  refreshChapters();
  $("#chapter-title")?.focus();
}

$("#add-chapter").addEventListener("click", addChapter);
