import { data } from "../app/session.js";
import { sectionSaver } from "../data/save.js";
import { requestDeleteConfirmation } from "../ui/dialogs.js";
import { $, escapeHTML } from "../ui/dom.js";

const save = sectionSaver("vocabulary");

let spellingDictionaryIndex = null;
let spellingDictionaryIndexNovelId = null;
let spellingWordSegmenter = null;
let spellingGraphemeSegmenter = null;

export function renderSpellingDictionary() {
  if (!data) return;
  resetSpellingDictionaryForm();
  const entries = data.spellingDictionary.entries;
  $("#spelling-dictionary-count").textContent = `${entries.length} คำ`;
  $("#spelling-dictionary-list").innerHTML = entries.length
    ? entries
        .map(
          entry => `
        <article class="spelling-dictionary-entry">
          <div class="spelling-dictionary-entry-copy"><div class="spelling-dictionary-correct">${escapeHTML(entry.correct)}</div></div>
          <div class="spelling-dictionary-actions"><button type="button" class="button" data-edit-spelling-entry="${escapeHTML(entry.id)}">แก้ไข</button><button type="button" class="button delete-button" data-delete-spelling-entry="${escapeHTML(entry.id)}">ลบ</button></div>
        </article>`
        )
        .join("")
    : `<div class="spelling-dictionary-empty">ยังไม่มีคำศัพท์ เพิ่มคำสะกดถูกต้องเพื่อเริ่มตรวจในต้นฉบับ</div>`;
}

function resetSpellingDictionaryForm() {
  const form = $("#spelling-dictionary-form");
  form.reset();
  delete form.dataset.entryId;
  $("#spelling-dictionary-form-status").textContent = "";
  $("#cancel-spelling-edit").hidden = true;
  $("#save-spelling-entry").textContent = "เพิ่มคำศัพท์";
}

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

$("#spelling-dictionary-form").addEventListener("submit", event => {
  event.preventDefault();
  if (!data) return;
  const form = event.currentTarget;
  const correct = $("#spelling-correct-word").value.trim();
  const status = $("#spelling-dictionary-form-status");
  if (!correct) {
    status.textContent = "กรอกคำที่สะกดถูกต้อง";
    return;
  }
  const editingId = form.dataset.entryId || "";
  const normalized = correct.normalize("NFC").toLocaleLowerCase("th");
  const duplicate = data.spellingDictionary.entries.find(
    entry => entry.id !== editingId && entry.correct.normalize("NFC").toLocaleLowerCase("th") === normalized
  );
  if (duplicate) {
    status.textContent = "คำนี้อยู่ในคลังแล้ว";
    return;
  }
  const existing = data.spellingDictionary.entries.find(entry => entry.id === editingId);
  if (existing) {
    existing.correct = correct;
  } else {
    data.spellingDictionary.entries.push({
      id: `spelling-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      correct,
    });
  }
  spellingDictionaryIndex = null;
  spellingDictionaryIndexNovelId = null;
  save();
  renderSpellingDictionary();
});

$("#cancel-spelling-edit").addEventListener("click", resetSpellingDictionaryForm);

$("#spelling-dictionary-list").addEventListener("click", event => {
  const edit = event.target.closest("[data-edit-spelling-entry]");
  if (edit) {
    const entry = data?.spellingDictionary.entries.find(item => item.id === edit.dataset.editSpellingEntry);
    if (!entry) return;
    const form = $("#spelling-dictionary-form");
    form.dataset.entryId = entry.id;
    $("#spelling-correct-word").value = entry.correct;
    $("#spelling-dictionary-form-status").textContent = "";
    $("#cancel-spelling-edit").hidden = false;
    $("#save-spelling-entry").textContent = "บันทึกการแก้ไข";
    $("#spelling-correct-word").focus();
    return;
  }
  const remove = event.target.closest("[data-delete-spelling-entry]");
  const entry = data?.spellingDictionary.entries.find(item => item.id === remove?.dataset.deleteSpellingEntry);
  if (!entry) return;
  requestDeleteConfirmation(
    `ลบ “${entry.correct}” ออกจากคลังคำศัพท์หรือไม่?`,
    () => {
      data.spellingDictionary.entries = data.spellingDictionary.entries.filter(item => item.id !== entry.id);
      spellingDictionaryIndex = null;
      spellingDictionaryIndexNovelId = null;
      save();
      renderSpellingDictionary();
    },
    "ลบคำศัพท์?",
    "ลบคำศัพท์"
  );
});
