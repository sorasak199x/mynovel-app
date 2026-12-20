import { chapterWordPaginateBlocks } from "./pagination.js";
import {
  chapterWordApplyRunFormatting,
  chapterWordComplexScriptFormatting,
  chapterWordCreateCaretPlaceholder,
  chapterWordCreateEditableRunContents,
  chapterWordCreateScriptFontFragment,
  chapterWordMergeRunFormatting,
  chapterWordNeedsTrailingCaretPlaceholder,
  chapterWordParagraphFormatting,
  chapterWordReadEditableRunText,
  chapterWordReadStyles,
  chapterWordReadThemeFonts,
  chapterWordReplaceRunText,
  chapterWordResolveStyle,
  chapterWordRunFormatting,
  chapterWordXmlAttr,
  chapterWordXmlChild,
  chapterWordXmlChildren,
  chapterWordXmlNamespace,
} from "./xml.js";
import { readWordPackage } from "./package-reader.js";
import { chapterWordPaginationTextChunks, segmentWordRuns } from "./segments.js";

export { chapterWordPaginationTextChunks };

function* chapterWordChunkEditableRuns(spans, texts, chunkCache, context) {
  // Keep original indexes valid for every source run. Repeated indexOf and
  // splice on a growing array made large documents quadratic to open.
  const runs = [];
  for (let spanIndex = 0; spanIndex < spans.length; spanIndex++) {
    if (spanIndex % 16 === 0) yield;
    const span = spans[spanIndex];
    const run = context.runs[Number(span.dataset.docxRunId)];
    if (!run) continue;
    span.dataset.docxRunId = String(runs.length);
    runs.push(run);
    const parts = chapterWordXmlChildren(run);
    if (parts.some(part => !["rPr", "t", "tab", "noBreakHyphen", "softHyphen", "br", "cr"].includes(part.localName)))
      continue;
    const text = texts[spanIndex];
    if (text.length <= 16) continue;
    const chunks = chunkCache.get(text) || chapterWordPaginationTextChunks(text);
    if (text.length < 512 && chunkCache.size < 256) chunkCache.set(text, chunks);
    if (chunks.length < 2) continue;
    const runParent = run.parentNode;
    const spanParent = span.parentNode;
    if (!runParent || !spanParent) continue;
    const fontSlots = JSON.parse(span.dataset.docxFontSlots || "{}");
    const scriptFormatting = JSON.parse(span.dataset.docxScriptFormatting || "{}");
    const trailingPlaceholder = chapterWordNeedsTrailingCaretPlaceholder(span, text);
    runs.pop();
    for (let index = 0; index < chunks.length; index++) {
      if (index && index % 64 === 0) yield;
      const chunk = chunks[index];
      const runSegment = run.cloneNode(true);
      chapterWordReplaceRunText(runSegment, chunk);
      runParent.insertBefore(runSegment, run);
      const segment = span.cloneNode(false);
      segment.dataset.docxRunId = String(runs.length);
      segment.append(
        chapterWordCreateEditableRunContents(
          chunk, fontSlots, span.dataset.docxEastAsiaLanguage || "", scriptFormatting,
          index === chunks.length - 1 && trailingPlaceholder
        )
      );
      spanParent.insertBefore(segment, span);
      runs.push(runSegment);
    }
    runParent.removeChild(run);
    spanParent.removeChild(span);
  }
  context.runs = runs;
}

function chapterWordAppendRunContent(parent, run, context, baseFormatting) {
  const properties = chapterWordXmlChild(run, "rPr");
  const runStyleId = chapterWordXmlAttr(chapterWordXmlChild(properties, "rStyle"), "val");
  const inheritedFormatting = chapterWordMergeRunFormatting(
    baseFormatting,
    chapterWordResolveStyle(context.styles, runStyleId, "run")
  );
  const formatting = chapterWordMergeRunFormatting(
    inheritedFormatting,
    chapterWordRunFormatting(properties, context.styles.themeFonts)
  );
  const runParts = chapterWordXmlChildren(run);
  const hasDrawing = runParts.some(
    part => part.localName === "drawing" || part.localName === "pict" || part.localName === "object"
  );
  const hasPageBreak = runParts.some(
    part => part.localName === "br" && chapterWordXmlAttr(part, "type") === "page"
  );
  const hasUnsupportedContent = runParts.some(
    part =>
      part.localName !== "rPr" && !["t", "tab", "noBreakHyphen", "softHyphen", "br", "cr"].includes(part.localName)
  );
  const hasEditableText = runParts.some(
    part =>
      part.localName === "t" ||
      part.localName === "tab" ||
      part.localName === "noBreakHyphen" ||
      part.localName === "softHyphen" ||
      part.localName === "cr" ||
      (part.localName === "br" && chapterWordXmlAttr(part, "type") !== "page")
  );
  const runId =
    hasEditableText && !hasDrawing && !hasPageBreak && !hasUnsupportedContent ? context.runs.push(run) - 1 : null;
  let span;
  const createSpan = () => {
    span = document.createElement("span");
    if (runId !== null) {
      span.className = "chapter-word-edit-run";
      span.dataset.docxRunId = String(runId);
    } else if (hasDrawing) {
      span.contentEditable = "false";
    }
    span.dataset.docxFontSlots = JSON.stringify(formatting.fontSlots || {});
    span.dataset.docxBaseFontSlots = JSON.stringify(inheritedFormatting.fontSlots || {});
    span.dataset.docxEastAsiaLanguage = formatting.eastAsiaLanguage || "";
    span.dataset.docxBaseEastAsiaLanguage = inheritedFormatting.eastAsiaLanguage || "";
    span.dataset.docxScriptFormatting = JSON.stringify(chapterWordComplexScriptFormatting(formatting));
    span.dataset.docxBaseScriptFormatting = JSON.stringify(
      chapterWordComplexScriptFormatting(inheritedFormatting)
    );
    chapterWordApplyRunFormatting(span, formatting);
  };
  const flushSpan = () => {
    if (runId !== null && chapterWordReadEditableRunText(span) === "" && !span.querySelector("br")) {
      span.replaceChildren(chapterWordCreateCaretPlaceholder());
    }
    if (span.childNodes.length || runId !== null) parent.append(span);
    createSpan();
  };
  createSpan();
  runParts.forEach(part => {
    if (part.localName === "t")
      span.append(
        chapterWordCreateScriptFontFragment(
          part.textContent || "",
          formatting.fontSlots || {},
          formatting.eastAsiaLanguage,
          chapterWordComplexScriptFormatting(formatting)
        )
      );
    else if (part.localName === "tab") span.append(document.createTextNode("\t"));
    else if (part.localName === "noBreakHyphen")
      span.append(
        chapterWordCreateScriptFontFragment(
          "\u2011",
          formatting.fontSlots || {},
          formatting.eastAsiaLanguage,
          chapterWordComplexScriptFormatting(formatting)
        )
      );
    else if (part.localName === "softHyphen")
      span.append(
        chapterWordCreateScriptFontFragment(
          "\u00ad",
          formatting.fontSlots || {},
          formatting.eastAsiaLanguage,
          chapterWordComplexScriptFormatting(formatting)
        )
      );
    else if (part.localName === "br" || part.localName === "cr") {
      if (chapterWordXmlAttr(part, "type") === "page") {
        flushSpan();
        const pageBreak = document.createElement("hr");
        pageBreak.className = "chapter-word-page-break";
        pageBreak.contentEditable = "false";
        parent.append(pageBreak);
      } else {
        const lineBreak = document.createElement("br");
        lineBreak.dataset.docxLineBreak = "";
        span.append(lineBreak);
      }
    } else if (part.localName === "drawing" || part.localName === "pict") {
      const placeholder = document.createElement("span");
      placeholder.textContent = "[รูปภาพในเอกสาร Word]";
      placeholder.setAttribute("aria-label", "รูปภาพในเอกสาร Word");
      placeholder.dataset.wordNonText = "";
      placeholder.contentEditable = "false";
      span.append(placeholder);
    }
  });
  flushSpan();
}

function chapterWordAppendParagraph(parent, paragraph, context) {
  const paragraphProperties = chapterWordXmlChild(paragraph, "pPr");
  const styleId =
    chapterWordXmlAttr(chapterWordXmlChild(paragraphProperties, "pStyle"), "val") ||
    context.styles.defaultParagraphStyleId ||
    "";
  const styleRecord = context.styles.records.get(styleId);
  const headingMatch = (styleRecord?.name || styleId).match(/heading\s*(\d+)/i);
  const headingLevel = headingMatch ? Math.min(3, Number(headingMatch[1])) : 0;
  const element = document.createElement(headingLevel ? `h${headingLevel}` : "p");
  const paragraphFormatting = {
    ...(context.styles.paragraphDefaults || {}),
    ...chapterWordResolveStyle(context.styles, styleId, "paragraph"),
    ...chapterWordParagraphFormatting(paragraphProperties),
  };
  Object.entries(paragraphFormatting).forEach(([name, value]) => {
    element.style[name] = value;
  });
  const baseRunFormatting = chapterWordMergeRunFormatting(
    context.styles.defaults,
    chapterWordResolveStyle(context.styles, styleId, "run"),
    chapterWordRunFormatting(chapterWordXmlChild(paragraphProperties, "rPr"), context.styles.themeFonts)
  );
  chapterWordXmlChildren(paragraph).forEach(part => {
    if (part.localName === "r") chapterWordAppendRunContent(element, part, context, baseRunFormatting);
    else if (part.localName === "hyperlink") {
      const link = document.createElement("span");
      link.style.color = "#1558b0";
      link.style.textDecoration = "underline";
      chapterWordXmlChildren(part, "r").forEach(run =>
        chapterWordAppendRunContent(link, run, context, baseRunFormatting)
      );
      element.append(link);
    }
  });
  if (!element.childNodes.length) {
    const emptyRun = document.createElementNS(chapterWordXmlNamespace, "w:r");
    const emptyText = document.createElementNS(chapterWordXmlNamespace, "w:t");
    emptyText.setAttributeNS("http://www.w3.org/XML/1998/namespace", "xml:space", "preserve");
    emptyRun.append(emptyText);
    paragraph.append(emptyRun);
    chapterWordAppendRunContent(element, emptyRun, context, baseRunFormatting);
  }
  const lastRun = [...element.querySelectorAll(".chapter-word-edit-run")].pop();
  if (lastRun) {
    const lastRunText = chapterWordReadEditableRunText(lastRun);
    if (chapterWordNeedsTrailingCaretPlaceholder(lastRun, lastRunText))
      lastRun.append(chapterWordCreateCaretPlaceholder());
  }
  parent.append(element);
}

function chapterWordAppendTable(parent, table, context) {
  const htmlTable = document.createElement("table");
  chapterWordXmlChildren(table, "tr").forEach(row => {
    const htmlRow = document.createElement("tr");
    chapterWordXmlChildren(row, "tc").forEach(cell => {
      const htmlCell = document.createElement("td");
      chapterWordXmlChildren(cell).forEach(block => {
        if (block.localName === "p") chapterWordAppendParagraph(htmlCell, block, context);
        else if (block.localName === "tbl") chapterWordAppendTable(htmlCell, block, context);
      });
      htmlRow.append(htmlCell);
    });
    htmlTable.append(htmlRow);
  });
  parent.append(htmlTable);
}

export async function chapterWordRenderDocx(blob, isCurrent = () => true) {
  if (!(blob instanceof Blob)) throw new Error("ไม่พบข้อมูลไฟล์ Word");
  if (blob.size > 50 * 1024 * 1024) throw new Error("ไฟล์มีขนาดใหญ่เกินไปสำหรับแสดงตัวอย่างในหน้านี้");
  const { entries, documentXml, stylesXml, themeXml } = await readWordPackage(blob);
  if (!isCurrent()) throw new DOMException("Document changed", "AbortError");
  const parser = new DOMParser();
  const xml = parser.parseFromString(documentXml, "application/xml");
  if (xml.querySelector("parsererror")) throw new Error("อ่านโครงสร้างเอกสาร Word ไม่สำเร็จ");
  const body = chapterWordXmlChild(xml.documentElement, "body");
  if (!body) throw new Error("ไม่พบเนื้อหาเอกสาร Word");
  const styles = chapterWordReadStyles(stylesXml, chapterWordReadThemeFonts(themeXml));
  const page = document.createElement("article");
  page.className = "chapter-word-preview-page";
  const section = chapterWordXmlChild(body, "sectPr");
  const pageSize = chapterWordXmlChild(section, "pgSz");
  const pageWidth = Number(chapterWordXmlAttr(pageSize, "w"));
  const pageHeight = Number(chapterWordXmlAttr(pageSize, "h"));
  page.style.width = pageWidth >= 5000 && pageWidth <= 30000 ? `${(pageWidth / 1440) * 96}px` : "210mm";
  page.style.height = pageHeight >= 7000 && pageHeight <= 40000 ? `${(pageHeight / 1440) * 96}px` : "297mm";
  const margins = chapterWordXmlChild(section, "pgMar");
  const margin = (name, fallback) => {
    const value = chapterWordXmlAttr(margins, name);
    return value !== "" && Number.isFinite(Number(value)) ? Number(value) : fallback;
  };
  const twipsToPx = value => `${(value / 1440) * 96}px`;
  page.style.padding = `${twipsToPx(margin("top", 1440))} ${twipsToPx(margin("right", 1440))} ${twipsToPx(margin("bottom", 1440))} ${twipsToPx(margin("left", 1440))}`;
  const context = { styles, runs: [] };
  let deadline = performance.now() + 10;
  const yieldForInput = async () => {
    if (globalThis.scheduler?.yield) await globalThis.scheduler.yield();
    else await new Promise(resolve => setTimeout(resolve, 0));
    if (!isCurrent()) throw new DOMException("Document changed", "AbortError");
    deadline = performance.now() + 10;
  };
  for (const block of chapterWordXmlChildren(body)) {
    if (block.localName === "p") chapterWordAppendParagraph(page, block, context);
    else if (block.localName === "tbl") chapterWordAppendTable(page, block, context);
    if (performance.now() >= deadline) await yieldForInput();
  }
  const spans = Array.from(page.querySelectorAll(".chapter-word-edit-run"));
  const texts = [];
  for (const span of spans) {
    texts.push(chapterWordReadEditableRunText(span));
    if (performance.now() >= deadline) await yieldForInput();
  }
  const chunkCache = await segmentWordRuns(texts, isCurrent);
  for (const _ of chapterWordChunkEditableRuns(spans, texts, chunkCache, context)) {
    if (performance.now() >= deadline) await yieldForInput();
  }
  const blocks = Array.from(page.childNodes);
  page.replaceChildren();
  const pages = document.createElement("div");
  pages.className = "chapter-word-preview-pages";
  pages.setAttribute("aria-label", "เอกสาร Word แบ่งหน้ากระดาษ");
  pages.append(page);
  const measureHost = document.createElement("div");
  measureHost.className = "chapter-word-preview-measure";
  measureHost.append(pages);
  document.body.append(measureHost);
  const layoutState = { page: pages, runs: context.runs, layoutParagraphSequence: 0 };
  try {
    for (const _ of chapterWordPaginateBlocks(layoutState, blocks)) {
      if (performance.now() >= deadline) await yieldForInput();
    }
  } finally {
    measureHost.remove();
  }
  return {
    page: pages,
    xml,
    entries,
    runs: context.runs,
    styles,
    layoutParagraphSequence: layoutState.layoutParagraphSequence,
  };
}
