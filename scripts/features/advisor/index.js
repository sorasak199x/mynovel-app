import { authGeneration, authenticatedUser, data, libraryStore, workspace } from "../../app/session.js";
import { makeAssistantChat, normalizeAssistantChatState, sanitizeAssistantMessages } from "../../data/chat-models.js";
import { firebaseSafeKey } from "../../data/keys.js";
import { ensureActiveProjectSections } from "../../data/projects.js";
import { save } from "../../data/save.js";
import { ASSISTANT_CHAT_KEY_PREFIX } from "../../data/schema.js";
import { makeAssistantMemories } from "./context.js";
import { createHistoryList } from "./history.js";
import { readAssistantApiResponse } from "./stream.js";
import { runAdvisorResponse } from "./response.js";
import { requestDeleteConfirmation } from "../../ui/dialogs.js";
import { $ } from "../../ui/dom.js";

let assistantChatBusy = false;
let activeRequest = null;
let assistantRenameChatId = null;
let historyLoad = null;
let historySearchTimer;
let advisorProjectId = null;
const historyList = createHistoryList($("#assistant-chat-history"));
const miniHistoryList = createHistoryList($("#assistant-widget-history-list"), true);
const drafts = new Map();
const composers = [$("#assistant-page-input"), $("#assistant-widget-input")];
const contextSections = ["overview", "characters", "worldbuilding", "maps", "treatment", "chapters", "checkins"];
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
  if (!projectId || data?.id !== projectId || !historyReady()) return;
  const state = workspace.assistantChats[projectId];
  if (!authenticatedUser) {
    try {
      localStorage.setItem(ASSISTANT_CHAT_KEY_PREFIX + projectId, JSON.stringify(state));
    } catch (error) {
      console.error(`Could not save assistant chats for ${projectId}:`, error);
      setAssistantStatus("บันทึกประวัติแชทในเครื่องไม่สำเร็จ");
    }
  }
  save(250, "chat");
}

function historyReady() {
  return Boolean(data && Object.hasOwn(workspace.assistantChats, data.id));
}

function saveAssistantChat(projectId, chat) {
  if (!chat || chat !== activeAssistantChat(projectId)) return;
  chat.updatedAt = Date.now();
  persistAssistantChatState(projectId);
}

function clearHistoryView() {
  clearTimeout(historySearchTimer);
  closeAdvisorMenu();
  closeAssistantRename();
  historyList.reset();
  miniHistoryList.reset();
  $("#assistant-page-messages").replaceChildren();
  $("#assistant-widget-messages").replaceChildren();
  $("#assistant-chat-count").textContent = "0 แชท";
  $("#assistant-widget-chat-count").textContent = "0";
  $("#assistant-active-chat-title").textContent = "แชทใหม่";
  $("#assistant-widget-title").textContent = "ปรึกษานิยาย";
  $("#assistant-chat-project-label").textContent = "";
}

// Loading a project's history is independent of opening its overview. Neither
// composer may create a new conversation until a referenced history has loaded.
async function openAssistantHistory() {
  if (!data) return;
  const project = data;
  const store = libraryStore;
  const ref = store?.chatRefs[firebaseSafeKey(project.id)];
  if (historyLoad?.project === project && historyLoad.store === store && historyLoad.ref === ref) return;
  const load = { project, store, ref };
  historyLoad = load;
  const current = () =>
    load === historyLoad && data === project && libraryStore === store && (!store || store.current());
  try {
    if (!historyReady()) {
      clearHistoryView();
      setRequestControls(assistantChatBusy);
      setAssistantStatus("กำลังโหลดประวัติแชท…");
      if (ref) {
        await store.loadChat(project.id);
        if (!current()) return;
        if (!historyReady()) throw new Error("ประวัติแชทเปลี่ยนไประหว่างโหลด");
      } else {
        const saved = authenticatedUser
          ? []
          : JSON.parse(localStorage.getItem(ASSISTANT_CHAT_KEY_PREFIX + project.id) || "[]");
        workspace.assistantChats[project.id] = normalizeAssistantChatState(saved);
      }
    }
    if (!current() || (!$("#assistant").classList.contains("active") && $("#assistant-panel").hidden)) return;
    setRequestControls(assistantChatBusy);
    renderAssistantChat();
    if (!assistantChatBusy) setAssistantStatus("");
    void checkAssistantConnection();
    if ($("#assistant").classList.contains("active") && !advisorCompact.matches)
      $("#assistant-page-input").focus({ preventScroll: true });
  } catch (error) {
    if (!current()) return;
    setAssistantStatus("โหลดประวัติแชทไม่สำเร็จ ");
    for (const selector of ["#assistant-page-status", "#assistant-widget-status"]) {
      const retry = document.createElement("button");
      retry.type = "button";
      retry.className = "button";
      retry.textContent = "ลองอีกครั้ง";
      retry.addEventListener("click", openAssistantHistory);
      $(selector).append(retry);
    }
    console.error("Could not load chat history:", error);
  } finally {
    if (load === historyLoad) historyLoad = null;
  }
}

const advisorCompact = window.matchMedia("(max-width: 900px)");
const advisorHistory = $("#advisor-history-toggle");

function showAdvisorHistory(open) {
  const visible = open && advisorCompact.matches;
  $("#assistant").classList.toggle("history-visible", visible);
  advisorHistory.setAttribute("aria-expanded", String(visible));
  if (visible) {
    renderAssistantHistory();
    $("#advisor-back").focus({ preventScroll: true });
  }
}

advisorHistory.addEventListener("click", () => showAdvisorHistory(true));

$("#advisor-back").addEventListener("click", () => {
  showAdvisorHistory(false);
  renderAssistantChat();
  advisorHistory.focus({ preventScroll: true });
});

advisorCompact.addEventListener("change", () => {
  showAdvisorHistory(false);
  if ($("#assistant").classList.contains("active")) renderAssistantChat();
});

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
  trigger.addEventListener("click", () => showAdvisorMenu(trigger, actions));
  return trigger;
}

function showAdvisorMenu(trigger, actions) {
  const label = trigger.getAttribute("aria-label");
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

function renderAssistantHistory(requestedPage) {
  clearTimeout(historySearchTimer);
  if (!historyReady()) return;
  closeAdvisorMenu();
  const state = workspace.assistantChats[data.id];
  $("#assistant-chat-count").textContent = `${state.chats.length} แชท`;
  $("#assistant-widget-chat-count").textContent = String(state.chats.length);
  if ($("#assistant").classList.contains("active") &&
      (!advisorCompact.matches || $("#assistant").classList.contains("history-visible"))) {
    historyList.render(state, $("#assistant-chat-search").value, assistantChatBusy, requestedPage);
  } else if (!$("#assistant-panel").hidden && !$("#assistant-widget-history").hidden) {
    miniHistoryList.render(state, "", assistantChatBusy, requestedPage);
  }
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
  const activeChat = activeAssistantChat();
  $("#assistant-widget-title").textContent = showingChat ? activeChat?.title || "แชทใหม่" : "ปรึกษานิยาย";
}

function openAssistantWidgetChat(chatId) {
  setAssistantWidgetView("chat");
  selectAssistantChat(chatId);
  if (!advisorCompact.matches) $("#assistant-widget-input").focus({ preventScroll: true });
}

function renderAssistantChat() {
  if (!historyReady()) return;
  const state = workspace.assistantChats[data.id];
  const projectLabel = $("#assistant-chat-project-label");
  if (projectLabel)
    projectLabel.textContent = data?.title ? `อ้างอิงข้อมูลจาก ${data.title}` : "อ้างอิงข้อมูลจากนิยายที่เปิดอยู่";
  const activeChat = state.chats.find(chat => chat.id === state.activeChatId);
  const assistantChatMessages = activeChat?.messages || [];
  const activeTitle = $("#assistant-active-chat-title");
  if (activeTitle) activeTitle.textContent = activeChat?.title || "แชทใหม่";
  if ($("#assistant-widget-title") && $("#assistant-widget-history").hidden)
    $("#assistant-widget-title").textContent = activeChat?.title || "แชทใหม่";
  renderAssistantHistory();
  visibleAssistantMessageContainers().forEach(container => {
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
        mark.innerHTML = '<svg class="tool-friend" viewBox="0 0 220 144" aria-hidden="true" focusable="false"><use href="#theme-scene"/></svg>';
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
        const streaming = activeRequest?.reply === message;
        if (streaming) bubble.dataset.assistantStreamId = activeRequest.id;
        bubble.textContent = message.content;
        if (streaming || message.content || message.role === "user") container.append(bubble);
        if (streaming) return;
        if (message.pending || message.warning) {
          container.append(replyNotice(message, assistantChatMessages[index - 1]));
        }
        const actions = document.createElement("div");
        actions.className = "advisor-message-actions " + message.role;
        if (message.role === "assistant" && message.content) actions.append(copyReplyButton(bubble));
        const options = [];
        // Older transcripts never recorded why the provider stopped. Leave the
        // decision to resume those replies to the author.
        if (
          message.role === "assistant" &&
          !message.turnId &&
          message.content &&
          index === assistantChatMessages.length - 1 &&
          assistantChatMessages[index - 1]?.role === "user"
        ) {
          options.push(["ตอบต่อจากข้อความนี้", () => sendAssistantMessage(null, message)]);
        }
        options.push(["ลบข้อความ", () => deleteAdvisorMessage(projectId, chatId, message, index), true]);
        actions.append(advisorOptions("ตัวเลือกข้อความที่ " + (index + 1), options));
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
  if ($("#assistant").matches(".active:not(.history-visible)")) containers.push($("#assistant-page-messages"));
  if (!$("#assistant-panel").hidden && $("#assistant-widget-history").hidden) containers.push($("#assistant-widget-messages"));
  return containers.filter(Boolean);
}

function isAssistantChatVisible() {
  return visibleAssistantMessageContainers().length > 0;
}

function appendAssistantStreamText(streamId, content) {
  visibleAssistantMessageContainers().forEach(container => {
    const bubble = container.querySelector(`[data-assistant-stream-id="${streamId}"]`);
    if (!bubble) return;
    const follow = followingReply(container);
    const textNode = bubble.lastChild;
    // Reopening the page can render the whole reply before this frame runs.
    const text = content.slice(textNode?.length || 0);
    if (!text) return;
    if (textNode?.nodeType === Node.TEXT_NODE) textNode.appendData(text);
    else bubble.append(document.createTextNode(text));
    if (follow) container.scrollTop = container.scrollHeight;
    else container.dispatchEvent(new Event("scroll"));
  });
}

function replyNotice(message, question) {
  const notice = document.createElement("div");
  notice.className = "advisor-reply-notice";
  const label = document.createElement("span");
  const completed = message.pending?.notes?.length;
  label.textContent = (message.warning || "ยังตอบไม่ครบ") + (completed ? ` · บันทึกสรุปแล้ว ${completed} ส่วน` : "");
  notice.append(label);
  if (message.pending && question?.role === "user" && question.turnId === message.turnId) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "advisor-resume";
    button.disabled = assistantChatBusy;
    button.textContent = message.pending.changed ? "เริ่มสรุปใหม่" : message.content ? "ตอบต่อ" : "ทำต่อ";
    button.addEventListener("click", () => {
      if (message.pending.changed) {
        requestDeleteConfirmation(
          "ข้อมูลนิยายเปลี่ยนไป ต้องการแทนที่คำตอบที่ค้างด้วยการสรุปจากข้อมูลล่าสุดหรือไม่?",
          () => sendAssistantMessage(null, message),
          "เริ่มสรุปใหม่?",
          "เริ่มสรุปใหม่"
        );
      } else void sendAssistantMessage(null, message);
    });
    notice.append(button);
  }
  return notice;
}

export function cancelAssistantRequest() {
  if (!activeRequest || activeRequest.controller.signal.aborted) return;
  if (ownsReply(activeRequest)) save(0, "chat");
  setAssistantStatus("กำลังหยุดการตอบ…");
  activeRequest.controller.abort();
}

// Do not wait for a cancelled fetch to finish. Its finally block may run
// after the next account has already started a new conversation.
export function resetAdvisorSession() {
  drafts.clear();
  switchAdvisorProject(null);
}

function switchAdvisorProject(projectId) {
  advisorProjectId = projectId;
  historyLoad = null;
  const previous = activeRequest;
  activeRequest = null;
  previous?.controller.abort();
  setRequestControls(false);
  clearHistoryView();
  showAdvisorHistory(false);
  $("#assistant-panel").hidden = true;
  $("#assistant-launcher").setAttribute("aria-expanded", "false");
  $("#assistant-widget").hidden = true;
  $("#assistant-chat-search").value = "";
  $("#assistant-rename-input").value = "";
  const draft = drafts.get(projectId);
  drafts.delete(projectId);
  composers.forEach((input, index) => {
    input.readOnly = false;
    input.value = draft?.[index] || "";
    input.style.height = "";
  });
  setAssistantStatus("");
  setAssistantWidgetView("history");
}

function selectAssistantChat(chatId) {
  if (!historyReady() || assistantChatBusy) return;
  const state = workspace.assistantChats[data.id];
  const chat = state.chats.find(item => item.id === chatId);
  if (!chat) return;
  if (state.activeChatId !== chat.id) {
    state.activeChatId = chat.id;
    persistAssistantChatState(data.id);
  }
  renderAssistantChat();
  setAssistantStatus("เปิดแชทแล้ว");
}

function startConversation() {
  $("#assistant-chat-search").value = "";
  historyList.reset();
  miniHistoryList.reset();
  const projectId = data.id;
  const state = workspace.assistantChats[projectId];
  const chat = makeAssistantChat();
  state.chats.push(chat);
  state.activeChatId = chat.id;
  return chat;
}

function openAssistantRename(chatId) {
  if (!historyReady() || assistantChatBusy) return;
  const state = workspace.assistantChats[data.id];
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
  if (!title || !assistantRenameChatId || !historyReady() || assistantChatBusy) return;
  const state = workspace.assistantChats[data.id];
  const chat = state.chats.find(item => item.id === assistantRenameChatId);
  if (!chat) return;
  chat.title = title.slice(0, 80);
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
  if (!historyReady() || assistantChatBusy) return;
  const projectId = data.id;
  const state = workspace.assistantChats[projectId];
  const target = state.chats.find(chat => chat.id === chatId);
  if (!target) return;
  requestDeleteConfirmation(
    `ลบแชท “${target.title}” และประวัติข้อความในแชทนี้หรือไม่?`,
    () => {
      if (assistantChatBusy || data?.id !== projectId || state !== workspace.assistantChats[projectId]) return;
      state.chats = state.chats.filter(chat => chat.id !== target.id);
      if (!state.chats.length) state.chats.push(makeAssistantChat());
      if (state.activeChatId === target.id) {
        state.activeChatId = state.chats.reduce(
          (latest, chat) => (!latest || chat.updatedAt > latest.updatedAt ? chat : latest),
          null
        ).id;
      }
      persistAssistantChatState(projectId);
      renderAssistantChat();
      setAssistantStatus("ลบแชทแล้ว");
    },
    "ลบแชทนี้?",
    "ลบแชท"
  );
}

function scheduleHistorySearch(event) {
  clearTimeout(historySearchTimer);
  if (!event.isComposing) historySearchTimer = setTimeout(renderAssistantHistory, 120);
}

$("#assistant-chat-search").addEventListener("input", scheduleHistorySearch);
$("#assistant-chat-search").addEventListener("compositionend", scheduleHistorySearch);

document.addEventListener("click", event => {
  const page = event.target.closest("[data-assistant-history-page]");
  if (page) {
    renderAssistantHistory(Number(page.dataset.assistantHistoryPage));
    return;
  }
  if (!historyReady() || assistantChatBusy) return;
  const menu = event.target.closest("[data-assistant-chat-menu]");
  if (menu) {
    const projectId = data.id;
    const chat = workspace.assistantChats[projectId].chats.find(item => item.id === menu.dataset.assistantChatMenu);
    if (!chat) return;
    showAdvisorMenu(menu, [
      ["เปลี่ยนชื่อแชท", () => openAssistantRename(chat.id)],
      [chat.pinned ? "เลิกปักหมุด" : "ปักหมุดแชท", () => toggleAssistantPin(projectId, chat.id)],
      ["ลบแชท", () => deleteAssistantConversation(chat.id), true],
    ]);
    return;
  }
  const openChat = event.target.closest("[data-assistant-chat-open]");
  if (openChat) {
    if (openChat.closest("#assistant-widget-history")) openAssistantWidgetChat(openChat.dataset.assistantChatOpen);
    else {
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
    if (action.closest("#assistant-widget")) setAssistantWidgetView("chat");
    startConversation();
    persistAssistantChatState(data.id);
    renderAssistantChat();
    setAssistantStatus("เริ่มแชทใหม่แล้ว");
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
  const generation = authGeneration;
  const project = data;
  try {
    const response = await fetch("/api/health", { headers: { Accept: "application/json" } });
    const result = await readAssistantApiResponse(response);
    if (generation !== authGeneration || project !== data) return;
    const status = result.configured ? "พร้อมคุย" : "ยังไม่ได้ตั้งค่า GEMINI_API_KEY ใน Cloudflare Pages";
    $("#assistant-connection-label").textContent = status;
    if (!assistantChatBusy && historyReady()) setAssistantStatus(status);
  } catch (error) {
    if (generation !== authGeneration || project !== data) return;
    $("#assistant-connection-label").textContent = "ยังไม่เชื่อมต่อ";
    console.error("Could not check assistant connection:", error);
    if (!assistantChatBusy && historyReady()) setAssistantStatus(error.message || "เชื่อมต่อผู้ช่วยไม่ได้ กรุณาลองใหม่ภายหลัง");
  }
}

function setRequestControls(busy) {
  assistantChatBusy = busy;
  const disabled = busy || !historyReady();
  document
    .querySelectorAll(
      ".assistant-compose button, .assistant-model-select, .advisor-resume, [data-assistant-chat-action], .advisor-more, [data-assistant-chat-open]"
    )
    .forEach(control => (control.disabled = disabled));
  document.querySelectorAll("[data-assistant-stop]").forEach(button => (button.hidden = !busy));
}

function ownsRequest(run) {
  return (
    activeRequest === run &&
    authGeneration === run.generation &&
    authenticatedUser?.uid === run.uid &&
    data?.id === run.projectId &&
    workspace.assistantChats[run.projectId] === run.history
  );
}

function ownsReply(run) {
  const chat = activeAssistantChat(run.projectId);
  return ownsRequest(run) && chat?.id === run.chatId && chat?.messages.includes(run.reply);
}

function beginTurn(input, resume, model) {
  if (!historyReady()) throw new Error("ประวัติแชทเปลี่ยนไป กรุณาเปิดแชทอีกครั้ง");
  let chat = activeAssistantChat();
  if (resume) {
    const index = chat?.messages.indexOf(resume) ?? -1;
    const question = chat?.messages[index - 1];
    if (question?.role === "user" && !resume.turnId && !question.turnId && !resume.pending) {
      question.turnId = resume.turnId = crypto.randomUUID();
      resume.pending = { model };
    }
    if (!resume.pending || !question || question.role !== "user" || question.turnId !== resume.turnId)
      throw new Error("บทสนทนาเปลี่ยนไป กรุณาเปิดแชทอีกครั้ง");
    if (resume.pending.changed) {
      resume.content = "";
      resume.pending = { model };
    }
    delete resume.warning;
    return { chat, reply: resume, messages: chat.messages.slice(0, index) };
  }

  const startsFromHistory = input.id === "assistant-widget-input" && !$("#assistant-widget-history").hidden;
  if (startsFromHistory || !chat) {
    chat = startConversation();
    if (input.id === "assistant-widget-input") setAssistantWidgetView("chat");
  }
  const question = input.value.trim();
  const turnId = crypto.randomUUID();
  const reply = { role: "assistant", content: "", turnId, pending: { model } };
  if (chat.title === "แชทใหม่") chat.title = question.slice(0, 36) + (question.length > 36 ? "…" : "");
  chat.messages.push({ role: "user", content: question, turnId }, reply);
  input.value = "";
  input.style.height = "";
  const messages = chat.messages.slice(0, -1);
  chat.messages = sanitizeAssistantMessages(chat.messages);
  return { chat, reply, messages };
}

async function sendAssistantMessage(input, resume = null) {
  if (assistantChatBusy || !historyReady() || (!resume && !input?.value.trim())) return;
  // Lock before hydration. Two fast submits must not start independent summary jobs.
  const run = {
    controller: new AbortController(),
    id: crypto.randomUUID(),
    projectId: data.id,
    history: workspace.assistantChats[data.id],
    generation: authGeneration,
    uid: authenticatedUser?.uid,
  };
  activeRequest = run;
  setRequestControls(true);
  if (input) input.readOnly = true;
  setAssistantStatus("กำลังเตรียมข้อมูลนิยาย…");
  let frame = 0;
  let lastSave = Date.now();
  const checkpoint = () => {
    if (!ownsReply(run)) return;
    lastSave = Date.now();
    saveAssistantChat(run.projectId, activeAssistantChat(run.projectId));
  };
  try {
    await ensureActiveProjectSections(run.projectId, contextSections);
    if (!ownsRequest(run)) return;
    run.controller.signal.throwIfAborted();
    const { chat, reply, messages } = beginTurn(input, resume, assistantSelectedModel);
    if (input) input.readOnly = false;
    run.chatId = chat.id;
    run.reply = reply;
    checkpoint();
    renderAssistantChat();

    await runAdvisorResponse({
      memories: makeAssistantMemories(data, messages.at(-1).content, messages),
      reply,
      signal: run.controller.signal,
      checkpoint,
      isCurrent: () => ownsReply(run),
      onStatus: setAssistantStatus,
      onText() {
        libraryStore?.markChatChanged(run.projectId);
        if (Date.now() - lastSave > 6000) checkpoint();
        if (!isAssistantChatVisible()) return;
        if (!frame) {
          frame = requestAnimationFrame(() => {
            frame = 0;
            if (ownsReply(run)) appendAssistantStreamText(run.id, reply.content);
          });
        }
      },
    });
    if (ownsReply(run)) setAssistantStatus("พร้อมช่วยคิดเรื่องนิยาย");
  } catch (error) {
    if (!ownsRequest(run) || (run.reply && !ownsReply(run))) return;
    const reason = run.controller.signal.aborted ? "หยุดการตอบแล้ว" : error.message || "รับคำตอบไม่สำเร็จ";
    if (run.reply) {
      run.reply.warning = "ยังตอบไม่ครบ · " + reason;
      if (error.blocked) delete run.reply.pending;
      if (error.changed) run.reply.pending.changed = true;
    }
    setAssistantStatus(reason);
  } finally {
    if (frame) cancelAnimationFrame(frame);
    if (activeRequest === run) {
      if (input) input.readOnly = false;
      checkpoint();
      activeRequest = null;
      setRequestControls(false);
      if (data) renderAssistantChat();
    }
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

composers.forEach(input => {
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

$("#assistant-launcher").addEventListener("click", () => {
  const panel = $("#assistant-panel");
  const opening = panel.hidden;
  panel.hidden = !opening;
  $("#assistant-launcher").setAttribute("aria-expanded", String(opening));
  if (opening) {
    setAssistantWidgetView(assistantChatBusy ? "chat" : "history");
    void openAssistantHistory();
  } else $("#assistant-widget-messages").replaceChildren();
});

$("#assistant-widget-back").addEventListener("click", () => {
  setAssistantWidgetView("history");
  $("#assistant-widget-messages").replaceChildren();
  renderAssistantChat();
});

function closeAssistantWidget() {
  $("#assistant-panel").hidden = true;
  $("#assistant-launcher").setAttribute("aria-expanded", "false");
  $("#assistant-widget-messages").replaceChildren();
}

$("#assistant-close").addEventListener("click", closeAssistantWidget);

document.addEventListener("pointerdown", event => {
  const widget = $("#assistant-widget");
  if (event.target.closest("dialog")) return;
  if (!widget.hidden && !$("#assistant-panel").hidden && !widget.contains(event.target)) closeAssistantWidget();
});

export function openAdvisorPage() {
  void openAssistantHistory();
}

export function syncAdvisorNavigation(page) {
  const nextProjectId = data?.id ?? null;
  if (nextProjectId !== advisorProjectId) {
    if (advisorProjectId && composers.some(input => input.value)) {
      drafts.set(advisorProjectId, composers.map(input => input.value));
    }
    if (drafts.size) {
      const existing = new Set(workspace.projects.map(project => project.id));
      for (const id of drafts.keys()) if (!existing.has(id)) drafts.delete(id);
    }
    switchAdvisorProject(nextProjectId);
  }
  if (activeRequest && !ownsRequest(activeRequest)) cancelAssistantRequest();
  const fullPage = page === "assistant";
  $(".app").classList.toggle("assistant-mode", fullPage);
  closeAdvisorMenu();
  if (!fullPage) {
    showAdvisorHistory(false);
    $("#assistant-page-messages").replaceChildren();
  }
  $("#assistant-widget").hidden = !data || fullPage;
  if (!data || fullPage) closeAssistantWidget();
  else if (!$("#assistant-panel").hidden && !historyReady()) void openAssistantHistory();
}
