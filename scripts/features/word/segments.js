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

// Segment unique long runs in the background. Browsers without module workers
// and small documents keep the same local segmentation and layout results.
export async function segmentWordRuns(texts, isCurrent) {
  const unique = [...new Set(texts.filter(text => text.length > 16))];
  const cache = new Map();
  if (typeof Worker !== "function" || unique.reduce((sum, text) => sum + text.length, 0) < 32768)
    return cache;
  let worker;
  let timer;
  try {
    worker = new Worker(new URL("./segment-worker.js", import.meta.url), { type: "module" });
    const results = await new Promise(resolve => {
      worker.onmessage = event => resolve(event.data);
      worker.onerror = event => {
        event.preventDefault();
        resolve(null);
      };
      worker.onmessageerror = () => resolve(null);
      timer = setInterval(() => {
        if (!isCurrent()) resolve(null);
      }, 100);
      worker.postMessage(unique);
    });
    if (results) unique.forEach((text, index) => cache.set(text, results[index]));
  } catch {
    // Fall back to the local implementation when module workers cannot start.
  } finally {
    clearInterval(timer);
    worker?.terminate();
  }
  if (!isCurrent()) throw new DOMException("Document changed", "AbortError");
  return cache;
}
