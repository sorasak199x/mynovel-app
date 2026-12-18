import { authenticatedUser, data, libraryStore, workspace } from "../../app/session.js";
import {
  makeAssistantChat,
  normalizeAssistantChatState,
  sanitizeAssistantMessages,
} from "../../data/chat-models.js";
import { firebaseSafeKey } from "../../data/keys.js";
import { ensureActiveProjectSections } from "../../data/projects.js";
import { save } from "../../data/save.js";
import { ASSISTANT_CHAT_KEY_PREFIX, PROJECT_SECTIONS } from "../../data/schema.js";
import { makeAssistantMemories } from "./context.js";
import { readAssistantApiResponse, readAssistantStream } from "./stream.js";
import { reportCloudError } from "../../ui/auth.js";
import { requestDeleteConfirmation } from "../../ui/dialogs.js";
import { $ } from "../../ui/dom.js";

let assistantChatProjectId = null;
let assistantChatMessages = [];
let assistantChatBusy = false;
let assistantRequestController = null;
let assistantRequestCancelled = false;
let assistantRenameChatId = null;
const ASSISTANT_MODEL_STORAGE_KEY = "fable-assistant-model-v1";
const ASSISTANT_MODEL_LABELS = {
  "gemini-3.8-flash": "Gemini 3.8 Flash",
  "gemini-3.5-flash-lite": "Gemini 3.5 Flash-Lite",
  "gemini-3.1-flash-lite": "Gemini 3.1 Flash-Lite",
};

let assistantSelectedModel = "gemini-3.8-flash";

function activeAssistantChat(projectId = data?.id) {
  const state = workspace.assistantChats?.[projectId];
  return state?.chats?.find(chat => chat.id === state.activeChatId) || null;
}

function persistAssistantChatState(projectId) {
  if (!projectId) return;
  const state = normalizeAssistantChatState(workspace.assistantChats?.[projectId]);
  workspace.assistantChats[projectId] = state;
  if (projectId === assistantChatProjectId) {
    assistantChatMessages = state.chats.find(chat => chat.id === state.activeChatId)?.messages || [];
  }
  if (!authenticatedUser) {
    try {
      localStorage.setItem(ASSISTANT_CHAT_KEY_PREFIX + projectId, JSON.stringify(state));
    } catch (error) {
      console.error(`Could not save assistant chats for ${projectId}:`, error);
      setAssistantStatus("บันทึกประวัติแชทในเครื่องไม่สำเร็จ");
    }
  }
  save();
}

function loadAssistantChat() {
  if (!data) return;
  if (assistantChatProjectId === data.id) return;
  assistantChatProjectId = data.id;
  try {
    const saved =
      workspace.assistantChats?.[data.id] ??
      (authenticatedUser ? [] : JSON.parse(localStorage.getItem(ASSISTANT_CHAT_KEY_PREFIX + data.id) || "[]"));
    const state = normalizeAssistantChatState(saved);
    if (!state.chats.length) {
      state.activeChatId = null;
    } else if (!state.chats.some(chat => chat.id === state.activeChatId)) {
      state.activeChatId = state.chats[state.chats.length - 1].id;
    }
    workspace.assistantChats[data.id] = state;
    assistantChatMessages = activeAssistantChat(data.id)?.messages || [];
  } catch (error) {
    console.error("Could not read saved assistant chat:", error);
    const state = { activeChatId: null, chats: [] };
    workspace.assistantChats[data.id] = state;
    assistantChatMessages = [];
  }
  renderAssistantChat();
}

function saveAssistantChat(projectId = assistantChatProjectId, chat = activeAssistantChat(projectId)) {
  if (!projectId || !chat) return;
  if (!workspace.assistantChats) workspace.assistantChats = {};
  const state = normalizeAssistantChatState(workspace.assistantChats[projectId]);
  const existing = state.chats.find(item => item.id === chat.id);
  if (existing) {
    existing.messages = sanitizeAssistantMessages(chat.messages);
    existing.title = chat.title;
    existing.updatedAt = Date.now();
  } else {
    state.chats.push({ ...chat, messages: sanitizeAssistantMessages(chat.messages), updatedAt: Date.now() });
  }
  state.activeChatId = chat.id;
  workspace.assistantChats[projectId] = state;
  if (projectId === assistantChatProjectId)
    assistantChatMessages = state.chats.find(item => item.id === chat.id)?.messages || [];
  persistAssistantChatState(projectId);
}

function assistantChatTimeLabel(timestamp) {
  if (!timestamp) return "ยังไม่มีข้อความ";
  const age = Math.max(0, Date.now() - timestamp);
  if (age < 60_000) return "เมื่อสักครู่";
  if (age < 3_600_000) return `${Math.floor(age / 60_000)} นาทีที่แล้ว`;
  if (age < 86_400_000) return `${Math.floor(age / 3_600_000)} ชั่วโมงที่แล้ว`;
  return new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short" }).format(new Date(timestamp));
}

const advisorCompact = window.matchMedia("(max-width: 900px)");
const advisorHistory = $("#advisor-history-toggle");

function showAdvisorHistory(open) {
  const visible = open && advisorCompact.matches;
  $("#assistant").classList.toggle("history-visible", visible);
  advisorHistory.setAttribute("aria-expanded", String(visible));
  if (visible) $("#advisor-back").focus({ preventScroll: true });
}

advisorHistory.addEventListener("click", () => showAdvisorHistory(true));

$("#advisor-back").addEventListener("click", () => {
  showAdvisorHistory(false);
  advisorHistory.focus({ preventScroll: true });
});

advisorCompact.addEventListener("change", () => showAdvisorHistory(false));

document.addEventListener("keydown", event => {
  if (event.key !== "Escape" || document.querySelector("dialog[open]")) return;
  if (advisorTrigger) {
    event.preventDefault();
    closeAdvisorMenu(true);
    return;
  }
  if ($("#assistant").matches(".active.history-visible")) $("#advisor-back").click();
  else if (!$("#assistant-panel").hidden) $("#assistant-close").click();
});

function sizeAdvisorViewport() {
  const viewport = window.visualViewport;
  const root = document.documentElement;
  const height = viewport?.height || window.innerHeight;
  root.style.setProperty("--advisor-height", height + "px");
  root.style.setProperty("--advisor-top", (viewport?.offsetTop || 0) + "px");
  root.classList.toggle("advisor-short", height < 490);
}

window.visualViewport?.addEventListener("resize", sizeAdvisorViewport);

window.visualViewport?.addEventListener("scroll", sizeAdvisorViewport);

window.addEventListener("resize", sizeAdvisorViewport);

sizeAdvisorViewport();

function followingReply(log) {
  return log.scrollHeight - log.clientHeight - log.scrollTop < 44;
}

for (const button of document.querySelectorAll(".advisor-latest")) {
  const log = document.getElementById(button.dataset.log);
  const sync = () => {
    button.hidden = !log.clientHeight || followingReply(log) || !log.querySelector(".assistant-message");
  };
  log.addEventListener("scroll", sync, { passive: true });
  new ResizeObserver(sync).observe(log);
  button.addEventListener("click", () => {
    log.scrollTop = log.scrollHeight;
    sync();
  });
}

function copyReplyButton(bubble) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "advisor-copy";
  button.textContent = "คัดลอก";
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(bubble.textContent);
      button.textContent = "คัดลอกแล้ว";
    } catch {
      const range = document.createRange();
      range.selectNodeContents(bubble);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      button.textContent = "เลือกข้อความแล้ว";
    }
    setTimeout(() => (button.textContent = "คัดลอก"), 1800);
  });
  return button;
}

const advisorMenu = document.createElement("div");

advisorMenu.className = "advisor-menu";

advisorMenu.id = "advisor-actions";

advisorMenu.hidden = true;

advisorMenu.setAttribute("role", "group");

let advisorTrigger = null;

function closeAdvisorMenu(restoreFocus = false) {
  if (!advisorTrigger) return;
  const trigger = advisorTrigger;
  advisorTrigger = null;
  trigger.setAttribute("aria-expanded", "false");
  advisorMenu.hidden = true;
  advisorMenu.replaceChildren();
  if (restoreFocus) trigger.focus({ preventScroll: true });
}

function advisorOptions(label, actions) {
  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "advisor-more";
  trigger.setAttribute("aria-label", label);
  trigger.setAttribute("aria-expanded", "false");
  trigger.title = label;
  trigger.textContent = "•••";
  trigger.disabled = assistantChatBusy;
  trigger.addEventListener("click", () => {
    const wasOpen = advisorTrigger === trigger;
    closeAdvisorMenu();
    if (wasOpen || assistantChatBusy) return;
    advisorTrigger = trigger;
    trigger.setAttribute("aria-expanded", "true");
    advisorMenu.setAttribute("aria-label", label);
    for (const [text, action, danger] of actions) {
      const item = document.createElement("button");
      item.type = "button";
      item.textContent = text;
      if (danger) item.className = "advisor-danger";
      item.addEventListener("click", () => {
        closeAdvisorMenu(true);
        action();
      });
      advisorMenu.append(item);
    }
    trigger.closest("#assistant-widget,#assistant").append(advisorMenu);
    advisorMenu.hidden = false;
    const rect = trigger.getBoundingClientRect(),
      viewport = window.visualViewport;
    const top = (viewport?.offsetTop || 0) + 8,
      left = (viewport?.offsetLeft || 0) + 8;
    const bottom = top + (viewport?.height || innerHeight) - 16;
    const right = left + (viewport?.width || innerWidth) - 16;
    const y =
      rect.bottom + 6 + advisorMenu.offsetHeight <= bottom
        ? rect.bottom + 6
        : rect.top - advisorMenu.offsetHeight - 6;
    advisorMenu.style.left = Math.max(left, Math.min(rect.right, right) - advisorMenu.offsetWidth) + "px";
    advisorMenu.style.top = Math.max(top, y) + "px";
    advisorMenu.firstElementChild.focus({ preventScroll: true });
  });
  return trigger;
}

document.addEventListener("pointerdown", event => {
  if (advisorTrigger && !advisorTrigger.contains(event.target) && !advisorMenu.contains(event.target))
    closeAdvisorMenu();
});

document.addEventListener("focusin", event => {
  if (advisorTrigger && event.target !== advisorTrigger && !advisorMenu.contains(event.target)) closeAdvisorMenu();
});

document.addEventListener(
  "scroll",
  event => {
    if (advisorTrigger && !advisorMenu.contains(event.target)) closeAdvisorMenu();
  },
  true
);

window.addEventListener("resize", () => closeAdvisorMenu());

function deleteAdvisorMessage(projectId, chatId, message, index) {
  if (assistantChatBusy || data?.id !== projectId) return;
  const author = message.role === "user" ? "ข้อความของคุณ" : "คำตอบของที่ปรึกษา";
  requestDeleteConfirmation(
    "ลบ" + author + "ออกจากการสนทนานี้ทั้งในแชทหลักและมินิแชทหรือไม่?",
    () => {
      const chat = activeAssistantChat(projectId);
      if (assistantChatBusy || data?.id !== projectId || chat?.id !== chatId || chat.messages[index] !== message) {
        setAssistantStatus("บทสนทนาเปลี่ยนไป กรุณาเลือกข้อความอีกครั้ง");
        return;
      }
      chat.messages.splice(index, 1);
      saveAssistantChat(projectId, chat);
      renderAssistantChat();
      setAssistantStatus("ลบข้อความแล้ว");
    },
    "ลบข้อความนี้?",
    "ลบข้อความ"
  );
}

function toggleAssistantPin(projectId, chatId) {
  if (assistantChatBusy || !projectId || projectId !== data?.id) return;
  const chat = workspace.assistantChats?.[projectId]?.chats?.find(item => item.id === chatId);
  if (!chat) return;
  chat.pinned = chat.pinned !== true;
  persistAssistantChatState(projectId);
  renderAssistantHistory();
}

function renderAssistantHistory(state = normalizeAssistantChatState(workspace.assistantChats?.[data?.id])) {
  closeAdvisorMenu();
  const list = $("#assistant-chat-history");
  const search = $("#assistant-chat-search");
  const query = search?.value.trim().toLocaleLowerCase() || "";
  const projectId = data?.id;
  const chats = [...state.chats].sort(
    (a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updatedAt - a.updatedAt
  );
  if ($("#assistant-chat-count")) $("#assistant-chat-count").textContent = `${chats.length} แชท`;
  if ($("#assistant-widget-chat-count")) $("#assistant-widget-chat-count").textContent = String(chats.length);
  const renderList = (target, visibleChats, mini = false) => {
    if (!target) return;
    target.replaceChildren();
    if (!visibleChats.length) {
      const empty = document.createElement("p");
      empty.className = mini ? "assistant-mini-history-empty" : "assistant-history-empty";
      empty.textContent = mini
        ? "ยังไม่มีประวัติแชท เริ่มแชทใหม่เพื่อคุยกันได้เลย"
        : query
          ? "ไม่พบแชทที่ตรงกับคำค้น"
          : "ยังไม่มีประวัติแชท เริ่มบทสนทนาใหม่ได้เลย";
      target.append(empty);
      return;
    }
    visibleChats.forEach(chat => {
      const latestMessage = chat.messages[chat.messages.length - 1]?.content;
      const item = document.createElement("div");
      const prefix = mini ? "assistant-mini-history" : "assistant-history";
      item.className = prefix + "-item" + (chat.id === state.activeChatId ? " active" : "");
      item.setAttribute("role", "listitem");
      const open = document.createElement("button");
      open.type = "button";
      open.className = prefix + "-open";
      open.dataset.assistantChatOpen = chat.id;
      open.setAttribute("aria-current", String(chat.id === state.activeChatId));
      const title = document.createElement("strong");
      title.textContent = chat.title || "แชทใหม่";
      if (chat.pinned) {
        const pin = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        pin.setAttribute("viewBox", "0 0 24 24");
        pin.setAttribute("aria-label", "ปักหมุดแล้ว");
        pin.setAttribute("role", "img");
        pin.innerHTML = '<path d="M8 3h8l-1 8 4 4v1H5v-1l4-4zM12 16v6"/>';
        title.prepend(pin);
      }
      const meta = document.createElement("span");
      meta.textContent = latestMessage
        ? `${assistantChatTimeLabel(chat.updatedAt)} · ${latestMessage}`
        : assistantChatTimeLabel(chat.updatedAt);
      open.append(title, meta);
      const more = advisorOptions("ตัวเลือกแชท " + title.textContent, [
        ["เปลี่ยนชื่อแชท", () => openAssistantRename(chat.id)],
        [chat.pinned ? "เลิกปักหมุด" : "ปักหมุดแชท", () => toggleAssistantPin(projectId, chat.id)],
        ["ลบแชท", () => deleteAssistantConversation(chat.id), true],
      ]);
      item.append(open, more);
      target.append(item);
    });
  };
  if (list) {
    const visibleChats = chats.filter(chat => {
      return (
        !query ||
        chat.title.toLocaleLowerCase().includes(query) ||
        chat.messages.some(message => message.content.toLocaleLowerCase().includes(query))
      );
    });
    renderList(list, visibleChats);
  }
  renderList($("#assistant-widget-history-list"), chats, true);
}

function setAssistantWidgetView(view) {
  const showingChat = view === "chat";
  $("#assistant-widget-history").hidden = showingChat;
  $("#assistant-widget-chat").hidden = false;
  $("#assistant-widget-back").hidden = !showingChat;
  $("#assistant-widget-chat").classList.toggle("history-chat", !showingChat);
  if (showingChat) {
    const log = $("#assistant-widget-messages");
    log.scrollTop = log.scrollHeight;
  }
  const state = normalizeAssistantChatState(workspace.assistantChats?.[data?.id]);
  const activeChat = state.chats.find(chat => chat.id === state.activeChatId);
  $("#assistant-widget-title").textContent = showingChat ? activeChat?.title || "แชทใหม่" : "ปรึกษานิยาย";
}

function openAssistantWidgetChat(chatId) {
  selectAssistantChat(chatId);
  setAssistantWidgetView("chat");
  if (!advisorCompact.matches) $("#assistant-widget-input").focus({ preventScroll: true });
}

function renderAssistantChat() {
  const state = normalizeAssistantChatState(workspace.assistantChats?.[data?.id]);
  const projectLabel = $("#assistant-chat-project-label");
  if (projectLabel)
    projectLabel.textContent = data?.title ? `อ้างอิงข้อมูลจาก ${data.title}` : "อ้างอิงข้อมูลจากนิยายที่เปิดอยู่";
  const activeChat = state.chats.find(chat => chat.id === state.activeChatId);
  const activeTitle = $("#assistant-active-chat-title");
  if (activeTitle) activeTitle.textContent = activeChat?.title || "แชทใหม่";
  if ($("#assistant-widget-title") && $("#assistant-widget-history").hidden)
    $("#assistant-widget-title").textContent = activeChat?.title || "แชทใหม่";
  renderAssistantHistory(state);
  document.querySelectorAll("[data-assistant-chat-action]").forEach(button => {
    button.disabled = assistantChatBusy;
  });
  document.querySelectorAll("#assistant-page-messages,#assistant-widget-messages").forEach(container => {
    const key = JSON.stringify([data?.id, state.activeChatId]);
    const preserve =
      container.dataset.conversation === key &&
      container.clientHeight > 0 &&
      !followingReply(container) &&
      container.querySelector(".assistant-message");
    const position = container.scrollTop;
    container.dataset.conversation = key;
    container.replaceChildren();
    if (!assistantChatMessages.length) {
      if (container.id === "assistant-page-messages") {
        const welcome = document.createElement("div");
        welcome.className = "assistant-empty-state";
        const mark = document.createElement("div");
        mark.className = "assistant-empty-mark";
        mark.textContent = "✦";
        const title = document.createElement("h2");
        title.textContent = "วันนี้อยากเขียนเรื่องไหนต่อ?";
        const description = document.createElement("p");
        description.textContent = "เลือกคำถามเริ่มต้นหรือพิมพ์ฉากที่กำลังเขียนอยู่";
        const prompts = document.createElement("div");
        prompts.className = "assistant-prompt-grid";
        [
          ["พล็อต", "ช่วยหาจุดที่เหตุการณ์ในเรื่องขัดกัน"],
          ["ตัวละคร", "ช่วยวิเคราะห์แรงจูงใจของตัวละครหลัก"],
          ["ฉาก", "ช่วยคิดทางไปต่อให้ฉากนี้ 3 แบบ"],
        ].forEach(([icon, text]) => {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "assistant-prompt";
          button.dataset.assistantPrompt = text;
          const promptIcon = document.createElement("span");
          promptIcon.textContent = icon;
          button.append(promptIcon, document.createTextNode(text));
          prompts.append(button);
        });
        welcome.append(mark, title, description, prompts);
        container.append(welcome);
      } else {
        const empty = document.createElement("p");
        empty.className = "assistant-empty";
        empty.textContent = "สวัสดีค่ะ ฉันช่วยคุณคิดและปรับพล็อต ตัวละคร โลกของเรื่อง หรือช่วยหาทางออกเมื่อติดขัดได้ ลองเล่าให้ฟังได้เลย";
        container.append(empty);
      }
    } else {
      const projectId = data?.id,
        chatId = state.activeChatId;
      assistantChatMessages.forEach((message, index) => {
        const bubble = document.createElement("div");
        bubble.className = `assistant-message ${message.role}`;
        if (message.streamId) bubble.dataset.assistantStreamId = message.streamId;
        bubble.textContent = message.content;
        container.append(bubble);
        if (message.streamId) return;
        const actions = document.createElement("div");
        actions.className = "advisor-message-actions " + message.role;
        if (message.role === "assistant" && message.content) actions.append(copyReplyButton(bubble));
        actions.append(
          advisorOptions("ตัวเลือกข้อความที่ " + (index + 1), [
            ["ลบข้อความ", () => deleteAdvisorMessage(projectId, chatId, message, index), true],
          ])
        );
        container.append(actions);
      });
    }
    container.scrollTop = preserve ? position : container.scrollHeight;
    container.dispatchEvent(new Event("scroll"));
  });
}

function setAssistantStatus(message) {
  ["#assistant-page-status", "#assistant-widget-status"].forEach(selector => {
    const status = $(selector);
    if (status) status.textContent = message;
  });
}

function visibleAssistantMessageContainers() {
  const containers = [];
  if ($("#assistant").classList.contains("active")) containers.push($("#assistant-page-messages"));
  if (!$("#assistant-panel").hidden) containers.push($("#assistant-widget-messages"));
  return containers.filter(Boolean);
}

function isAssistantChatVisible() {
  return visibleAssistantMessageContainers().length > 0;
}

function appendAssistantStreamText(streamId, text) {
  visibleAssistantMessageContainers().forEach(container => {
    const bubble = container.querySelector(`[data-assistant-stream-id="${streamId}"]`);
    if (!bubble) return;
    const follow = followingReply(container);
    const textNode = bubble.lastChild;
    if (textNode?.nodeType === Node.TEXT_NODE) textNode.appendData(text);
    else bubble.append(document.createTextNode(text));
    if (follow) container.scrollTop = container.scrollHeight;
    else container.dispatchEvent(new Event("scroll"));
  });
}

function registerAssistantStreamMessage(projectId, chat, streamId) {
  const message = chat?.messages[chat.messages.length - 1];
  if (!message || message.role !== "assistant") return null;
  message.streamId = streamId;
  if (projectId === assistantChatProjectId && activeAssistantChat(projectId)?.id === chat.id) {
    assistantChatMessages = chat.messages;
  }
  return message;
}

function cancelAssistantRequest() {
  if (!assistantRequestController || assistantRequestController.signal.aborted) return;
  assistantRequestCancelled = true;
  setAssistantStatus("กำลังหยุดการตอบ…");
  assistantRequestController.abort();
}

function selectAssistantChat(chatId) {
  if (!data || assistantChatBusy) return;
  const state = normalizeAssistantChatState(workspace.assistantChats?.[data.id]);
  const chat = state.chats.find(item => item.id === chatId);
  if (!chat) return;
  state.activeChatId = chat.id;
  workspace.assistantChats[data.id] = state;
  assistantChatProjectId = data.id;
  assistantChatMessages = chat.messages;
  persistAssistantChatState(data.id);
  renderAssistantChat();
  setAssistantStatus("เปิดแชทแล้ว");
}

function createAssistantConversation() {
  if (!data || assistantChatBusy) return;
  $("#assistant-chat-search").value = "";
  const projectId = data.id;
  const state = normalizeAssistantChatState(workspace.assistantChats?.[projectId]);
  const chat = makeAssistantChat();
  state.chats.push(chat);
  state.activeChatId = chat.id;
  workspace.assistantChats[projectId] = state;
  assistantChatProjectId = projectId;
  assistantChatMessages = chat.messages;
  persistAssistantChatState(projectId);
  renderAssistantChat();
  setAssistantStatus("เริ่มแชทใหม่แล้ว");
}

function openAssistantRename(chatId) {
  if (!data || assistantChatBusy) return;
  const state = normalizeAssistantChatState(workspace.assistantChats?.[data.id]);
  const chat = state.chats.find(item => item.id === chatId);
  if (!chat) return;
  assistantRenameChatId = chat.id;
  $("#assistant-rename-input").value = chat.title || "";
  $("#assistant-rename-dialog").showModal();
  $("#assistant-rename-input").focus();
  $("#assistant-rename-input").select();
}

function closeAssistantRename() {
  assistantRenameChatId = null;
  if ($("#assistant-rename-dialog").open) $("#assistant-rename-dialog").close();
}

$("#assistant-rename-form").addEventListener("submit", event => {
  event.preventDefault();
  const title = $("#assistant-rename-input").value.trim();
  if (!title || !assistantRenameChatId || !data) return;
  const state = normalizeAssistantChatState(workspace.assistantChats?.[data.id]);
  const chat = state.chats.find(item => item.id === assistantRenameChatId);
  if (!chat) return;
  chat.title = title.slice(0, 80);
  workspace.assistantChats[data.id] = state;
  persistAssistantChatState(data.id);
  renderAssistantChat();
  closeAssistantRename();
});

$("#close-assistant-rename").addEventListener("click", closeAssistantRename);

$("#cancel-assistant-rename").addEventListener("click", closeAssistantRename);

$("#assistant-rename-dialog").addEventListener("close", () => {
  assistantRenameChatId = null;
});

function deleteAssistantConversation(chatId = activeAssistantChat()?.id) {
  if (!data || assistantChatBusy) return;
  const projectId = data.id;
  const state = normalizeAssistantChatState(workspace.assistantChats?.[projectId]);
  const target = state.chats.find(chat => chat.id === chatId);
  if (!target) return;
  requestDeleteConfirmation(
    `ลบแชท “${target.title}” และประวัติข้อความในแชทนี้หรือไม่?`,
    () => {
      const latestState = normalizeAssistantChatState(workspace.assistantChats?.[projectId]);
      latestState.chats = latestState.chats.filter(chat => chat.id !== target.id);
      if (!latestState.chats.length) latestState.chats.push(makeAssistantChat());
      if (latestState.activeChatId === target.id) {
        latestState.activeChatId = latestState.chats.reduce(
          (latest, chat) => (!latest || chat.updatedAt > latest.updatedAt ? chat : latest),
          null
        ).id;
      }
      workspace.assistantChats[projectId] = latestState;
      if (data?.id === projectId) {
        assistantChatProjectId = projectId;
        assistantChatMessages = activeAssistantChat(projectId)?.messages || [];
        renderAssistantChat();
        setAssistantStatus("ลบแชทแล้ว");
      }
      persistAssistantChatState(projectId);
    },
    "ลบแชทนี้?",
    "ลบแชท"
  );
}

$("#assistant-chat-search").addEventListener("input", () => {
  renderAssistantHistory();
});

document.addEventListener("click", event => {
  const openChat = event.target.closest("[data-assistant-chat-open]");
  if (openChat) {
    if (openChat.closest("#assistant-widget-history")) openAssistantWidgetChat(openChat.dataset.assistantChatOpen);
    else if (!assistantChatBusy) {
      showAdvisorHistory(false);
      selectAssistantChat(openChat.dataset.assistantChatOpen);
    }
    return;
  }
  const prompt = event.target.closest("[data-assistant-prompt]");
  if (prompt) {
    const input = $("#assistant-page-input");
    input.value = (input.value.trim() ? input.value + "\n" : "") + prompt.dataset.assistantPrompt;
    input.value = input.value.slice(0, input.maxLength);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.focus();
    return;
  }
  const action = event.target.closest("[data-assistant-chat-action]");
  if (!action) return;
  if (action.dataset.assistantChatAction === "new") {
    showAdvisorHistory(false);
    createAssistantConversation();
    if (action.closest("#assistant-widget")) setAssistantWidgetView("chat");
  }
  if (action.dataset.assistantChatAction === "delete") deleteAssistantConversation();
});

function setAssistantModel(model) {
  if (!Object.hasOwn(ASSISTANT_MODEL_LABELS, model)) return;
  assistantSelectedModel = model;
  document.querySelectorAll(".assistant-model-select").forEach(select => {
    select.value = model;
  });
  try {
    localStorage.setItem(ASSISTANT_MODEL_STORAGE_KEY, model);
  } catch (error) {
    console.error("Could not save assistant model preference:", error);
    setAssistantStatus("เลือกรุ่นแล้ว แต่บันทึกค่าที่เลือกในเบราว์เซอร์ไม่ได้");
  }
}

function initializeAssistantModelControls() {
  try {
    const savedModel = localStorage.getItem(ASSISTANT_MODEL_STORAGE_KEY);
    if (Object.hasOwn(ASSISTANT_MODEL_LABELS, savedModel)) assistantSelectedModel = savedModel;
  } catch (error) {
    console.error("Could not read assistant model preference:", error);
  }
  document.querySelectorAll(".assistant-model-select").forEach(select => {
    select.value = assistantSelectedModel;
    select.addEventListener("change", () => setAssistantModel(select.value));
  });
}

initializeAssistantModelControls();

async function checkAssistantConnection() {
  try {
    const response = await fetch("/api/health", { headers: { Accept: "application/json" } });
    const result = await readAssistantApiResponse(response);
    const status = result.configured ? "พร้อมคุย" : "ยังไม่ได้ตั้งค่า GEMINI_API_KEY ใน Cloudflare Pages";
    $("#assistant-connection-label").textContent = status;
    setAssistantStatus(status);
  } catch (error) {
    $("#assistant-connection-label").textContent = "ยังไม่เชื่อมต่อ";
    console.error("Could not check assistant connection:", error);
    setAssistantStatus(error.message || "เชื่อมต่อผู้ช่วยไม่ได้ กรุณาลองใหม่ภายหลัง");
  }
}

async function sendAssistantMessage(input) {
  const question = input.value.trim();
  if (!question || assistantChatBusy || !data) return;
  const requestedProjectId = data.id;
  try {
    await ensureActiveProjectSections(requestedProjectId, Object.keys(PROJECT_SECTIONS));
  } catch (error) {
    console.error("Could not load novel context for the assistant:", error);
    setAssistantStatus(`โหลดข้อมูลนิยายไม่สำเร็จ: ${error.message || "กรุณาลองใหม่"}`);
    return;
  }
  if (data?.id !== requestedProjectId) return;
  loadAssistantChat();
  const projectId = requestedProjectId;
  let chat = activeAssistantChat(projectId);
  const startsFromHistory = input.id === "assistant-widget-input" && !$("#assistant-widget-history").hidden;
  if (startsFromHistory || !chat) {
    createAssistantConversation();
    chat = activeAssistantChat(projectId);
    if (input.id === "assistant-widget-input") setAssistantWidgetView("chat");
  }
  if (!chat) return;
  chat.messages.push({ role: "user", content: question });
  if (chat.title === "แชทใหม่") {
    chat.title = `${question.slice(0, 36)}${question.length > 36 ? "…" : ""}`;
  }
  saveAssistantChat(projectId, chat);
  let requestChat = activeAssistantChat(projectId);
  const memories = makeAssistantMemories(data, question, requestChat?.messages || []);
  renderAssistantChat();
  document.querySelectorAll("#assistant-page-input,#assistant-widget-input").forEach(field => {
    field.value = "";
    field.style.height = "";
  });
  assistantChatBusy = true;
  assistantRequestController = new AbortController();
  assistantRequestCancelled = false;
  document.querySelectorAll(".assistant-compose button").forEach(button => (button.disabled = true));
  document.querySelectorAll(".assistant-model-select").forEach(select => (select.disabled = true));
  document.querySelectorAll("[data-assistant-stop]").forEach(button => (button.hidden = false));
  renderAssistantChat();
  setAssistantStatus(`กำลังอ่านข้อมูลนิยายด้วย ${ASSISTANT_MODEL_LABELS[assistantSelectedModel]}…`);
  let assistantReplyMessage = null;
  const assistantStreamId = `assistant-stream-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  let pendingAssistantStreamText = "";
  let assistantStreamRenderFrame = 0;
  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({
        message: question,
        memories,
        model: assistantSelectedModel,
      }),
      signal: assistantRequestController.signal,
    });
    const contentType = response.headers.get("content-type") || "";
    if (contentType.toLowerCase().includes("text/event-stream")) {
      assistantReplyMessage = { role: "assistant", content: "", streamId: assistantStreamId };
      requestChat.messages.push(assistantReplyMessage);
      saveAssistantChat(projectId, requestChat);
      requestChat = activeAssistantChat(projectId);
      if (!requestChat) throw new Error("ไม่พบแชทที่กำลังตอบ กรุณาลองส่งข้อความอีกครั้ง");
      assistantReplyMessage = registerAssistantStreamMessage(projectId, requestChat, assistantStreamId);
      if (!assistantReplyMessage) {
        throw new Error("บันทึกข้อความคำตอบไม่สำเร็จ กรุณาลองส่งข้อความอีกครั้ง");
      }
      if (isAssistantChatVisible()) renderAssistantChat();
      const reply = await readAssistantStream(response, text => {
        assistantReplyMessage.content += text;
        if (isAssistantChatVisible()) {
          pendingAssistantStreamText += text;
          if (!assistantStreamRenderFrame) {
            assistantStreamRenderFrame = requestAnimationFrame(() => {
              assistantStreamRenderFrame = 0;
              const pendingText = pendingAssistantStreamText;
              pendingAssistantStreamText = "";
              if (pendingText) appendAssistantStreamText(assistantStreamId, pendingText);
            });
          }
        }
      });
      if (!reply.trim()) throw new Error("ผู้ช่วย AI ไม่ได้ส่งคำตอบกลับมา กรุณาลองใหม่");
      assistantReplyMessage.content = reply.trim();
      delete assistantReplyMessage.streamId;
    } else {
      const result = await readAssistantApiResponse(response);
      if (typeof result.reply !== "string" || !result.reply.trim())
        throw new Error("ผู้ช่วย AI ไม่ได้ส่งคำตอบกลับมา กรุณาลองใหม่");
      assistantReplyMessage = { role: "assistant", content: result.reply.trim() };
      requestChat.messages.push(assistantReplyMessage);
    }
    saveAssistantChat(projectId, requestChat);
    if (data?.id === projectId && activeAssistantChat(projectId)?.id === requestChat?.id) {
      if (isAssistantChatVisible()) renderAssistantChat();
      setAssistantStatus("พร้อมช่วยคิดเรื่องนิยาย");
    }
  } catch (error) {
    if (assistantRequestCancelled) {
      if (assistantReplyMessage) {
        delete assistantReplyMessage.streamId;
        if (!assistantReplyMessage.content.trim()) {
          requestChat.messages = requestChat.messages.filter(message => message !== assistantReplyMessage);
        }
        saveAssistantChat(projectId, requestChat);
        if (isAssistantChatVisible()) renderAssistantChat();
      }
      setAssistantStatus("หยุดการตอบแล้ว");
      return;
    }
    console.error("Could not send assistant message:", error);
    if (assistantReplyMessage) {
      delete assistantReplyMessage.streamId;
      if (!assistantReplyMessage.content.trim()) {
        requestChat.messages = requestChat.messages.filter(message => message !== assistantReplyMessage);
      }
      saveAssistantChat(projectId, requestChat);
      if (isAssistantChatVisible()) renderAssistantChat();
    }
    if (data?.id === projectId && activeAssistantChat(projectId)?.id === requestChat?.id) {
      setAssistantStatus(error.message || "ส่งข้อความไม่สำเร็จ กรุณาลองใหม่");
    }
  } finally {
    if (assistantStreamRenderFrame) cancelAnimationFrame(assistantStreamRenderFrame);
    assistantStreamRenderFrame = 0;
    pendingAssistantStreamText = "";
    assistantChatBusy = false;
    assistantRequestController = null;
    assistantRequestCancelled = false;
    document.querySelectorAll(".assistant-compose button").forEach(button => (button.disabled = false));
    document.querySelectorAll(".assistant-model-select").forEach(select => (select.disabled = false));
    document.querySelectorAll("[data-assistant-stop]").forEach(button => (button.hidden = true));
    if (isAssistantChatVisible()) renderAssistantChat();
  }
}

$("#assistant-page-form").addEventListener("submit", event => {
  event.preventDefault();
  sendAssistantMessage($("#assistant-page-input"));
});

$("#assistant-widget-form").addEventListener("submit", event => {
  event.preventDefault();
  sendAssistantMessage($("#assistant-widget-input"));
});

document.querySelectorAll("#assistant-page-input,#assistant-widget-input").forEach(input => {
  input.addEventListener("input", () => {
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, 160)}px`;
  });
  input.addEventListener("keydown", event => {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing || event.keyCode === 229) return;
    if ((advisorCompact.matches || matchMedia("(pointer: coarse)").matches) && !event.ctrlKey && !event.metaKey)
      return;
    event.preventDefault();
    input.form?.requestSubmit();
  });
});

document.querySelectorAll("[data-assistant-stop]").forEach(button => {
  button.addEventListener("click", cancelAssistantRequest);
});

checkAssistantConnection();

$("#assistant-launcher").addEventListener("click", () => {
  const panel = $("#assistant-panel");
  const opening = panel.hidden;
  panel.hidden = !opening;
  $("#assistant-launcher").setAttribute("aria-expanded", String(opening));
  if (opening) {
    loadAssistantChat();
    renderAssistantChat();
    setAssistantWidgetView("history");
  }
});

$("#assistant-widget-back").addEventListener("click", () => {
  renderAssistantChat();
  setAssistantWidgetView("history");
});

$("#assistant-close").addEventListener("click", () => {
  $("#assistant-panel").hidden = true;
  $("#assistant-launcher").setAttribute("aria-expanded", "false");
});

document.addEventListener("pointerdown", event => {
  const widget = $("#assistant-widget");
  if (event.target.closest("dialog")) return;
  if (!widget.hidden && !widget.contains(event.target)) {
    $("#assistant-panel").hidden = true;
    $("#assistant-launcher").setAttribute("aria-expanded", "false");
  }
});

export function openAdvisorPage() {
  if (
    libraryStore &&
    !Object.hasOwn(workspace.assistantChats, data.id) &&
    libraryStore.chatRefs[firebaseSafeKey(data.id)]
  ) {
    const project = data;
    void libraryStore
      .loadChat(project.id)
      .then(() => {
        if (data === project) openAdvisorPage();
      })
      .catch(reportCloudError);
    return;
  }
  loadAssistantChat();
  checkAssistantConnection();
  if (!advisorCompact.matches) $("#assistant-page-input").focus({ preventScroll: true });
}

export function syncAdvisorNavigation(page) {
  const fullPage = page === "assistant";
  $(".app").classList.toggle("assistant-mode", fullPage);
  closeAdvisorMenu();
  if (!fullPage) showAdvisorHistory(false);
  $("#assistant-widget").hidden = !data || fullPage;
  if (!data || fullPage) {
    $("#assistant-panel").hidden = true;
    $("#assistant-launcher").setAttribute("aria-expanded", "false");
  }
}
