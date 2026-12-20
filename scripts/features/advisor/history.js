export const HISTORY_PAGE_SIZE = 24;
const shortDate = new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short" });

function timeLabel(timestamp) {
  if (!timestamp) return "ยังไม่มีข้อความ";
  const age = Math.max(0, Date.now() - timestamp);
  if (age < 60_000) return "เมื่อสักครู่";
  if (age < 3_600_000) return `${Math.floor(age / 60_000)} นาทีที่แล้ว`;
  if (age < 86_400_000) return `${Math.floor(age / 3_600_000)} ชั่วโมงที่แล้ว`;
  return shortDate.format(new Date(timestamp));
}

function matchingChats(chats, query) {
  // Thai text has no case. Avoid making another copy of each long reply
  // when the search doesn't contain any characters with case variants.
  const fold = query.toUpperCase() !== query;
  const matches = text => text.includes(query) || (fold && text.toLowerCase().includes(query));
  const results = query
    ? chats.filter(chat => matches(chat.title) || chat.messages.some(message => matches(message.content)))
    : chats.slice();
  return results.sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updatedAt - a.updatedAt);
}

function makeButton(className, text) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  if (text) button.textContent = text;
  return button;
}

// Buttons are handled by the shared delegated listener. No row needs to
// retain a reference to the conversation, project, or message contents.
function makeRow(prefix, id) {
  const item = document.createElement("div");
  item.setAttribute("role", "listitem");
  const open = makeButton(prefix + "-open");
  open.dataset.assistantChatOpen = id;
  const title = document.createElement("strong");
  const meta = document.createElement("span");
  open.append(title, meta);
  const more = makeButton("advisor-more", "•••");
  more.setAttribute("aria-expanded", "false");
  more.dataset.assistantChatMenu = id;
  item.append(open, more);
  return { item, open, title, meta, more };
}

function updateRow(row, prefix, chat, active, busy) {
  const { item, open, title, meta, more } = row;
  item.className = prefix + "-item" + (active ? " active" : "");
  open.setAttribute("aria-current", String(active));
  open.disabled = more.disabled = busy;
  if (row.label !== chat.title || row.pinned !== chat.pinned) {
    row.label = chat.title;
    row.pinned = chat.pinned;
    title.textContent = chat.title || "แชทใหม่";
    if (chat.pinned) {
      const pin = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      pin.setAttribute("viewBox", "0 0 24 24");
      pin.setAttribute("aria-label", "ปักหมุดแล้ว");
      pin.setAttribute("role", "img");
      pin.innerHTML = '<path d="M8 3h8l-1 8 4 4v1H5v-1l4-4zM12 16v6"/>';
      title.prepend(pin);
    }
    more.title = "ตัวเลือกแชท " + title.textContent;
    more.setAttribute("aria-label", more.title);
  }
  const latest = chat.messages.at(-1)?.content.slice(0, 160);
  const summary = timeLabel(chat.updatedAt) + (latest ? " · " + latest : "");
  if (summary !== meta.textContent) meta.textContent = summary;
}

function makePager() {
  const item = document.createElement("div");
  item.className = "assistant-history-pager";
  item.setAttribute("role", "listitem");
  const previous = makeButton("button", "ก่อนหน้า");
  const next = makeButton("button", "ถัดไป");
  const label = document.createElement("span");
  label.setAttribute("aria-live", "polite");
  item.append(previous, label, next);
  return { item, previous, next, label };
}

export function createHistoryList(target, mini = false) {
  const prefix = mini ? "assistant-mini-history" : "assistant-history";
  let page = 0;
  let query = "";
  let rows = new Map();
  let pager;
  let empty;
  return {
    reset() {
      target.replaceChildren();
      rows.clear();
      query = "";
      page = 0;
    },
    render(state, filter, busy, requestedPage) {
      const search = filter.trim().toLowerCase();
      const results = matchingChats(state.chats, search);
      const pages = Math.ceil(results.length / HISTORY_PAGE_SIZE);
      const desiredPage = search === query ? requestedPage ?? page : 0;
      const previousPage = page;
      page = Math.max(0, Math.min(desiredPage, pages - 1));
      const start = page * HISTORY_PAGE_SIZE;
      const visible = results.slice(start, start + HISTORY_PAGE_SIZE);
      const nextRows = new Map();
      const items = [];
      if (!visible.length) {
        empty ??= document.createElement("p");
        empty.className = prefix + "-empty";
        empty.textContent = mini
          ? "ยังไม่มีประวัติแชท เริ่มแชทใหม่เพื่อคุยกันได้เลย"
          : search ? "ไม่พบแชทที่ตรงกับคำค้น" : "ยังไม่มีประวัติแชท เริ่มบทสนทนาใหม่ได้เลย";
        items.push(empty);
      }
      for (const chat of visible) {
        const row = rows.get(chat.id) || makeRow(prefix, chat.id);
        updateRow(row, prefix, chat, chat.id === state.activeChatId, busy);
        nextRows.set(chat.id, row);
        items.push(row.item);
      }
      rows = nextRows;
      if (pages > 1) {
        pager ??= makePager();
        pager.previous.disabled = page === 0;
        pager.next.disabled = page === pages - 1;
        pager.previous.dataset.assistantHistoryPage = String(page - 1);
        pager.next.dataset.assistantHistoryPage = String(page + 1);
        pager.label.textContent = `${page + 1} / ${pages}`;
        items.push(pager.item);
      }
      // Reuse matching rows and leave focused buttons in place.
      for (const [index, item] of items.entries()) {
        const current = target.children[index];
        if (current !== item) target.insertBefore(item, current || null);
      }
      while (target.children.length > items.length) target.lastChild.remove();
      if (previousPage !== page || query !== search) target.scrollTop = 0;
      if (requestedPage !== undefined) target.querySelector("[data-assistant-chat-open]")?.focus({ preventScroll: true });
      query = search;
    },
  };
}
