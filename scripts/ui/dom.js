export const $ = selector => document.querySelector(selector);
export const escapeHTML = value =>
  String(value ?? "").replace(
    /[&<>"']/g,
    char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]
  );

// Keep every interface arrow on the same SVG shape and motion standard.
export function arrowIcon(direction = "down") {
  const directionClass = {
    down: "",
    up: " ui-arrow-icon--up",
    left: " ui-arrow-icon--left",
    right: " ui-arrow-icon--right",
    "up-right": " ui-arrow-icon--up-right",
    "up-left": " ui-arrow-icon--up-left",
    "down-right": " ui-arrow-icon--down-right",
    "down-left": " ui-arrow-icon--down-left",
  }[direction];
  if (directionClass === undefined) throw new RangeError(`Unknown arrow direction: ${direction}`);
  return `<svg class="ui-arrow-icon${directionClass}" viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 6 4.5 4 4.5-4"></path></svg>`;
}

export function localDateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
