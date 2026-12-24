import { arrowIcon } from "../ui/dom.js";
import { icon } from "./treatment-art.js";

const symbols = {
  orbit: "M2 12h3m4 0h6m4 0h3M5 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0m10 0a2 2 0 1 0 4 0 2 2 0 1 0-4 0M7 6V4m10 14v2",
  calendar: "M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2M7 3v4m10-4v4M3 10h18M8 14h2m3 0h2m-7 3h2",
  cast: "M11 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0M1 20v-1a6.5 5 0 0 1 13 0v1m1-15a3.5 3.5 0 0 1 0 7m2 2a6 5 0 0 1 5 5v1",
  layers: "m2 8 10-5 10 5-10 5zM2 12l10 5 10-5M2 16l10 5 10-5",
};

export function timeIcon(name) {
  if (name === "left" || name === "right") return arrowIcon(name);
  if (!symbols[name]) return icon(name);
  return `<svg class="story-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${symbols[name]}"/></svg>`;
}

export const dial = `<svg class="chronicle-art tool-friend" viewBox="0 0 220 144" aria-hidden="true" focusable="false"><use href="#theme-scene"/></svg>`;
