import { data } from "../app/session.js";
import { sectionSaver } from "../data/save.js";
import { requestDeleteConfirmation } from "../ui/dialogs.js";
import { $, arrowIcon, escapeHTML } from "../ui/dom.js";
import { collectWords, searchKey, wordInitial } from "./lexicon-utils.js";
import { copyEntry, lexIcon, notifyLibrary, pagedList } from "../ui/lexicon.js";

const save = sectionSaver("vocabulary");

let spellingDictionaryIndex = null;
let spellingDictionaryIndexNovelId = null;
let spellingWordSegmenter = null;
let spellingGraphemeSegmenter = null;

const initials = $("#spelling-initials");
const previous = $("#spelling-prev"), next = $("#spelling-next");
previous.innerHTML = arrowIcon("left");
next.innerHTML = arrowIcon("right");
function updateArrows() {
  const overflow = initials.scrollWidth > initials.parentElement.clientWidth + 1;
  previous.hidden = next.hidden = !overflow;
  previous.disabled = initials.scrollLeft < 1;
  next.disabled = initials.scrollLeft + initials.clientWidth >= initials.scrollWidth - 1;
}

function stepLetters(direction) {
  initials.scrollBy({
    left: direction * Math.max(40, initials.clientWidth - 48),
    behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
  });
}
previous.onclick = () => stepLetters(-1);
next.onclick = () => stepLetters(1);
initials.addEventListener("scroll", updateArrows, { passive: true });
new ResizeObserver(updateArrows).observe(initials);

const wordForm = $("#spelling-dictionary-form");
const dictionary = pagedList($("#spelling-dictionary-list"), $("#spelling-more"), ({ entry, initial }) => {
  const id = escapeHTML(entry.id), word = escapeHTML(entry.correct);
  return `<article class="lex-word">
    <span class="lex-letter" aria-hidden="true">${initial}</span>
    <strong>${word}</strong>
    <button data-copy title="คัดลอกคำศัพท์" aria-label="คัดลอก ${word}">${lexIcon("copy")}</button>
    <button data-edit-spelling-entry="${id}" title="แก้ไข" aria-label="แก้ไข ${word}">${lexIcon("edit")}</button>
    <button data-delete-spelling-entry="${id}" class="lex-danger" title="ลบ" aria-label="ลบ ${word}">${lexIcon("trash")}</button>
    ${entry.meaning ? `<p class="lex-meaning">${escapeHTML(entry.meaning)}</p>` : ""}
  </article>`;
});
const collator = new Intl.Collator("th", { numeric: true, sensitivity: "variant" });
let words = [], letter = "";

function sortWords() {
  const order = $("#spelling-order").value;
  words.sort((a, b) => order === "newest" ? b.index - a.index :
    collator.compare(a.entry.correct, b.entry.correct) * (order === "reverse" ? -1 : 1));
  filterWords();
}

function filterWords() {
  const query = searchKey($("#spelling-search").value);
  const matches = words.filter(item => (!letter || item.initial === letter) &&
    (item.key.includes(query) || item.definition.includes(query)));
  $("#spelling-results-title").textContent = query ? "ผลการค้นหา" : letter ? "อักษร " + letter : "คำศัพท์ทั้งหมด";
  $("#spelling-results-count").textContent = matches.length + " คำ";
  dictionary.show(matches, words.length
    ? `<div class="lex-empty">${lexIcon("search")}<strong>ไม่พบคำศัพท์</strong><button class="lex-action" data-clear>ล้างตัวกรอง</button></div>`
    : `<div class="lex-empty">${lexIcon("check")}<strong>ยังไม่มีคำศัพท์</strong><span>เริ่มจากชื่อที่มักสะกดผิดในเรื่องนี้</span><button class="lex-action" data-first>เพิ่มคำแรก</button></div>`);
}

function showWords() {
  const entries = data.spellingDictionary.entries;
  words = entries.map((entry, index) => ({
    entry, index, initial: wordInitial(entry.correct),
    key: searchKey(entry.correct), definition: searchKey(entry.meaning || ""),
  }));
  $("#spelling-dictionary-count").textContent = entries.length + " คำ";
  const letters = [...new Set(words.map(item => item.initial))].sort(collator.compare);
  if (!letters.includes(letter)) letter = "";
  initials.parentElement.hidden = !letters.length;
  initials.innerHTML = ["", ...letters].map(value =>
    `<button data-initial="${value}" aria-pressed="${letter === value}">${value || "ทั้งหมด"}</button>`
  ).join("");
  sortWords();
  updateArrows();
}

export function renderSpellingDictionary() {
  if (!data) return;
  resetSpellingDictionaryForm();
  letter = "";
  $("#spelling-search").value = "";
  showWords();
}

export function leaveDictionary() {
  words = [];
  dictionary.clear();
  resetSpellingDictionaryForm();
  batchDialog.close();
}

function resetSpellingDictionaryForm() {
  wordForm.reset();
  delete wordForm.dataset.entryId;
  $("#spelling-dictionary-form-status").textContent = "";
  $("#cancel-spelling-edit").hidden = true;
  $("#spelling-action").textContent = "เพิ่มคำศัพท์";
  $("#save-spelling-entry").innerHTML = lexIcon("plus") + "เพิ่มคำศัพท์";
}

initials.addEventListener("click", event => {
  const choice = event.target.closest("[data-initial]");
  if (!choice) return;
  letter = choice.dataset.initial;
  for (const button of choice.parentElement.children) button.setAttribute("aria-pressed", String(button === choice));
  filterWords();
});
$("#spelling-order").addEventListener("change", sortWords);
$("#spelling-search").addEventListener("input", filterWords);

export function getSpellingSegmenters() {
  if (typeof Intl === "undefined" || typeof Intl.Segmenter !== "function") return null;
  if (!spellingWordSegmenter) spellingWordSegmenter = new Intl.Segmenter("th", { granularity: "word" });
  if (!spellingGraphemeSegmenter)
    spellingGraphemeSegmenter = new Intl.Segmenter("th", { granularity: "grapheme" });
  return { words: spellingWordSegmenter, graphemes: spellingGraphemeSegmenter };
}

export function createSpellingDictionaryIndex(segmenters) {
  if (spellingDictionaryIndex && spellingDictionaryIndexNovelId === data?.id) return spellingDictionaryIndex;
  const byLength = new Map();
  const exactWords = new Set();
  const seen = new Set();
  for (const entry of data?.spellingDictionary.entries || []) {
    const word = entry.correct.trim().normalize("NFC");
    const key = word.toLocaleLowerCase("th");
    if (!word || seen.has(key)) continue;
    seen.add(key);
    exactWords.add(key);
    const units = [...segmenters.graphemes.segment(key)].map(part => part.segment);
    if (!units.length || units.length > 80) continue;
    const candidates = byLength.get(units.length) || [];
    candidates.push({ word, key, units });
    byLength.set(units.length, candidates);
  }
  spellingDictionaryIndex = { byLength, exactWords };
  spellingDictionaryIndexNovelId = data?.id || null;
  return spellingDictionaryIndex;
}

function spellingEditDistance(left, right, limit) {
  if (Math.abs(left.length - right.length) > limit) return limit + 1;
  let previousPrevious = null;
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let row = 1; row <= left.length; row++) {
    const current = Array(right.length + 1).fill(limit + 1);
    current[0] = row;
    const firstColumn = Math.max(1, row - limit);
    const lastColumn = Math.min(right.length, row + limit);
    for (let column = firstColumn; column <= lastColumn; column++) {
      current[column] = Math.min(
        previous[column] + 1,
        current[column - 1] + 1,
        previous[column - 1] + (left[row - 1] === right[column - 1] ? 0 : 1)
      );
      if (
        previousPrevious &&
        row > 1 &&
        column > 1 &&
        left[row - 1] === right[column - 2] &&
        left[row - 2] === right[column - 1]
      ) {
        current[column] = Math.min(current[column], previousPrevious[column - 2] + 1);
      }
    }
    previousPrevious = previous;
    previous = current;
  }
  return previous[right.length];
}

function findSpellingSuggestions(token, segmenters, index) {
  const normalized = token.normalize("NFC").toLocaleLowerCase("th");
  const units = [...segmenters.graphemes.segment(normalized)].map(part => part.segment);
  if (units.length < 2 || units.length > 80) return null;
  const maxPossibleDistance = 2;
  let bestDistance = maxPossibleDistance + 1;
  let suggestions = [];
  if ((index.byLength.get(units.length) || []).some(candidate => candidate.key === normalized)) return null;
  for (
    let length = Math.max(1, units.length - maxPossibleDistance);
    length <= Math.min(80, units.length + maxPossibleDistance);
    length++
  ) {
    for (const candidate of index.byLength.get(length) || []) {
      const maxDistance = Math.max(units.length, candidate.units.length) >= 4 ? 2 : 1;
      const distance = spellingEditDistance(units, candidate.units, maxDistance);
      if (distance > maxDistance) continue;
      if (distance < bestDistance) {
        bestDistance = distance;
        suggestions = [candidate.word];
      } else if (distance === bestDistance && !suggestions.includes(candidate.word) && suggestions.length < 3) {
        suggestions.push(candidate.word);
      }
    }
  }
  return suggestions.length ? { suggestions, distance: bestDistance } : null;
}

export function findChapterSpellingTokenMatch(tokenBuffer, segmenters, index) {
  let combined = "";
  let best = null;
  let bestConsumedSegments = 1;
  for (let groupEnd = 0; groupEnd < tokenBuffer.length; groupEnd++) {
    const nextPart = tokenBuffer[groupEnd];
    if (!nextPart.isWordLike || nextPart.segment.length > 160) break;
    if (groupEnd && nextPart.index !== tokenBuffer[groupEnd - 1].index + tokenBuffer[groupEnd - 1].segment.length)
      break;
    combined += nextPart.segment;
    if (combined.length > 160) break;
    if (index.exactWords.has(combined.normalize("NFC").toLocaleLowerCase("th"))) {
      return { best: null, consumedSegments: groupEnd + 1 };
    }
    let suffix = "";
    let containsExactSuffix = false;
    for (let suffixStart = groupEnd; suffixStart > 0; suffixStart--) {
      suffix = tokenBuffer[suffixStart].segment + suffix;
      if (index.exactWords.has(suffix.normalize("NFC").toLocaleLowerCase("th"))) {
        containsExactSuffix = true;
        break;
      }
    }
    if (containsExactSuffix) break;
    const found = findSpellingSuggestions(combined, segmenters, index);
    if (
      found &&
      (!best ||
        found.distance < best.distance ||
        (found.distance === best.distance && combined.length > best.word.length))
    ) {
      best = { word: combined, index: tokenBuffer[0].index, ...found };
      bestConsumedSegments = groupEnd + 1;
    }
  }
  return { best, consumedSegments: best ? bestConsumedSegments : 1 };
}

function storeWords() {
  spellingDictionaryIndex = spellingDictionaryIndexNovelId = null;
  save();
  showWords();
}

function addWords(values) {
  for (const { correct, meaning } of values) {
    data.spellingDictionary.entries.push({ id: "spelling-" + crypto.randomUUID(), correct, meaning });
  }
}

function resetFilter() {
  letter = "";
  $("#spelling-search").value = "";
  initials.scrollLeft = 0;
}

wordForm.addEventListener("submit", event => {
  event.preventDefault();
  if (!data) return;
  const correct = $("#spelling-correct-word").value.trim().normalize("NFC");
  const status = $("#spelling-dictionary-form-status");
  if (!correct || correct.length > 80) {
    status.textContent = "กรอกคำที่สะกดถูกต้องไม่เกิน 80 ตัวอักษร";
    return;
  }
  const editingId = wordForm.dataset.entryId;
  const normalized = searchKey(correct);
  if (words.some(({ entry, key }) => entry.id !== editingId && key === normalized)) {
    status.textContent = "คำนี้อยู่ในคลังแล้ว";
    return;
  }
  const existing = data.spellingDictionary.entries.find(entry => entry.id === editingId);
  const meaning = $("#spelling-meaning").value.trim();
  if (existing) Object.assign(existing, { correct, meaning });
  else addWords([{ correct, meaning }]);
  resetSpellingDictionaryForm();
  resetFilter();
  storeWords();
  notifyLibrary("#vocabulary", existing ? "แก้ไขคำศัพท์แล้ว" : "เพิ่มคำศัพท์แล้ว");
  if (!existing) $("#spelling-correct-word").focus();
});

$("#cancel-spelling-edit").addEventListener("click", resetSpellingDictionaryForm);
$("#spelling-dictionary-list").addEventListener("click", event => {
  const button = event.target.closest("button");
  if (!button || !data) return;
  if (button.hasAttribute("data-copy")) return copyEntry(button, button.parentElement.querySelector("strong"), "#vocabulary");
  if (button.hasAttribute("data-first")) return $("#spelling-correct-word").focus();
  if (button.hasAttribute("data-clear")) {
    resetFilter();
    showWords();
    return;
  }
  const { editSpellingEntry, deleteSpellingEntry } = button.dataset;
  const entry = data.spellingDictionary.entries.find(item => item.id === (editSpellingEntry || deleteSpellingEntry));
  if (!entry) return;
  if (editSpellingEntry) {
    wordForm.dataset.entryId = entry.id;
    $("#spelling-correct-word").value = entry.correct;
    $("#spelling-meaning").value = entry.meaning || "";
    $("#spelling-dictionary-form-status").textContent = "";
    $("#cancel-spelling-edit").hidden = false;
    $("#spelling-action").textContent = "แก้ไขคำศัพท์";
    $("#save-spelling-entry").textContent = "บันทึก";
    $("#spelling-correct-word").focus();
    $("#spelling-correct-word").select();
    return;
  }
  requestDeleteConfirmation(
    `ลบ “${entry.correct}” ออกจากคลังคำศัพท์หรือไม่?`,
    () => {
      if (!data?.spellingDictionary.entries.includes(entry)) return;
      data.spellingDictionary.entries = data.spellingDictionary.entries.filter(item => item !== entry);
      if (wordForm.dataset.entryId === entry.id) resetSpellingDictionaryForm();
      storeWords();
    },
    "ลบคำศัพท์?",
    "ลบคำศัพท์"
  );
});

const batchDialog = $("#spelling-batch-dialog");
function previewBatch() {
  const batch = collectWords($("#spelling-batch").value, data.spellingDictionary.entries);
  const parts = [`เพิ่มได้ ${batch.words.length} คำ`];
  if (batch.repeated) parts.push(`ข้ามคำซ้ำ ${batch.repeated} คำ`);
  if (batch.tooLong) parts.push(`ข้ามคำยาวเกิน 80 ตัวอักษร ${batch.tooLong} คำ`);
  $("#spelling-batch-status").textContent = parts.join(" · ");
  $("#save-batch").disabled = !batch.words.length;
  return batch.words;
}
$("#add-words").addEventListener("click", () => {
  $("#spelling-batch-form").reset();
  previewBatch();
  batchDialog.showModal();
  $("#spelling-batch").focus();
});
batchDialog.querySelectorAll("[data-close-batch]").forEach(button => button.onclick = () => batchDialog.close());
$("#spelling-batch").addEventListener("input", previewBatch);
$("#spelling-batch-form").addEventListener("submit", event => {
  event.preventDefault();
  if (!data) return;
  const incoming = previewBatch();
  if (!incoming.length) return;
  addWords(incoming);
  resetFilter();
  storeWords();
  batchDialog.close();
  notifyLibrary("#vocabulary", `เพิ่ม ${incoming.length} คำแล้ว`);
});
