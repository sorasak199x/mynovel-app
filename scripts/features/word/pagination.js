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
  const lineCount = (start, end) => {
    const tops = [];
    for (let index = start; index < end; index++) {
      Array.from(spans[index].getClientRects()).forEach(rect => {
        if (rect.height > 0 && !tops.some(top => Math.abs(top - rect.top) < 1)) tops.push(rect.top);
      });
    }
    return tops.length;
  };
  let adjustedSplitSpanIndex = splitSpanIndex;
  while (adjustedSplitSpanIndex > 1 && lineCount(adjustedSplitSpanIndex, spans.length) < 2) {
    adjustedSplitSpanIndex--;
  }
  if (lineCount(adjustedSplitSpanIndex, spans.length) < 2) return null;
  if (paragraph.previousElementSibling && lineCount(0, adjustedSplitSpanIndex) < 2) return null;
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
    const paragraphId = block.dataset.docxLayoutParagraphId;
    if (
      paragraphId &&
      next &&
      next.tagName === block.tagName &&
      next.dataset.docxLayoutParagraphId === paragraphId
    ) {
      while (next.firstChild) block.append(next.firstChild);
      next.remove();
      continue;
    }
    block = next;
  }
}

function chapterWordNormalizeParagraphFragments(pagesRoot) {
  const blocks = Array.from(pagesRoot.children)
    .filter(page => page.matches(".chapter-word-preview-page"))
    .flatMap(page => Array.from(page.children));
  blocks.forEach((block, index) => {
    const paragraphId = block.dataset.docxLayoutParagraphId;
    if (!paragraphId) return;
    const previous = blocks[index - 1];
    const next = blocks[index + 1];
    const hasPrevious =
      previous?.tagName === block.tagName && previous.dataset.docxLayoutParagraphId === paragraphId;
    const hasNext = next?.tagName === block.tagName && next.dataset.docxLayoutParagraphId === paragraphId;
    block.classList.toggle("chapter-word-page-fragment-continuation", hasPrevious);
    block.classList.toggle("chapter-word-page-fragment-start", hasNext);
    if (!hasPrevious && !hasNext) delete block.dataset.docxLayoutParagraphId;
  });
}

export function chapterWordReflowPages(state, changedRun = null, allowPullForward = false) {
  const pagesRoot = state?.page;
  if (!pagesRoot) return;
  let pages = Array.from(pagesRoot.children).filter(page => page.matches(".chapter-word-preview-page"));
  if (!pages.length) return;
  const changedPage = changedRun?.closest(".chapter-word-preview-page");
  const changedPageIndex = changedPage ? pages.indexOf(changedPage) : -1;
  const startIndex = changedPageIndex >= 0 ? Math.max(0, changedPageIndex - (allowPullForward ? 1 : 0)) : 0;
  const startPage = pages[startIndex];
  if (!allowPullForward && !chapterWordPageContentOverflows(startPage)) return;
  const savedSelection = chapterWordCapturePreviewSelection(state);
  for (let index = startIndex + 1; index < pages.length; index++) {
    while (pages[index].firstChild) startPage.append(pages[index].firstChild);
  }
  chapterWordMergePageParagraphFragments(startPage);
  const pendingBlocks = Array.from(startPage.childNodes);
  startPage.replaceChildren();
  const ensurePage = index => {
    if (pages[index]) return pages[index];
    const page = startPage.cloneNode(false);
    page.replaceChildren();
    pagesRoot.append(page);
    pages.push(page);
    return page;
  };
  let nextBlockIndex = 0;
  const pendingContinuations = [];
  let pageIndex = startIndex;
  while (nextBlockIndex < pendingBlocks.length || pendingContinuations.length) {
    const block = pendingContinuations.length ? pendingContinuations.pop() : pendingBlocks[nextBlockIndex++];
    const page = ensurePage(pageIndex);
    page.append(block);
    let advancePage = false;
    while (chapterWordPageContentOverflows(page) && page.childNodes.length) {
      const lastBlock = page.lastChild;
      const continuation = chapterWordSplitParagraphAtPageBoundary(state, lastBlock, page);
      if (continuation) {
        pendingContinuations.push(continuation);
        advancePage = true;
        continue;
      }
      if (page.childNodes.length === 1) {
        advancePage = true;
        break;
      }
      page.removeChild(lastBlock);
      pendingContinuations.push(lastBlock);
      advancePage = true;
      break;
    }
    if (advancePage) pageIndex++;
  }
  while (pages.length > startIndex + 1 && !pages[pages.length - 1].childNodes.length) {
    pages.pop().remove();
  }
  chapterWordNormalizeParagraphFragments(pagesRoot);
  chapterWordRestorePreviewSelection(state, savedSelection);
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
