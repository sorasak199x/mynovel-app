import { chapterWordReflowPages } from "./pagination.js";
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
import { chapterWordParseZipEntries, chapterWordReadDocxXml } from "./zip.js";

const chapterWordGraphemeSegmenter =
  typeof Intl.Segmenter === "function" ? new Intl.Segmenter("th", { granularity: "grapheme" }) : null;

const chapterWordWordSegmenter =
  typeof Intl.Segmenter === "function" ? new Intl.Segmenter("th", { granularity: "word" }) : null;

export function chapterWordPaginationTextChunks(text, maxGraphemes = 16) {
  const graphemes = value =>
    chapterWordGraphemeSegmenter
      ? Array.from(chapterWordGraphemeSegmenter.segment(value), part => part.segment)
      : Array.from(value);
  const tokens = chapterWordWordSegmenter
    ? Array.from(chapterWordWordSegmenter.segment(text), part => part.segment)
    : graphemes(text);
  const chunks = [];
  let buffer = "";
  let bufferLength = 0;
  const flush = () => {
    if (buffer) chunks.push(buffer);
    buffer = "";
    bufferLength = 0;
  };
  tokens.forEach(token => {
    const parts = graphemes(token);
    if (parts.length > maxGraphemes) {
      flush();
      for (let index = 0; index < parts.length; index += maxGraphemes) {
        chunks.push(parts.slice(index, index + maxGraphemes).join(""));
      }
      return;
    }
    if (buffer && bufferLength + parts.length > maxGraphemes) flush();
    buffer += token;
    bufferLength += parts.length;
  });
  flush();
  return chunks;
}

function chapterWordChunkEditableRuns(root, context) {
  const spans = Array.from(root.querySelectorAll(".chapter-word-edit-run"));
  for (let spanIndex = spans.length - 1; spanIndex >= 0; spanIndex--) {
    const span = spans[spanIndex];
    const run = context.runs[Number(span.dataset.docxRunId)];
    if (!run) continue;
    const parts = chapterWordXmlChildren(run);
    if (
      parts.some(
        part =>
          part.localName !== "rPr" &&
          !["t", "tab", "noBreakHyphen", "softHyphen", "br", "cr"].includes(part.localName)
      )
    )
      continue;
    const text = chapterWordReadEditableRunText(span);
    const chunks = chapterWordPaginationTextChunks(text);
    if (chunks.length < 2) continue;
    const runIndex = context.runs.indexOf(run);
    const runParent = run.parentNode;
    const spanParent = span.parentNode;
    if (runIndex < 0 || !runParent || !spanParent) continue;
    const runAnchor = run.nextSibling;
    const spanAnchor = span.nextSibling;
    const runSegments = chunks.map(() => run.cloneNode(true));
    const spanSegments = chunks.map((chunk, index) => {
      const segment = span.cloneNode(false);
      segment.append(
        chapterWordCreateEditableRunContents(
          chunk,
          JSON.parse(span.dataset.docxFontSlots || "{}"),
          span.dataset.docxEastAsiaLanguage || "",
          JSON.parse(span.dataset.docxScriptFormatting || "{}"),
          index === chunks.length - 1 && chapterWordNeedsTrailingCaretPlaceholder(span, text)
        )
      );
      return segment;
    });
    runSegments.forEach((segment, index) => chapterWordReplaceRunText(segment, chunks[index]));
    runSegments.forEach(segment => runParent.insertBefore(segment, runAnchor));
    runParent.removeChild(run);
    spanSegments.forEach(segment => spanParent.insertBefore(segment, spanAnchor));
    spanParent.removeChild(span);
    context.runs.splice(runIndex, 1, ...runSegments);
  }
  root.querySelectorAll(".chapter-word-edit-run").forEach((span, index) => {
    span.dataset.docxRunId = String(index);
  });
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

export async function chapterWordRenderDocx(blob) {
  if (!(blob instanceof Blob)) throw new Error("ไม่พบข้อมูลไฟล์ Word");
  if (blob.size > 50 * 1024 * 1024) throw new Error("ไฟล์มีขนาดใหญ่เกินไปสำหรับแสดงตัวอย่างในหน้านี้");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const entries = chapterWordParseZipEntries(bytes);
  const documentXml = await chapterWordReadDocxXml(entries, "word/document.xml");
  if (!documentXml) throw new Error("ไม่พบเนื้อหาเอกสาร Word ในไฟล์นี้");
  const stylesXml = await chapterWordReadDocxXml(entries, "word/styles.xml");
  const themeXml = await chapterWordReadDocxXml(entries, "word/theme/theme1.xml");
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
  chapterWordXmlChildren(body).forEach(block => {
    if (block.localName === "p") chapterWordAppendParagraph(page, block, context);
    else if (block.localName === "tbl") chapterWordAppendTable(page, block, context);
  });
  chapterWordChunkEditableRuns(page, context);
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
  blocks.forEach(block => page.append(block));
  const layoutState = { page: pages, runs: context.runs, layoutParagraphSequence: 0 };
  chapterWordReflowPages(layoutState, null, true);
  measureHost.remove();
  return {
    page: pages,
    xml,
    entries,
    runs: context.runs,
    styles,
    layoutParagraphSequence: layoutState.layoutParagraphSequence,
  };
}
