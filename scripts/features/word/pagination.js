import { chapterWordReadEditableRunText } from "./xml.js";

function chapterWordPageContentBottom(page) {
  const style = getComputedStyle(page);
  const bottomInset =
    (Number.parseFloat(style.borderBottomWidth) || 0) + (Number.parseFloat(style.paddingBottom) || 0);
  return page.getBoundingClientRect().bottom - bottomInset;
}

function chapterWordPageContentOverflows(page) {
  const lastBlock = page?.lastElementChild;
  return Boolean(lastBlock && lastBlock.getBoundingClientRect().bottom > chapterWordPageContentBottom(page) + 1);
}

function chapterWordSplitParagraphAtPageBoundary(state, paragraph, page) {
  if (!paragraph?.matches("p,h1,h2,h3")) return null;
  const spans = Array.from(paragraph.querySelectorAll(".chapter-word-edit-run"));
  if (spans.length < 2) return null;
  const contentBottom = chapterWordPageContentBottom(page);
  const splitSpanIndex = spans.findIndex(
    (span, index) => index > 0 && Array.from(span.getClientRects()).some(rect => rect.bottom > contentBottom + 1)
  );
  if (splitSpanIndex < 1) return null;
  const hasTwoLines = (start, end) => {
    let top;
    for (let index = start; index < end; index++) {
      for (const rect of spans[index].getClientRects()) {
        if (rect.height <= 0) continue;
        if (top === undefined) top = rect.top;
        else if (Math.abs(top - rect.top) >= 1) return true;
      }
    }
    return false;
  };
  let adjustedSplitSpanIndex = splitSpanIndex;
  while (adjustedSplitSpanIndex > 1 && !hasTwoLines(adjustedSplitSpanIndex, spans.length)) {
    adjustedSplitSpanIndex--;
  }
  // A paragraph already occupying a whole page cannot move to a fresh page.
  if (paragraph.previousElementSibling &&
      (!hasTwoLines(adjustedSplitSpanIndex, spans.length) || !hasTwoLines(0, adjustedSplitSpanIndex))) return null;
  const splitSpan = spans[adjustedSplitSpanIndex];
  const range = document.createRange();
  range.setStartBefore(splitSpan);
  range.setEnd(paragraph, paragraph.childNodes.length);
  if (range.collapsed) return null;
  const suffix = range.extractContents();
  const continuation = paragraph.cloneNode(false);
  let paragraphId = paragraph.dataset.docxLayoutParagraphId;
  if (!paragraphId) {
    state.layoutParagraphSequence = (Number(state.layoutParagraphSequence) || 0) + 1;
    paragraphId = `layout-${state.layoutParagraphSequence}`;
    paragraph.dataset.docxLayoutParagraphId = paragraphId;
  }
  continuation.dataset.docxLayoutParagraphId = paragraphId;
  continuation.classList.add("chapter-word-page-fragment-continuation");
  paragraph.classList.add("chapter-word-page-fragment-start");
  continuation.append(suffix);
  return continuation;
}

function chapterWordMergePageParagraphFragments(page) {
  let block = page.firstElementChild;
  while (block) {
    const next = block.nextElementSibling;
    if (sameParagraph(block, next)) {
      while (next.firstChild) block.append(next.firstChild);
      block.classList.toggle("chapter-word-page-fragment-start", next.classList.contains("chapter-word-page-fragment-start"));
      next.remove();
      continue;
    }
    block = next;
  }
}

function sameParagraph(block, other) {
  const id = block?.dataset.docxLayoutParagraphId;
  return id && other?.tagName === block.tagName && other.dataset.docxLayoutParagraphId === id;
}

function normalizeFragments(page) {
  for (const block of page.children) {
    if (!block.dataset.docxLayoutParagraphId) continue;
    const previous = block.previousElementSibling || page.previousElementSibling?.lastElementChild;
    const next = block.nextElementSibling || page.nextElementSibling?.firstElementChild;
    const continued = Boolean(sameParagraph(block, previous));
    const continues = Boolean(sameParagraph(block, next));
    block.classList.toggle("chapter-word-page-fragment-continuation", continued);
    block.classList.toggle("chapter-word-page-fragment-start", continues);
    if (!continued && !continues) delete block.dataset.docxLayoutParagraphId;
  }
}

// The paragraph wrapper may change when a paragraph splits, but its editable
// runs are moved, never cloned. Compare the actual first run of the next page.
function pageBoundary(page) {
  const block = page?.firstElementChild;
  if (!block) return [];
  const runs = block.querySelectorAll(".chapter-word-edit-run");
  return [runs[0] || block, runs[runs.length - 1], block.nextElementSibling];
}

function nextNonemptyPage(page) {
  let next = page.nextElementSibling;
  while (next && !next.firstChild) {
    next.remove();
    next = page.nextElementSibling;
  }
  return next;
}

// Resolve just one boundary, leaving the rest of the document in the DOM.
// Pull candidates from the front of the next page until the first one that
// does not fit. Keep the same two-line split policy as initial pagination.
function reflowBoundary(state, page) {
  let next = nextNonemptyPage(page);
  const boundary = pageBoundary(next);
  while (!chapterWordPageContentOverflows(page) && next) {
    const block = next.firstChild;
    page.append(block);
    if (block.dataset && sameParagraph(block, block.previousElementSibling)) chapterWordMergePageParagraphFragments(page);
    if (!next.firstChild && !chapterWordPageContentOverflows(page)) next = nextNonemptyPage(page);
  }
  const overflow = [];
  while (chapterWordPageContentOverflows(page)) {
    const block = page.lastElementChild;
    // Whole blocks that start on the next page need no run measurements.
    const continuation = block.getBoundingClientRect().top < chapterWordPageContentBottom(page)
      ? chapterWordSplitParagraphAtPageBoundary(state, block, page)
      : null;
    if (continuation) overflow.push(continuation);
    else if (block.previousElementSibling) {
      overflow.push(block);
      block.remove();
    } else break; // Oversized unsplittable table or image.
  }
  if (overflow.length) {
    if (!next) {
      next = page.cloneNode(false);
      page.after(next);
    }
    for (const block of overflow) next.prepend(block);
    chapterWordMergePageParagraphFragments(next);
  }
  if (next && !next.firstChild) next = nextNonemptyPage(page);
  normalizeFragments(page);
  if (!next) return null;
  normalizeFragments(next);
  const after = pageBoundary(next);
  return after.length !== boundary.length || after.some((node, index) => node !== boundary[index]) ? next : null;
}

// Save the live text nodes and offsets during page moves. A document-wide
// text index is only needed for operations which replace the runs themselves.
function capturePageSelection(root) {
  const selection = window.getSelection();
  if (!selection?.rangeCount || !root.contains(selection.anchorNode) || !root.contains(selection.focusNode))
    return null;
  const { anchorNode, anchorOffset, focusNode, focusOffset } = selection;
  const selectAll = anchorNode === root && focusNode === root &&
    Math.min(anchorOffset, focusOffset) === 0 && Math.max(anchorOffset, focusOffset) === root.childNodes.length;
  return { anchorNode, anchorOffset, focusNode, focusOffset, selectAll };
}

function restorePageSelection(state, saved) {
  if (!saved) return;
  if (saved.selectAll) return chapterWordRestorePreviewSelection(state, saved);
  const { anchorNode, anchorOffset, focusNode, focusOffset } = saved;
  if (!state.page.contains(anchorNode) || !state.page.contains(focusNode)) return;
  const selection = window.getSelection();
  if (selection.anchorNode === anchorNode && selection.anchorOffset === anchorOffset &&
      selection.focusNode === focusNode && selection.focusOffset === focusOffset) return;
  const clamp = (node, offset) => Math.min(offset, node.nodeType === Node.TEXT_NODE ? node.length : node.childNodes.length);
  selection.setBaseAndExtent(anchorNode, clamp(anchorNode, anchorOffset), focusNode, clamp(focusNode, focusOffset));
  state.savedSelection = selection.getRangeAt(0).cloneRange();
}

const layoutJobs = new WeakMap();
const FRAME_BUDGET_MS = 8;

export function chapterWordLayoutPending(state) {
  return layoutJobs.has(state);
}

function runLayout(state, job) {
  const { root, pending } = job;
  if (layoutJobs.get(state) !== job) return;
  job.frame = 0;
  if (state.composing) return;
  // Narrow-screen pages use height:auto. Joining them based on their current
  // bottom would collapse the entire document into one page at each deletion.
  if (
    state.page !== root || !root.isConnected || state.isCurrentProject?.() === false ||
    !root.getClientRects().length ||
    (root.closest(".chapter-word-preview-stage") && window.matchMedia("(max-width: 600px)").matches)
  ) {
    layoutJobs.delete(state);
    return;
  }
  const saved = capturePageSelection(root);
  const deadline = performance.now() + FRAME_BUDGET_MS;
  do {
    const page = pending.values().next().value;
    pending.delete(page);
    if (page.parentElement !== root) continue;
    const moved = reflowBoundary(state, page);
    if (moved) pending.add(moved);
  } while (pending.size && performance.now() < deadline);
  restorePageSelection(state, saved);
  if (pending.size) job.frame = requestAnimationFrame(() => runLayout(state, job));
  else layoutJobs.delete(state);
}

export function chapterWordReflowPages(state, changedRun = null, allowPullForward = false) {
  const root = state?.page;
  if (!root?.firstElementChild) return;
  const changed = changedRun?.closest(".chapter-word-preview-page");
  const previous = layoutJobs.get(state);
  if (!previous && changed && !allowPullForward && !chapterWordPageContentOverflows(changed)) return;
  if (previous?.frame) cancelAnimationFrame(previous.frame);
  // A new edit gets priority, but outstanding work further down the document
  // still needs to finish even if the new edit's page boundary is unchanged.
  const pending = new Set();
  if (changed?.parentElement === root) {
    if (allowPullForward && changed.previousElementSibling) pending.add(changed.previousElementSibling);
    pending.add(changed);
    if (previous?.root === root) for (const page of previous.pending) pending.add(page);
  } else {
    for (const page of root.children) pending.add(page);
  }
  const job = { root, pending, frame: 0 };
  layoutJobs.set(state, job);
  runLayout(state, job);
}

// Initial layout uses detached blocks. Yield complete pages so the renderer
// can give the browser time to paint and check whether the editor is stale.
export function* chapterWordPaginateBlocks(state, blocks) {
  const root = state.page;
  let page = root.firstElementChild;
  const pending = [];
  let index = 0;
  while (index < blocks.length || pending.length) {
    const block = pending.length ? pending.pop() : blocks[index++];
    page.append(block);
    if (!chapterWordPageContentOverflows(page)) continue;
    while (chapterWordPageContentOverflows(page)) {
      const last = page.lastElementChild;
      const continuation = chapterWordSplitParagraphAtPageBoundary(state, last, page);
      if (continuation) pending.push(continuation);
      else {
        if (last.previousElementSibling) {
          last.remove();
          pending.push(last);
        }
        break;
      }
    }
    if (pending.length || index < blocks.length) {
      yield page;
      page = page.cloneNode(false);
      root.append(page);
    }
  }
  for (const item of root.children) normalizeFragments(item);
}

export function chapterWordSelectionOffset(span, node, offset) {
  if (node !== span && !span.contains(node)) return null;
  const range = document.createRange();
  range.selectNodeContents(span);
  range.setEnd(node, offset);
  const contents = document.createElement("span");
  contents.append(range.cloneContents());
  return chapterWordReadEditableRunText(contents).length;
}

export function chapterWordBuildTextIndex(state) {
  const spans = [...state.page.querySelectorAll(".chapter-word-edit-run")];
  const entries = [];
  let text = "";
  let previousBlock = null;
  spans.forEach(span => {
    const block = span.closest("p,h1,h2,h3,td,th");
    const sameParagraph =
      block?.dataset.docxLayoutParagraphId &&
      block.dataset.docxLayoutParagraphId === previousBlock?.dataset.docxLayoutParagraphId;
    if (previousBlock && block !== previousBlock && !sameParagraph) text += "\n";
    const value = chapterWordReadEditableRunText(span);
    entries.push({ span, start: text.length, end: text.length + value.length, value });
    text += value;
    previousBlock = block;
  });
  return { text, entries };
}

export function chapterWordCapturePreviewSelection(state) {
  const selection = window.getSelection();
  if (
    !selection?.rangeCount ||
    !state.page.contains(selection.anchorNode) ||
    !state.page.contains(selection.focusNode)
  )
    return null;
  if (
    selection.anchorNode === state.page &&
    selection.focusNode === state.page &&
    ((selection.anchorOffset === 0 && selection.focusOffset === state.page.childNodes.length) ||
      (selection.focusOffset === 0 && selection.anchorOffset === state.page.childNodes.length))
  ) {
    return { selectAll: true };
  }
  const { entries } = chapterWordBuildTextIndex(state);
  const getOffset = (node, offset) => {
    const element = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    const span = element?.closest(".chapter-word-edit-run");
    const entry = entries.find(item => item.span === span);
    const localOffset = span ? chapterWordSelectionOffset(span, node, offset) : null;
    return entry && localOffset !== null ? entry.start + localOffset : null;
  };
  const anchor = getOffset(selection.anchorNode, selection.anchorOffset);
  const focus = getOffset(selection.focusNode, selection.focusOffset);
  return anchor === null || focus === null ? null : { anchor, focus };
}

export function chapterWordRestorePreviewSelection(state, savedSelection) {
  if (!savedSelection) return;
  const selection = window.getSelection();
  selection.removeAllRanges();
  if (savedSelection.selectAll) {
    const range = document.createRange();
    range.selectNodeContents(state.page);
    selection.addRange(range);
    state.selectAllActive = true;
    state.savedSelection = range.cloneRange();
    return;
  }
  const { entries } = chapterWordBuildTextIndex(state);
  const getPoint = offset => {
    let entry = entries.find(item => offset >= item.start && offset <= item.end);
    if (!entry) entry = entries.find(item => item.start >= offset) || entries[entries.length - 1];
    if (!entry) return { node: state.page, offset: 0 };
    return chapterWordTextPoint(entry.span, Math.max(0, Math.min(entry.value.length, offset - entry.start)));
  };
  const anchor = getPoint(savedSelection.anchor);
  const focus = getPoint(savedSelection.focus);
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
  state.selectAllActive = false;
  state.savedSelection = selection.getRangeAt(0).cloneRange();
}

export function chapterWordTextPoint(span, offset) {
  let cursor = 0;
  const walker = document.createTreeWalker(span, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode: node =>
      node.nodeType === Node.TEXT_NODE || node.tagName === "BR"
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_SKIP,
  });
  let node;
  while ((node = walker.nextNode())) {
    if (node.nodeType === Node.TEXT_NODE) {
      const end = cursor + (node.nodeValue || "").length;
      if (offset <= end) return { node, offset: Math.max(0, offset - cursor) };
      cursor = end;
    } else {
      const parent = node.parentNode;
      const index = Array.prototype.indexOf.call(parent.childNodes, node);
      if (node.dataset?.docxCaretPlaceholder !== undefined) {
        if (offset === cursor) return { node: parent, offset: index };
        continue;
      }
      if (offset === cursor) return { node: parent, offset: index };
      cursor++;
      if (offset === cursor) {
        const emptyCaret = node.nextSibling;
        if (emptyCaret?.nodeType === Node.TEXT_NODE && emptyCaret.nodeValue === "")
          return { node: emptyCaret, offset: 0 };
        return { node: parent, offset: index + 1 };
      }
    }
  }
  const last = span.lastChild;
  if (last?.nodeType === Node.TEXT_NODE) return { node: last, offset: (last.nodeValue || "").length };
  return { node: span, offset: span.childNodes.length };
}
