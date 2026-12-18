import { workspace } from "../app/session.js";
import { normalizeAssistantChatState, sanitizeAssistantChats, sanitizeAssistantMessages } from "./chat-models.js";
import {
  hasLegacyProjectContent,
  normalizeMonolithicWorkspace,
  normalizeNovel,
  normalizeProjectRecords,
  summarizeProject,
} from "./models.js";
import {
  ACCOUNT_CACHE_PREFIX,
  ASSISTANT_CHAT_KEY_PREFIX,
  LEGACY_CACHE_OWNER_KEY,
  LEGACY_STORAGE_KEY,
  PROJECT_INDEX_KEY,
  STORAGE_KEY,
} from "./schema.js";

export function rememberLegacyProjectPayloads(projects, owner = "local") {
  if (projects === undefined) return;
  normalizeProjectRecords(projects).forEach(project => {
    if (project && typeof project.id === "string" && hasLegacyProjectContent(project)) {
      pendingLegacyProjectPayloads.set(legacyProjectKey(project.id, owner), project);
    }
  });
}

export const pendingLegacyProjectPayloads = new Map();
export const legacyProjectKey = (projectId, owner = "local") => `${owner}:${projectId}`;

export function loadWorkspace() {
  try {
    const savedIndex = localStorage.getItem(PROJECT_INDEX_KEY);
    if (savedIndex) {
      const parsedIndex = JSON.parse(savedIndex);
      if (!Array.isArray(parsedIndex.projects) || parsedIndex.schemaVersion !== 2)
        throw new Error("Saved novel index has an invalid format.");
      const oldSaved = localStorage.getItem(STORAGE_KEY);
      if (oldSaved) {
        const oldWorkspace = JSON.parse(oldSaved);
        rememberLegacyProjectPayloads(oldWorkspace.projects);
      }
      const result = {
        projects: parsedIndex.projects.map(summarizeProject),
        activeProjectId: parsedIndex.activeProjectId || null,
      };
      return result;
    }
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed.projects)) {
        const result = {
          projects: parsed.projects
            .filter(project => project && typeof project.id === "string")
            .map(normalizeNovel),
          activeProjectId: parsed.activeProjectId || null,
        };
        return result;
      }
      throw new Error("Saved novel library has an invalid format.");
    }
    const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (legacy) {
      const project = normalizeNovel({ ...JSON.parse(legacy), id: "novel-migrated" });
      const result = { projects: [project], activeProjectId: null };
      return result;
    }
  } catch (error) {
    console.error("Could not read saved novel workspace:", error);
  }
  return { projects: [], activeProjectId: null };
}

export function loadLocalAssistantChats() {
  const chats = {};
  try {
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index);
      if (!key?.startsWith(ASSISTANT_CHAT_KEY_PREFIX)) continue;
      const projectId = key.slice(ASSISTANT_CHAT_KEY_PREFIX.length);
      try {
        const saved = JSON.parse(localStorage.getItem(key) || "[]");
        chats[projectId] = Array.isArray(saved)
          ? sanitizeAssistantMessages(saved)
          : normalizeAssistantChatState(saved);
      } catch (error) {
        console.error(`Could not read saved assistant chat for ${projectId}:`, error);
      }
    }
  } catch (error) {
    console.error("Could not read saved assistant chats:", error);
  }
  return chats;
}

export function loadWorkspaceForAccount(uid) {
  const cached = localStorage.getItem(ACCOUNT_CACHE_PREFIX + uid);
  if (cached) {
    const parsed = JSON.parse(cached);
    if (
      parsed.projects !== undefined &&
      parsed.schemaVersion === 2 &&
      normalizeProjectRecords(parsed.projects).some(
        project => project.storageSchema === 2 && !hasLegacyProjectContent(project)
      )
    ) {
      rememberLegacyProjectPayloads(parsed.projects, uid);
      return normalizeCloudWorkspace(parsed);
    }
    if (parsed.projects !== undefined) return normalizeMonolithicWorkspace(parsed);
    throw new Error("ข้อมูลบัญชีในเครื่องมีรูปแบบไม่ถูกต้อง");
  }
  const owner = localStorage.getItem(LEGACY_CACHE_OWNER_KEY);
  if (owner && owner !== uid) return { projects: [], activeProjectId: null, assistantChats: {} };
  const legacy = loadWorkspace();
  legacy.assistantChats = loadLocalAssistantChats();
  if (legacy.projects.some(project => project.storageSchema === 2 && !hasLegacyProjectContent(project))) {
    return {
      schemaVersion: 2,
      projects: legacy.projects.map(summarizeProject),
      activeProjectId: legacy.activeProjectId,
      assistantChats: sanitizeAssistantChats(legacy.assistantChats),
    };
  }
  return normalizeCloudWorkspace(legacy);
}

export function loadCachedWorkspaceForRecovery(uid) {
  const localOwner = localStorage.getItem(LEGACY_CACHE_OWNER_KEY);
  const sources = [
    { key: ACCOUNT_CACHE_PREFIX + uid, owner: uid },
    { key: PROJECT_INDEX_KEY, owner: "local" },
    { key: STORAGE_KEY, owner: "local" },
  ];
  for (const source of sources) {
    if (source.owner === "local" && localOwner && localOwner !== uid) continue;
    const saved = localStorage.getItem(source.key);
    if (!saved) continue;
    try {
      const parsed = JSON.parse(saved);
      if (!parsed || typeof parsed !== "object" || parsed.projects === undefined) continue;
      const projects = normalizeProjectRecords(parsed.projects);
      if (!projects.length) continue;
      rememberLegacyProjectPayloads(projects, source.owner);
      const cached = normalizeCloudWorkspace({ ...parsed, projects });
      if (cached.projects.length) return cached;
    } catch (error) {
      console.error(`Could not use cached workspace recovery data from ${source.key}:`, error);
    }
  }
  if (localOwner && localOwner !== uid) return null;
  const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
  if (!legacy) return null;
  try {
    const project = { ...JSON.parse(legacy), id: "novel-migrated" };
    if (!hasLegacyProjectContent(project)) return null;
    rememberLegacyProjectPayloads([project], "local");
    return normalizeCloudWorkspace({ projects: [project], activeProjectId: project.id });
  } catch (error) {
    console.error("Could not recover the legacy local novel:", error);
    return null;
  }
}

export function workspaceSnapshot() {
  return {
    projects: workspace.projects.map(source => {
      const project = { ...source };
      ["storageSchema", "sectionVersions", "characterCount", "checklistStatus", "chapterIndex"].forEach(
        key => delete project[key]
      );
      return project;
    }),
    activeProjectId: workspace.activeProjectId,
    assistantChats: sanitizeAssistantChats(workspace.assistantChats),
  };
}

export function normalizeCloudWorkspace(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("ข้อมูลบนคลาวด์มีรูปแบบไม่ถูกต้อง");
  }
  const sourceProjects = normalizeProjectRecords(value.projects);
  const projects =
    value.schemaVersion === 2 ? sourceProjects.map(summarizeProject) : sourceProjects.map(normalizeNovel);
  const rawChats = value.assistantChats;
  const chatRecords = Array.isArray(rawChats)
    ? rawChats
    : rawChats &&
        typeof rawChats === "object" &&
        !Array.isArray(rawChats) &&
        Object.values(rawChats).every(entry => entry && typeof entry.projectId === "string")
      ? Object.values(rawChats)
      : null;
  const assistantChats = chatRecords
    ? Object.fromEntries(
        chatRecords
          .filter(entry => typeof entry.projectId === "string")
          .map(entry => [
            entry.projectId,
            normalizeAssistantChatState(Array.isArray(entry.chats) ? entry : entry.messages),
          ])
      )
    : sanitizeAssistantChats(value.assistantChats);
  return {
    schemaVersion: 2,
    projects,
    activeProjectId: projects.some(project => project.id === value.activeProjectId) ? value.activeProjectId : null,
    assistantChats,
  };
}

export function normalizeWorkspaceIndex(value) {
  if (!value || typeof value !== "object" || Array.isArray(value) || value.schemaVersion !== 2) {
    throw new Error("ดัชนีข้อมูลบนคลาวด์มีรูปแบบไม่ถูกต้อง");
  }
  const projects = normalizeProjectRecords(value.projects).map(summarizeProject);
  return {
    schemaVersion: 2,
    projects,
    activeProjectId: projects.some(project => project.id === value.activeProjectId) ? value.activeProjectId : null,
    assistantChats: sanitizeAssistantChats(value.assistantChats),
  };
}
