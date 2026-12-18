import { chapterWordRunFormatting, chapterWordRunProperties } from "./xml.js";
import { $ } from "../../ui/dom.js";

export function chapterWordSelectionTargets(state, range = state.savedSelection) {
  if (!range || range.collapsed) return [];
  return [...state.page.querySelectorAll(".chapter-word-edit-run")]
    .filter(span => {
      try {
        return range.intersectsNode(span);
      } catch {
        return false;
      }
    })
    .map(span => ({ span, run: state.runs[Number(span.dataset.docxRunId)] }))
    .filter(target => target.run);
}

export function chapterWordUpdateFormatControls(state) {
  const targets = chapterWordSelectionTargets(state);
  const status = state.editing
    ? $("#chapter-word-editor-tools .chapter-word-editor-status")
    : $("#chapter-word-preview-note");
  const bold = $("#chapter-word-editor-tools [data-word-format='bold']");
  const italic = $("#chapter-word-editor-tools [data-word-format='italic']");
  if (!targets.length) {
    if (status) status.textContent = "เลือกข้อความในเอกสารเพื่อจัดรูปแบบ";
    if (bold) bold.setAttribute("aria-pressed", "false");
    if (italic) italic.setAttribute("aria-pressed", "false");
    const font = $("#chapter-word-editor-tools .chapter-word-font-family");
    if (font) font.selectedIndex = -1;
    return;
  }
  const boldValues = targets.map(({ span }) => Number.parseInt(getComputedStyle(span).fontWeight, 10) >= 600);
  const italicValues = targets.map(({ span }) => getComputedStyle(span).fontStyle === "italic");
  if (bold) bold.setAttribute("aria-pressed", String(boldValues.every(Boolean)));
  if (italic) italic.setAttribute("aria-pressed", String(italicValues.every(Boolean)));
  const font = $("#chapter-word-editor-tools .chapter-word-font-family");
  const families = targets.map(
    ({ run }) => chapterWordRunFormatting(chapterWordRunProperties(run), state.styles?.themeFonts).fontFamily || ""
  );
  if (font) {
    const family = families.every(value => value === families[0]) ? families[0] : "";
    font.selectedIndex = Array.from(font.options).findIndex(option => option.value === family);
  }
  if (status) status.textContent = `เลือกข้อความใน ${targets.length} ส่วนของเอกสาร`;
}
