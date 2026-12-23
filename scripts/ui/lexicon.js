import { $ } from "./dom.js";

const paths = {
  plus: "M5 12h14M12 5v14",
  stack: "M5 7h16v14H5zM2 16V3h14M9 14h8m-4-4v8",
  check: "M3 5q5-2 9 1 4-3 9-1v14q-5-2-9 1-4-3-9-1zM12 6v14",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6",
  folder: "M3 5h6l2 2h10v13H3zM3 10h18",
  folderPlus: "M3 5h6l2 2h10v13H3zM9 13h6m-3-3v6",
  grid: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  list: "M4 5h1m4 0h11M4 12h1m4 0h11M4 19h1m4 0h11",
  edit: "m4 15 12-12 5 5L9 20l-6 1zM13 6l5 5",
  trash: "M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7",
  copy: "M8 8h12v13H8zM4 16V3h11",
  done: "m4 12 5 5L20 6",
};

export function lexIcon(name) {
  return `<svg class="lex-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
}

document.querySelectorAll("[data-lex-icon]").forEach(el => {
  el.outerHTML = lexIcon(el.dataset.lexIcon);
});

const timers = new WeakMap();
export function notifyLibrary(page, message) {
  const notice = $(page + " .lex-notice");
  clearTimeout(timers.get(notice));
  notice.textContent = message;
  timers.set(notice, setTimeout(() => { notice.textContent = ""; }, 2300));
}

export async function copyEntry(button, field, page) {
  const text = field.value ?? field.textContent;
  try {
    await navigator.clipboard.writeText(text);
    if (!button.isConnected) return;
    button.innerHTML = lexIcon("done");
    notifyLibrary(page, "คัดลอกแล้ว");
    clearTimeout(timers.get(button));
    timers.set(button, setTimeout(() => { button.innerHTML = lexIcon("copy"); }, 1400));
  } catch {
    if (!button.isConnected) return;
    if (field.select) field.select();
    else window.getSelection()?.selectAllChildren(field);
    notifyLibrary(page, "เลือกข้อความไว้แล้ว ใช้คำสั่งคัดลอกของอุปกรณ์ได้เลย");
  }
}

// Keep the initial DOM small. Use the button directly with a keyboard or older browser.
export function pagedList(list, more, rowHTML) {
  let rows = [], offset = 0;
  const root = list.closest(".lex-results");
  const observer = typeof IntersectionObserver === "function"
    ? new IntersectionObserver(items => {
        if (items.some(item => item.isIntersecting) && !more.hidden) append();
      }, { root, rootMargin: "220px" })
    : null;
  function append() {
    const batch = rows.slice(offset, offset + 40);
    offset += batch.length;
    list.insertAdjacentHTML("beforeend", batch.map(rowHTML).join(""));
    more.hidden = offset >= rows.length;
  }
  more.addEventListener("click", append);
  return {
    show(items, empty) {
      observer?.disconnect();
      rows = items;
      offset = 0;
      list.innerHTML = rows.length ? "" : empty;
      root.scrollTop = 0;
      append();
      if (!more.hidden) observer?.observe(more);
    },
    clear() {
      observer?.disconnect();
      rows = [];
      more.hidden = true;
      list.replaceChildren();
    },
  };
}
