// Small inline illustrations inherit the current workspace palette.
const paths = {
  pen: "M14.5 5.5l4 4M4 20l4.5-1L20 7.5a2.8 2.8 0 0 0-4-4L4.5 15z",
  book: "M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5Q17 3 12 6v14",
  list: "M8 6h13M8 12h13M8 18h13M3 6h.5M3 12h.5M3 18h.5",
  plus: "M5 12h14M12 5v14",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6",
  time: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2",
  link: "M9.5 14.5l5-5m-4-3L12 5a5 5 0 1 1 7 7l-1.5 1.5m-4 4L12 19a5 5 0 0 1-7-7l1.5-1.5",
  notes: "M5 3h14a1 1 0 0 1 1 1v11l-6 6H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM14 21v-6h6M8 8h8M8 12h4",
  more: "M5 12h.1M12 12h.1M19 12h.1",
  trash: "M3 6h18M6 6l1 15h10l1-15M9 6V3h6v3m-5 4v7m4-7v7",
  close: "M6 6l12 12M6 18 18 6",
  feather: "M3 21 15 9m-2 8H7V11l6-6a5 5 0 0 1 7 7l-2 2h-4l2 1z",
};
export function icon(name) {
  return `<svg class="story-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="${name === "more" ? 4 : 1.8}" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
}

export const landscape = `<svg class="story-landscape tool-friend" viewBox="0 0 220 144" aria-hidden="true" focusable="false"><use href="#theme-scene"/></svg>`;
