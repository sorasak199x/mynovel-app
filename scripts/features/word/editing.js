import { chapterWordReflowPages, chapterWordSelectionOffset, chapterWordTextPoint } from "./pagination.js";
import { wordSession } from "./session.js";
import {
  chapterWordApplySpellingHighlights,
  chapterWordClearSpellReview,
  chapterWordClearSpellingHighlights,
} from "./spelling.js";
import { chapterWordSelectionTargets, chapterWordUpdateFormatControls } from "./toolbar.js";
import {
  chapterWordApplyRunFormatting,
  chapterWordComplexScriptFormatting,
  chapterWordCreateCaretPlaceholder,
  chapterWordCreateEditableRunContents,
  chapterWordMergeRunFormatting,
  chapterWordNeedsTrailingCaretPlaceholder,
  chapterWordReadEditableRunText,
  chapterWordReplaceRunText,
  chapterWordRunFormatting,
  chapterWordRunProperties,
  chapterWordXmlChild,
  chapterWordXmlChildren,
  chapterWordXmlNamespace,
} from "./xml.js";
import { $ } from "../../ui/dom.js";

export function chapterWordRunAtSelection(state) {
  const selection = window.getSelection();
  const node = selection?.anchorNode || selection?.focusNode;
  const element = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
  const run = element?.closest(".chapter-word-edit-run");
  if (run && state?.page.contains(run)) return run;
  if (node?.nodeType !== Node.ELEMENT_NODE || !selection) return null;
  const findRun = (candidate, last = false) => {
    if (!candidate) return null;
    if (candidate.nodeType === Node.ELEMENT_NODE && candidate.matches(".chapter-word-edit-run")) return candidate;
    const runs = candidate.querySelectorAll?.(".chapter-word-edit-run");
    return runs?.length ? runs[last ? runs.length - 1 : 0] : null;
  };
  const offset = selection.anchorOffset;
  const previous = findRun(node.childNodes[offset - 1], true);
  const following = findRun(node.childNodes[offset]);
  const candidate = previous || following;
  return candidate && state?.page.contains(candidate) ? candidate : null;
}

export function chapterWordPlaceRangeInRun(state, selection, range, run) {
  if (run.contains(range.commonAncestorContainer) || range.commonAncestorContainer === run) return true;
  const container = range.startContainer;
  if (!range.collapsed || container.nodeType !== Node.ELEMENT_NODE || !state.page.contains(container))
    return false;
  const findRun = (candidate, last = false) => {
    if (!candidate) return null;
    if (candidate.nodeType === Node.ELEMENT_NODE && candidate.matches(".chapter-word-edit-run")) return candidate;
    const runs = candidate.querySelectorAll?.(".chapter-word-edit-run");
    return runs?.length ? runs[last ? runs.length - 1 : 0] : null;
  };
  const previous = findRun(container.childNodes[range.startOffset - 1], true);
  const following = findRun(container.childNodes[range.startOffset]);
  if (previous !== run && following !== run) return false;
  range.selectNodeContents(run);
  range.collapse(following === run);
  selection.removeAllRanges();
  selection.addRange(range);
  return true;
}

export function chapterWordInsertLineBreak(state, run, selection, range) {
  state.pendingEdit = {
    span: run,
    before: chapterWordReadEditableRunText(run),
    selectionBefore: chapterWordCaptureRunSelection(run),
    inputType: "insertParagraph",
    time: Date.now(),
  };
  range.deleteContents();
  const lineBreak = document.createElement("br");
  lineBreak.dataset.docxLineBreak = "";
  range.insertNode(lineBreak);
  const paragraph = run.closest("p,h1,h2,h3");
  const parent = lineBreak.parentNode;
  range.setStartAfter(lineBreak);
  range.collapse(true);
  const paragraphText = paragraph ? chapterWordReadEditableRunText(paragraph) : "";
  const caretOffset = paragraph
    ? chapterWordSelectionOffset(paragraph, range.startContainer, range.startOffset)
    : null;
  const needsCaretPlaceholder = Boolean(
    paragraph && paragraphText.endsWith("\n") && caretOffset === paragraphText.length
  );
  if (needsCaretPlaceholder) {
    run.querySelectorAll("[data-docx-caret-placeholder]").forEach(placeholder => placeholder.remove());
    parent.insertBefore(chapterWordCreateCaretPlaceholder(), lineBreak.nextSibling);
    range.setStartAfter(lineBreak);
    range.collapse(true);
  } else {
    const caret = document.createTextNode("");
    parent.insertBefore(caret, lineBreak.nextSibling);
    range.setStart(caret, 0);
    range.collapse(true);
  }
  selection.removeAllRanges();
  selection.addRange(range);
  run.dispatchEvent(new Event("input", { bubbles: true }));
}

function chapterWordXmlParagraphForRun(run) {
  let node = run?.parentNode;
  while (node && node.localName !== "p") node = node.parentNode;
  return node || null;
}

function chapterWordCaptureChildNodeTree(root) {
  const snapshot = new Map();
  const visit = node => {
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    snapshot.set(node, Array.from(node.childNodes));
    Array.from(node.childNodes).forEach(visit);
  };
  visit(root);
  return snapshot;
}

function chapterWordRestoreChildNodeTree(snapshot) {
  snapshot.forEach((children, parent) => parent.replaceChildren(...children));
}

function chapterWordMergeLayoutParagraphFragments(state, paragraph) {
  const paragraphId = paragraph?.dataset.docxLayoutParagraphId;
  if (!paragraphId) return paragraph;
  const fragments = Array.from(state.page.children)
    .flatMap(page => Array.from(page.children))
    .filter(block => block.tagName === paragraph.tagName && block.dataset.docxLayoutParagraphId === paragraphId);
  const first = fragments[0] || paragraph;
  fragments.slice(1).forEach(fragment => {
    while (fragment.firstChild) first.append(fragment.firstChild);
    fragment.remove();
  });
  first.classList.remove("chapter-word-page-fragment-start", "chapter-word-page-fragment-continuation");
  delete first.dataset.docxLayoutParagraphId;
  return first;
}

function chapterWordXmlRunParentForParagraph(sourceParagraph, sourceParent, newParagraph, wrapperClones) {
  const ancestors = [];
  let node = sourceParent;
  while (node && node !== sourceParagraph) {
    ancestors.push(node);
    node = node.parentNode;
  }
  if (node !== sourceParagraph) return null;
  let parent = newParagraph;
  for (let index = ancestors.length - 1; index >= 0; index--) {
    const sourceWrapper = ancestors[index];
    let wrapper = wrapperClones.get(sourceWrapper);
    if (!wrapper) {
      wrapper = sourceWrapper.cloneNode(false);
      parent.append(wrapper);
      wrapperClones.set(sourceWrapper, wrapper);
    }
    parent = wrapper;
  }
  return parent;
}

function chapterWordCreateEmptyParagraphRun(paragraph, xmlParagraph, templateSpan, templateRun, xmlBySpan) {
  const span = templateSpan.cloneNode(false);
  span.replaceChildren(chapterWordCreateCaretPlaceholder());
  const run = templateRun.cloneNode(true);
  chapterWordReplaceRunText(run, "");
  paragraph.append(span);
  xmlParagraph.append(run);
  xmlBySpan.set(span, run);
  return { span, run };
}

function chapterWordPrepareParagraphSplit(state, run, selection, range) {
  if (!range.collapsed || !run || !state.page.contains(run)) return null;
  let paragraph = run.closest("p,h1,h2,h3");
  if (
    !paragraph ||
    paragraph.querySelector(".chapter-word-page-break,[data-word-non-text],[contenteditable='false']")
  )
    return null;
  const runId = Number(run.dataset.docxRunId);
  const xmlRun = state.runs[runId];
  let xmlParagraph = chapterWordXmlParagraphForRun(xmlRun);
  if (!xmlParagraph) return null;
  const selectionBefore = chapterWordCaptureRunSelection(run);
  let splitOffset = chapterWordSelectionOffset(run, range.startContainer, range.startOffset);
  if (splitOffset === null) return null;
  paragraph = chapterWordMergeLayoutParagraphFragments(state, paragraph);
  paragraph.removeAttribute("data-docx-layout-paragraph-id");
  paragraph.classList.remove("chapter-word-page-fragment-start", "chapter-word-page-fragment-continuation");
  const spans = Array.from(paragraph.querySelectorAll(".chapter-word-edit-run"));
  if (!spans.length || !spans.includes(run)) return null;
  const xmlBySpan = new Map();
  const xmlParents = new Map();
  const textByRun = new Map();
  state.page.querySelectorAll(".chapter-word-edit-run").forEach(span => {
    const mappedRun = state.runs[Number(span.dataset.docxRunId)];
    if (mappedRun) xmlBySpan.set(span, mappedRun);
  });
  for (const span of spans) {
    const id = Number(span.dataset.docxRunId);
    const mappedRun = state.runs[id];
    if (!mappedRun || chapterWordXmlParagraphForRun(mappedRun) !== xmlParagraph) return null;
    xmlBySpan.set(span, mappedRun);
    xmlParents.set(mappedRun, mappedRun.parentNode);
    textByRun.set(mappedRun, chapterWordReadEditableRunText(span));
  }
  const targetText = chapterWordReadEditableRunText(run);
  splitOffset = Math.max(0, Math.min(targetText.length, splitOffset));
  return {
    paragraph,
    xmlParagraph,
    run,
    xmlRun,
    selectionBefore,
    splitOffset,
    targetText,
    spans,
    xmlBySpan,
    xmlParents,
    textByRun,
    runsBefore: state.runs.slice(),
    domSnapshot: chapterWordCaptureChildNodeTree(paragraph),
    xmlSnapshot: chapterWordCaptureChildNodeTree(xmlParagraph),
  };
}

function chapterWordCreateParagraphSplit(state, run, selection, range) {
  const prepared = chapterWordPrepareParagraphSplit(state, run, selection, range);
  if (!prepared) return null;
  const {
    paragraph,
    xmlParagraph,
    xmlRun,
    selectionBefore,
    splitOffset,
    targetText,
    xmlBySpan,
    xmlParents,
    textByRun,
    runsBefore,
    domSnapshot,
    xmlSnapshot,
  } = prepared;
  const splitRun = splitOffset > 0 && splitOffset < targetText.length;
  let suffixSpan = null;
  let suffixRun = null;
  let prefixText = targetText;
  let suffixText = "";
  if (splitRun) {
    prefixText = targetText.slice(0, splitOffset);
    suffixText = targetText.slice(splitOffset);
    suffixRun = xmlRun.cloneNode(true);
    chapterWordReplaceRunText(xmlRun, prefixText);
    chapterWordReplaceRunText(suffixRun, suffixText);
    const formatting = {
      fontSlots: JSON.parse(run.dataset.docxFontSlots || "{}"),
      eastAsiaLanguage: run.dataset.docxEastAsiaLanguage || "",
      scriptFormatting: JSON.parse(run.dataset.docxScriptFormatting || "{}"),
    };
    suffixSpan = run.cloneNode(false);
    run.replaceChildren(
      chapterWordCreateEditableRunContents(
        prefixText,
        formatting.fontSlots,
        formatting.eastAsiaLanguage,
        formatting.scriptFormatting
      )
    );
    suffixSpan.replaceChildren(
      chapterWordCreateEditableRunContents(
        suffixText,
        formatting.fontSlots,
        formatting.eastAsiaLanguage,
        formatting.scriptFormatting
      )
    );
    run.parentNode.insertBefore(suffixSpan, run.nextSibling);
    xmlBySpan.set(suffixSpan, suffixRun);
    xmlParents.set(suffixRun, xmlParents.get(xmlRun));
  }
  const newParagraph = paragraph.cloneNode(false);
  newParagraph.removeAttribute("data-docx-layout-paragraph-id");
  newParagraph.classList.remove("chapter-word-page-fragment-start", "chapter-word-page-fragment-continuation");
  const splitRange = document.createRange();
  if (splitRun) splitRange.setStartBefore(suffixSpan);
  else if (splitOffset === 0) splitRange.setStartBefore(run);
  else splitRange.setStartAfter(run);
  splitRange.setEnd(paragraph, paragraph.childNodes.length);
  newParagraph.append(splitRange.extractContents());
  paragraph.parentNode.insertBefore(newParagraph, paragraph.nextSibling);

  const newXmlParagraph = xmlParagraph.cloneNode(false);
  const paragraphProperties = chapterWordXmlChild(xmlParagraph, "pPr");
  if (paragraphProperties) newXmlParagraph.append(paragraphProperties.cloneNode(true));
  xmlParagraph.parentNode.insertBefore(newXmlParagraph, xmlParagraph.nextSibling);
  const wrapperClones = new Map();
  const suffixSpans = Array.from(newParagraph.querySelectorAll(".chapter-word-edit-run"));
  for (const suffixEditableSpan of suffixSpans) {
    const movedRun = xmlBySpan.get(suffixEditableSpan);
    const originalParent = xmlParents.get(movedRun);
    const destination = chapterWordXmlRunParentForParagraph(
      xmlParagraph,
      originalParent,
      newXmlParagraph,
      wrapperClones
    );
    if (!movedRun || !destination) return null;
    destination.append(movedRun);
  }

  let emptySource = null;
  if (!paragraph.querySelector(".chapter-word-edit-run")) {
    emptySource = chapterWordCreateEmptyParagraphRun(paragraph, xmlParagraph, run, xmlRun, xmlBySpan);
  }
  let emptyTarget = null;
  if (!newParagraph.querySelector(".chapter-word-edit-run")) {
    emptyTarget = chapterWordCreateEmptyParagraphRun(newParagraph, newXmlParagraph, run, xmlRun, xmlBySpan);
  }
  const orderedRuns = [];
  state.page.querySelectorAll(".chapter-word-edit-run").forEach((span, index) => {
    const mappedRun = xmlBySpan.get(span);
    if (!mappedRun) throw new Error("ไม่สามารถจับคู่ข้อความกับข้อมูลย่อหน้า Word ได้");
    span.dataset.docxRunId = String(index);
    orderedRuns.push(mappedRun);
  });
  state.runs = orderedRuns;
  const caretSpan = newParagraph.querySelector(".chapter-word-edit-run");
  const caretPoint = chapterWordTextPoint(caretSpan, 0);
  const caretRange = document.createRange();
  caretRange.setStart(caretPoint.node, caretPoint.offset);
  caretRange.collapse(true);
  selection.removeAllRanges();
  selection.addRange(caretRange);
  state.savedSelection = caretRange.cloneRange();
  const operation = {
    type: "paragraph-split",
    sourceParagraph: paragraph,
    newParagraph,
    newXmlParagraph,
    sourceSpan: run,
    caretSpan,
    splitOffset,
    selectionBefore,
    runsBefore,
    textByRun,
    domSnapshot,
    xmlSnapshot,
  };
  return operation;
}

export function chapterWordInsertParagraph(state, run, selection, range) {
  const operation = chapterWordCreateParagraphSplit(state, run, selection, range);
  if (!operation) return false;
  state.undoStack.push(operation);
  if (state.undoStack.length > 100) state.undoStack.shift();
  state.redoStack = [];
  chapterWordMarkPreviewDirty(state);
  chapterWordReflowPages(state, operation.caretSpan, true);
  return true;
}

function chapterWordUndoParagraphSplit(state, operation) {
  chapterWordMergeLayoutParagraphFragments(state, operation.sourceParagraph);
  chapterWordMergeLayoutParagraphFragments(state, operation.newParagraph);
  chapterWordRestoreChildNodeTree(operation.domSnapshot);
  operation.textByRun.forEach((text, run) => chapterWordReplaceRunText(run, text));
  chapterWordRestoreChildNodeTree(operation.xmlSnapshot);
  state.runs = operation.runsBefore;
  operation.sourceParagraph.removeAttribute("data-docx-layout-paragraph-id");
  operation.sourceParagraph.classList.remove(
    "chapter-word-page-fragment-start",
    "chapter-word-page-fragment-continuation"
  );
  operation.newParagraph.remove();
  operation.newXmlParagraph.remove();
  chapterWordRenumberRunSpans(state);
  chapterWordRestoreRunSelection(operation.sourceSpan, operation.selectionBefore);
}

function chapterWordRetargetHistorySpan(operation, oldSpan, newSpan) {
  if (operation.span === oldSpan) operation.span = newSpan;
  if (operation.changes)
    operation.changes.forEach(change => {
      if (change.span === oldSpan) change.span = newSpan;
    });
  ["selectionBefore", "selectionAfter"].forEach(name => {
    operation[name]?.forEach?.(selection => {
      if (selection.span === oldSpan) selection.span = newSpan;
    });
  });
}

function chapterWordRedoParagraphSplit(state, operation) {
  chapterWordRestoreRunSelection(operation.sourceSpan, {
    anchor: operation.splitOffset,
    focus: operation.splitOffset,
  });
  const selection = window.getSelection();
  if (!selection?.rangeCount) return null;
  const range = selection.getRangeAt(0);
  const recreated = chapterWordCreateParagraphSplit(state, operation.sourceSpan, selection, range);
  if (!recreated) return null;
  state.redoStack.forEach(historyOperation =>
    chapterWordRetargetHistorySpan(historyOperation, operation.caretSpan, recreated.caretSpan)
  );
  return recreated;
}

export function chapterWordSetPreviewEditing(state, editing) {
  state.editing = editing;
  if (!editing) chapterWordClearSpellReview(state);
  state.page.contentEditable = String(editing);
  state.page
    .querySelectorAll(".chapter-word-preview-page")
    .forEach(page => page.classList.toggle("is-editing", editing));
  state.page.querySelectorAll(".chapter-word-edit-run").forEach(span => span.removeAttribute("contenteditable"));
  state.page.setAttribute("aria-label", editing ? "แก้ไขข้อความในเอกสาร Word" : "ตัวอย่างเอกสาร Word");
  const editButton = $("#chapter-word-preview-edit");
  const saveButton = $("#chapter-word-preview-save");
  const cancelButton = $("#chapter-word-preview-cancel");
  const spellCheckButton = $("#chapter-word-spellcheck");
  const downloadButton = $("#chapter-editor .chapter-word-preview-controls [data-download-chapter-word-file]");
  const readerButton = $("#chapter-word-preview-reader");
  const note = $("#chapter-word-preview-note");
  const tools = $("#chapter-word-editor-tools");
  if (editButton) editButton.hidden = editing;
  if (spellCheckButton) spellCheckButton.hidden = editing;
  if (downloadButton) downloadButton.hidden = editing;
  if (readerButton) readerButton.hidden = editing;
  if (tools) tools.hidden = !editing;
  if (cancelButton) cancelButton.hidden = !editing;
  if (saveButton) {
    saveButton.hidden = !editing;
    saveButton.disabled = state.saving || !state.dirty;
  }
  if (editing) chapterWordUpdateFormatControls(state);
  if (note) note.textContent = "";
}

export function chapterWordMarkPreviewDirty(state) {
  state.editRevision++;
  state.dirty = true;
  const saveButton = $("#chapter-word-preview-save");
  if (saveButton) saveButton.disabled = state.saving;
  const note = $("#chapter-word-preview-note");
  if (note) note.textContent = "มีการแก้ไขที่ยังไม่บันทึก";
}

function chapterWordSetWordAttribute(element, name, value) {
  element.setAttributeNS(chapterWordXmlNamespace, `w:${name}`, String(value));
}

function chapterWordSetRunFormatting(run, property, value) {
  let properties = chapterWordRunProperties(run);
  if (!properties && value !== null && value !== undefined) {
    properties = document.createElementNS(chapterWordXmlNamespace, "w:rPr");
    run.insertBefore(properties, run.firstChild);
  }
  if (!properties) return;
  if (property === "bold" || property === "italic") {
    const elementNames = property === "bold" ? ["b", "bCs"] : ["i", "iCs"];
    if (value === null) {
      elementNames.forEach(name => chapterWordXmlChild(properties, name)?.remove());
      return;
    }
    elementNames.forEach(name => {
      let element = chapterWordXmlChild(properties, name);
      if (!element) {
        element = document.createElementNS(chapterWordXmlNamespace, `w:${name}`);
        properties.append(element);
      }
      chapterWordSetWordAttribute(element, "val", value ? "1" : "0");
    });
  } else if (property === "fontFamily") {
    let fonts = chapterWordXmlChild(properties, "rFonts");
    if (value === null) {
      if (fonts) {
        ["ascii", "hAnsi", "eastAsia", "cs"].forEach(name =>
          fonts.removeAttributeNS(chapterWordXmlNamespace, name)
        );
        if (!fonts.attributes.length) fonts.remove();
      }
      return;
    }
    if (!fonts) {
      fonts = document.createElementNS(chapterWordXmlNamespace, "w:rFonts");
      properties.insertBefore(fonts, properties.firstChild);
    }
    ["ascii", "hAnsi", "eastAsia", "cs"].forEach(name => chapterWordSetWordAttribute(fonts, name, value));
  } else if (property === "fontSize") {
    const sizes = ["sz", "szCs"].map(name => ({ name, element: chapterWordXmlChild(properties, name) }));
    if (value === null) {
      sizes.forEach(({ element }) => element?.remove());
      return;
    }
    sizes.forEach(({ name, element: existing }) => {
      let size = existing;
      if (!size) {
        size = document.createElementNS(chapterWordXmlNamespace, `w:${name}`);
        properties.append(size);
      }
      chapterWordSetWordAttribute(size, "val", Math.round(Number(value) * 2));
    });
  }
  if (!properties.children.length) properties.remove();
}

export function chapterWordRefreshEditedFontNode(run) {
  const fontSlots = JSON.parse(run.dataset.docxFontSlots || "{}");
  if (!Object.keys(fontSlots).length) return;
  const scriptFormatting = JSON.parse(run.dataset.docxScriptFormatting || "{}");
  const selection = window.getSelection();
  const anchor = selection?.anchorNode;
  const focus = selection?.focusNode;
  if (!anchor || !run.contains(anchor)) return;
  const anchorOffset = chapterWordSelectionOffset(run, anchor, selection.anchorOffset);
  const focusOffset = chapterWordSelectionOffset(run, focus, selection.focusOffset);
  const anchorElement = anchor.nodeType === Node.ELEMENT_NODE ? anchor : anchor.parentElement;
  let target = anchorElement?.closest(".chapter-word-script-font");
  if (!target || !run.contains(target)) {
    if (anchor.nodeType === Node.TEXT_NODE && anchor.parentNode === run) target = anchor;
    else if (anchor === run)
      target = run.childNodes[selection.anchorOffset] || run.childNodes[selection.anchorOffset - 1];
  }
  if (
    !target ||
    target === run ||
    (target.nodeType !== Node.TEXT_NODE &&
      !(target.nodeType === Node.ELEMENT_NODE && target.matches(".chapter-word-script-font")))
  )
    return;
  if (target.nodeType === Node.TEXT_NODE && !target.nodeValue) return;
  const targetText = chapterWordReadEditableRunText(target);
  const fragment = chapterWordCreateEditableRunContents(
    targetText,
    fontSlots,
    run.dataset.docxEastAsiaLanguage || "",
    scriptFormatting,
    chapterWordNeedsTrailingCaretPlaceholder(run, targetText, target)
  );
  target.replaceWith(fragment);
  if (anchorOffset === null || focusOffset === null) return;
  const anchorPoint = chapterWordTextPoint(run, anchorOffset);
  const focusPoint = chapterWordTextPoint(run, focusOffset);
  selection.removeAllRanges();
  if (selection.setBaseAndExtent)
    selection.setBaseAndExtent(anchorPoint.node, anchorPoint.offset, focusPoint.node, focusPoint.offset);
  else {
    const range = document.createRange();
    const startsFirst = anchorOffset <= focusOffset;
    const start = startsFirst ? anchorPoint : focusPoint;
    const end = startsFirst ? focusPoint : anchorPoint;
    range.setStart(start.node, start.offset);
    range.setEnd(end.node, end.offset);
    selection.addRange(range);
  }
}

function chapterWordRefreshRunSpan(span, run, themeFonts) {
  const baseFontSlots = JSON.parse(span.dataset.docxBaseFontSlots || "{}");
  const baseEastAsiaLanguage = span.dataset.docxBaseEastAsiaLanguage || "";
  const baseScriptFormatting = JSON.parse(span.dataset.docxBaseScriptFormatting || "{}");
  const formatting = chapterWordMergeRunFormatting(
    { fontSlots: baseFontSlots, eastAsiaLanguage: baseEastAsiaLanguage, ...baseScriptFormatting },
    chapterWordRunFormatting(chapterWordRunProperties(run), themeFonts)
  );
  const text = chapterWordReadEditableRunText(span);
  const trailingCaretPlaceholder = chapterWordNeedsTrailingCaretPlaceholder(span, text);
  ["fontFamily", "fontSize", "color", "fontWeight", "fontStyle", "textDecoration"].forEach(property => {
    span.style[property] = "";
  });
  span.dataset.docxFontSlots = JSON.stringify(formatting.fontSlots || {});
  span.dataset.docxEastAsiaLanguage = formatting.eastAsiaLanguage || "";
  span.dataset.docxScriptFormatting = JSON.stringify(chapterWordComplexScriptFormatting(formatting));
  chapterWordApplyRunFormatting(span, formatting);
  span.replaceChildren(
    chapterWordCreateEditableRunContents(
      text,
      formatting.fontSlots || {},
      formatting.eastAsiaLanguage,
      chapterWordComplexScriptFormatting(formatting),
      trailingCaretPlaceholder
    )
  );
}

function chapterWordSaveRunProperties(run) {
  const properties = chapterWordRunProperties(run);
  return properties ? properties.cloneNode(true) : null;
}

function chapterWordRestoreRunProperties(run, snapshot) {
  chapterWordRunProperties(run)?.remove();
  if (snapshot) run.insertBefore(snapshot.cloneNode(true), run.firstChild);
}

function chapterWordRunCanSplit(run, span) {
  const parts = chapterWordXmlChildren(run);
  return (
    parts.filter(part => part.localName !== "rPr").length === 1 &&
    parts.some(part => part.localName === "t") &&
    Array.from(span.childNodes).every(
      node =>
        node.nodeType === Node.TEXT_NODE ||
        (node.nodeType === Node.ELEMENT_NODE &&
          node.matches(".chapter-word-script-font") &&
          Array.from(node.childNodes).every(child => child.nodeType === Node.TEXT_NODE))
    )
  );
}

function chapterWordMakeRunSegment(run, text) {
  const segment = run.cloneNode(true);
  chapterWordXmlChild(segment, "t").textContent = text;
  return segment;
}

function chapterWordSplitRunForFormat(state, span, run, start, end, property, value) {
  const fullText = span.textContent || "";
  if (!chapterWordRunCanSplit(run, span) || (start <= 0 && end >= fullText.length)) return null;
  start = Math.max(0, Math.min(fullText.length, start));
  end = Math.max(start, Math.min(fullText.length, end));
  if (start === end) return null;
  const selectedText = fullText.slice(start, end);
  const pieces = [
    { text: fullText.slice(0, start), selected: false },
    { text: selectedText, selected: true },
    { text: fullText.slice(end), selected: false },
  ].filter(piece => piece.text.length);
  if (pieces.length < 2) return null;
  const newRuns = pieces.map(piece => chapterWordMakeRunSegment(run, piece.text));
  const newSpans = pieces.map((piece, pieceIndex) => {
    const element = span.cloneNode(false);
    const fontSlots = JSON.parse(span.dataset.docxFontSlots || "{}");
    element.append(
      chapterWordCreateEditableRunContents(
        piece.text,
        fontSlots,
        span.dataset.docxEastAsiaLanguage || "",
        JSON.parse(span.dataset.docxScriptFormatting || "{}"),
        pieceIndex === pieces.length - 1 && chapterWordNeedsTrailingCaretPlaceholder(span, piece.text)
      )
    );
    return element;
  });
  const selectedIndex = pieces.findIndex(piece => piece.selected);
  chapterWordSetRunFormatting(newRuns[selectedIndex], property, value);
  chapterWordRefreshRunSpan(newSpans[selectedIndex], newRuns[selectedIndex], state.styles?.themeFonts);
  const runIndex = state.runs.indexOf(run);
  const xmlParent = run.parentNode;
  const spanParent = span.parentNode;
  const runNextSibling = run.nextSibling;
  const spanNextSibling = span.nextSibling;
  newRuns.forEach(segment => xmlParent.insertBefore(segment, run));
  xmlParent.removeChild(run);
  newSpans.forEach(segment => spanParent.insertBefore(segment, span));
  spanParent.removeChild(span);
  state.runs.splice(runIndex, 1, ...newRuns);
  return {
    type: "split",
    oldRun: run,
    oldSpan: span,
    newRuns,
    newSpans,
    runNextSibling,
    spanNextSibling,
    selectedSpan: newSpans[selectedIndex],
    selectedLength: selectedText.length,
  };
}

function chapterWordRenumberRunSpans(state) {
  state.page.querySelectorAll(".chapter-word-edit-run").forEach((span, index) => {
    span.dataset.docxRunId = String(index);
  });
}

export function chapterWordCaptureRunSelection(span) {
  const selection = window.getSelection();
  if (!selection?.rangeCount) return null;
  const anchor = chapterWordSelectionOffset(span, selection.anchorNode, selection.anchorOffset);
  const focus = chapterWordSelectionOffset(span, selection.focusNode, selection.focusOffset);
  return anchor === null || focus === null ? null : { anchor, focus };
}

function chapterWordRestoreRunSelection(span, savedSelection) {
  if (!savedSelection) return;
  const anchor = chapterWordTextPoint(span, savedSelection.anchor);
  const focus = chapterWordTextPoint(span, savedSelection.focus);
  const selection = window.getSelection();
  selection.removeAllRanges();
  if (selection.setBaseAndExtent) selection.setBaseAndExtent(anchor.node, anchor.offset, focus.node, focus.offset);
  else {
    const range = document.createRange();
    const startsFirst = savedSelection.anchor <= savedSelection.focus;
    const start = startsFirst ? anchor : focus;
    const end = startsFirst ? focus : anchor;
    range.setStart(start.node, start.offset);
    range.setEnd(end.node, end.offset);
    selection.addRange(range);
  }
}

export function chapterWordIsCaretAfterTrailingBreak(run, range) {
  if (!range.collapsed) return false;
  const text = chapterWordReadEditableRunText(run);
  if (
    !text.endsWith("\n") ||
    chapterWordSelectionOffset(run, range.startContainer, range.startOffset) !== text.length
  )
    return false;
  const container = range.startContainer;
  const previousMeaningfulSibling = node => {
    let sibling = node;
    while (sibling?.dataset?.docxCaretPlaceholder !== undefined) sibling = sibling.previousSibling;
    return sibling;
  };
  if (container.nodeType === Node.TEXT_NODE) {
    return container.nodeValue === "" && previousMeaningfulSibling(container.previousSibling)?.nodeName === "BR";
  }
  return (
    container.nodeType === Node.ELEMENT_NODE &&
    previousMeaningfulSibling(container.childNodes[range.startOffset - 1])?.nodeName === "BR"
  );
}

function chapterWordRestoreWordSelection(targets) {
  if (!targets?.length) return;
  const first = targets[0];
  const last = targets[targets.length - 1];
  const start = chapterWordTextPoint(first.span, first.start);
  const end = chapterWordTextPoint(last.span, last.end);
  const range = document.createRange();
  range.setStart(start.node, start.offset);
  range.setEnd(end.node, end.offset);
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
  first.span.focus();
  const state = wordSession.state;
  if (state) state.savedSelection = range.cloneRange();
}

function chapterWordSetEditableRunText(span, text) {
  const fontSlots = JSON.parse(span.dataset.docxFontSlots || "{}");
  const scriptFormatting = JSON.parse(span.dataset.docxScriptFormatting || "{}");
  const trailingCaretPlaceholder = chapterWordNeedsTrailingCaretPlaceholder(span, text);
  span.replaceChildren(
    chapterWordCreateEditableRunContents(
      text,
      fontSlots,
      span.dataset.docxEastAsiaLanguage || "",
      scriptFormatting,
      trailingCaretPlaceholder
    )
  );
}

export function chapterWordRecordTextEdit(state, span) {
  const pending = state.pendingEdit;
  state.pendingEdit = null;
  if (!pending || pending.span !== span) return;
  const after = chapterWordReadEditableRunText(span);
  if (after === pending.before) return;
  const time = Date.now();
  const selectionAfter = chapterWordCaptureRunSelection(span);
  // Undo the first keystrokes after Save without undoing the saved text too.
  const previous = state.editRevision === state.savingRevision ? null : state.undoStack[state.undoStack.length - 1];
  const wholeDocumentChange =
    previous?.type === "multi-text" &&
    previous.wholeDocument &&
    previous.changes[0]?.span === span &&
    time - previous.time < 900 &&
    previous.changes[0].after === pending.before &&
    /^(insertText|deleteContentBackward|deleteContentForward)$/.test(pending.inputType);
  const canCoalesce =
    previous?.type === "text" &&
    previous.span === span &&
    time - previous.time < 900 &&
    previous.after === pending.before &&
    previous.inputType === pending.inputType &&
    /^(insertText|deleteContentBackward|deleteContentForward)$/.test(pending.inputType);
  if (wholeDocumentChange) {
    previous.changes[0].after = after;
    previous.changes[0].selectionAfter = selectionAfter;
    previous.selectionAfter = selectionAfter;
    previous.time = time;
  } else if (canCoalesce) {
    previous.after = after;
    previous.selectionAfter = selectionAfter;
    previous.time = time;
  } else {
    state.undoStack.push({
      type: "text",
      span,
      before: pending.before,
      after,
      selectionBefore: pending.selectionBefore || null,
      selectionAfter,
      inputType: pending.inputType,
      time,
    });
    if (state.undoStack.length > 100) state.undoStack.shift();
  }
  state.redoStack = [];
  chapterWordMarkPreviewDirty(state);
}

export function chapterWordReplaceWholeDocument(state, text) {
  const spans = [...state.page.querySelectorAll(".chapter-word-edit-run")];
  if (!spans.length) return;
  chapterWordClearSpellReview(state, "เนื้อหาเปลี่ยนแล้ว · ตรวจคำผิดใหม่ได้ทุกเมื่อ");
  state.pendingEdit = null;
  const changes = spans
    .map((span, index) => ({
      span,
      before: chapterWordReadEditableRunText(span),
      after: index === 0 ? text : "",
    }))
    .filter(change => change.before !== change.after);
  spans.forEach((span, index) => chapterWordSetEditableRunText(span, index === 0 ? text : ""));
  state.selectAllActive = false;
  const first = spans[0];
  const range = document.createRange();
  range.selectNodeContents(first);
  range.collapse(false);
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
  state.savedSelection = range.cloneRange();
  first.focus();
  chapterWordReflowPages(state, first, true);
  if (changes.length) {
    state.undoStack.push({
      type: "multi-text",
      changes,
      wholeDocument: true,
      selectionBeforeAll: true,
      selectionAfter: chapterWordCaptureRunSelection(first),
      time: Date.now(),
    });
    if (state.undoStack.length > 100) state.undoStack.shift();
    state.redoStack = [];
    chapterWordMarkPreviewDirty(state);
  }
}

function chapterWordApplyHistoryOperation(state, operation, undo) {
  if (operation.type === "text") {
    chapterWordSetEditableRunText(operation.span, undo ? operation.before : operation.after);
    chapterWordRestoreRunSelection(operation.span, undo ? operation.selectionBefore : operation.selectionAfter);
  } else if (operation.type === "multi-text") {
    operation.changes.forEach(change => {
      chapterWordSetEditableRunText(change.span, undo ? change.before : change.after);
    });
    if (undo && operation.selectionBeforeAll) {
      const range = document.createRange();
      range.selectNodeContents(state.page);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    } else {
      const change = operation.changes[0];
      const savedSelection = operation.wholeDocument
        ? operation.selectionAfter
        : undo
          ? change?.selectionBefore
          : change?.selectionAfter;
      if (change) chapterWordRestoreRunSelection(change.span, savedSelection);
    }
  } else if (operation.type === "format") {
    const changes = undo ? [...operation.changes].reverse() : operation.changes;
    changes.forEach(change => {
      if (change.type === "split") {
        const fromRuns = undo ? change.newRuns : [change.oldRun];
        const toRuns = undo ? [change.oldRun] : change.newRuns;
        const fromSpans = undo ? change.newSpans : [change.oldSpan];
        const toSpans = undo ? [change.oldSpan] : change.newSpans;
        const runParent = fromRuns[0].parentNode;
        const spanParent = fromSpans[0].parentNode;
        const runIndex = state.runs.indexOf(fromRuns[0]);
        const runAnchor = undo ? change.runNextSibling : change.oldRun;
        const spanAnchor = undo ? change.spanNextSibling : change.oldSpan;
        if (undo) {
          fromRuns.forEach(node => runParent.removeChild(node));
          fromSpans.forEach(node => spanParent.removeChild(node));
          const validRunAnchor = runAnchor?.parentNode === runParent ? runAnchor : null;
          const validSpanAnchor = spanAnchor?.parentNode === spanParent ? spanAnchor : null;
          toRuns.forEach(node => runParent.insertBefore(node, validRunAnchor));
          toSpans.forEach(node => spanParent.insertBefore(node, validSpanAnchor));
        } else {
          toRuns.forEach(node => runParent.insertBefore(node, runAnchor));
          toSpans.forEach(node => spanParent.insertBefore(node, spanAnchor));
          runParent.removeChild(change.oldRun);
          spanParent.removeChild(change.oldSpan);
        }
        state.runs.splice(runIndex, fromRuns.length, ...toRuns);
      } else {
        chapterWordRestoreRunProperties(change.run, undo ? change.before : change.after);
        chapterWordRefreshRunSpan(change.span, change.run, state.styles?.themeFonts);
      }
    });
    chapterWordRenumberRunSpans(state);
    chapterWordRestoreWordSelection(undo ? operation.selectionBefore : operation.selectionAfter);
  }
  chapterWordMarkPreviewDirty(state);
}

export function chapterWordUndoRedo(undo) {
  const state = wordSession.state;
  if (!state?.editing) return;
  const source = undo ? state.undoStack : state.redoStack;
  const target = undo ? state.redoStack : state.undoStack;
  const operation = source.pop();
  if (!operation) return;
  if (operation.type === "format") chapterWordClearSpellingHighlights(state);
  else chapterWordClearSpellReview(state, "ข้อความเปลี่ยนแล้ว · ตรวจคำผิดใหม่ได้ทุกเมื่อ");
  if (operation.type === "paragraph-split") {
    if (undo) {
      chapterWordUndoParagraphSplit(state, operation);
      target.push(operation);
      chapterWordMarkPreviewDirty(state);
      chapterWordReflowPages(state, operation.sourceSpan, true);
    } else {
      const recreated = chapterWordRedoParagraphSplit(state, operation);
      if (!recreated) {
        source.push(operation);
        return;
      }
      target.push(recreated);
      chapterWordMarkPreviewDirty(state);
      chapterWordReflowPages(state, recreated.caretSpan, true);
    }
    return;
  }
  chapterWordApplyHistoryOperation(state, operation, undo);
  if (operation.type === "format") chapterWordApplySpellingHighlights(state);
  target.push(operation);
  const firstChange = operation.changes?.[0];
  const changedRun =
    operation.type === "text"
      ? operation.span
      : operation.type === "format"
        ? firstChange?.span ||
          (undo ? firstChange?.oldSpan : firstChange?.newSpans?.[0]) ||
          firstChange?.oldSpan ||
          firstChange?.newSpans?.[0] ||
          null
        : firstChange?.span || null;
  chapterWordReflowPages(state, changedRun, true);
  if (operation.type === "format")
    chapterWordRestoreWordSelection(undo ? operation.selectionBefore : operation.selectionAfter);
  if (undo && operation.type === "multi-text" && operation.selectionBeforeAll) {
    const range = document.createRange();
    range.selectNodeContents(state.page);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }
}

export function chapterWordApplySelectedFormat(property, value = null) {
  const state = wordSession.state;
  if (!state?.editing) return;
  const targets = chapterWordSelectionTargets(state);
  const status = $("#chapter-word-editor-tools .chapter-word-editor-status");
  if (!targets.length) {
    if (status) status.textContent = "ลากเลือกข้อความในเอกสารก่อนจัดรูปแบบ";
    return;
  }
  if (property === "bold" || property === "italic") {
    const isOn = targets.every(({ span }) => {
      const style = getComputedStyle(span);
      return property === "bold" ? Number.parseInt(style.fontWeight, 10) >= 600 : style.fontStyle === "italic";
    });
    value = !isOn;
  }
  chapterWordClearSpellingHighlights(state);
  const range = state.savedSelection;
  const changes = [];
  const selectionBefore = [];
  const selectionAfter = [];
  [...targets].reverse().forEach(({ span, run }) => {
    const start =
      range.startContainer === span || span.contains(range.startContainer)
        ? chapterWordSelectionOffset(span, range.startContainer, range.startOffset)
        : 0;
    const end =
      range.endContainer === span || span.contains(range.endContainer)
        ? chapterWordSelectionOffset(span, range.endContainer, range.endOffset)
        : span.textContent.length;
    const localStart = start === null ? 0 : start;
    const localEnd = end === null ? span.textContent.length : end;
    selectionBefore.unshift({ span, start: localStart, end: localEnd });
    const split = chapterWordSplitRunForFormat(state, span, run, localStart, localEnd, property, value);
    if (split) {
      changes.unshift(split);
      selectionAfter.unshift({ span: split.selectedSpan, start: 0, end: split.selectedLength });
    } else {
      const change = { type: "format", span, run, before: chapterWordSaveRunProperties(run) };
      chapterWordSetRunFormatting(run, property, value);
      chapterWordRefreshRunSpan(span, run, state.styles?.themeFonts);
      change.after = chapterWordSaveRunProperties(run);
      changes.unshift(change);
      selectionAfter.unshift({ span, start: localStart, end: localEnd });
    }
  });
  chapterWordRenumberRunSpans(state);
  const operation = { type: "format", changes, selectionBefore, selectionAfter, time: Date.now() };
  state.undoStack.push(operation);
  if (state.undoStack.length > 100) state.undoStack.shift();
  state.redoStack = [];
  chapterWordMarkPreviewDirty(state);
  chapterWordReflowPages(state, selectionAfter[0]?.span || null, true);
  chapterWordRestoreWordSelection(selectionAfter);
  chapterWordApplySpellingHighlights(state);
  chapterWordUpdateFormatControls(state);
}
