export function sanitizeAssistantMessages(messages) {
  return Array.isArray(messages)
    ? messages
        .filter(
          message => message && ["user", "assistant"].includes(message.role) && typeof message.content === "string"
        )
        .slice(-40)
    : [];
}

export function makeAssistantChat(title = "แชทใหม่") {
  return {
    id: `assistant-chat-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title,
    updatedAt: Date.now(),
    messages: [],
  };
}

export function normalizeAssistantChatState(value) {
  if (Array.isArray(value)) {
    const messages = sanitizeAssistantMessages(value);
    if (!messages.length) return { activeChatId: null, chats: [] };
    const firstQuestion = messages.find(message => message.role === "user")?.content?.trim() || "";
    return {
      activeChatId: "assistant-chat-legacy",
      chats: [
        {
          id: "assistant-chat-legacy",
          title: firstQuestion ? `${firstQuestion.slice(0, 36)}${firstQuestion.length > 36 ? "…" : ""}` : "แชทเดิม",
          updatedAt: 0,
          messages,
        },
      ],
    };
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return { activeChatId: null, chats: [] };
  const chats = Array.isArray(value.chats)
    ? value.chats
        .filter(
          chat =>
            chat && typeof chat === "object" && !Array.isArray(chat) && typeof chat.id === "string" && chat.id
        )
        .map(chat => ({
          id: chat.id,
          title: typeof chat.title === "string" && chat.title.trim() ? chat.title.trim().slice(0, 80) : "แชทใหม่",
          pinned: chat.pinned === true,
          updatedAt: Number.isFinite(chat.updatedAt) ? chat.updatedAt : 0,
          messages: sanitizeAssistantMessages(chat.messages),
        }))
    : [];
  const activeChatId = chats.some(chat => chat.id === value.activeChatId)
    ? value.activeChatId
    : chats.reduce((latest, chat) => (!latest || chat.updatedAt > latest.updatedAt ? chat : latest), null)?.id ||
      null;
  return { activeChatId, chats };
}

export function sanitizeAssistantChats(chats) {
  if (!chats || typeof chats !== "object" || Array.isArray(chats)) return {};
  return Object.fromEntries(
    Object.entries(chats)
      .filter(([id]) => typeof id === "string")
      .map(([id, state]) => [id, normalizeAssistantChatState(state)])
  );
}
