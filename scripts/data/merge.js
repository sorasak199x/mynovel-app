import { normalizeAssistantChatState } from "./chat-models.js";

export function cloneWorkspaceSnapshot(value) {
  return JSON.parse(JSON.stringify(value));
}

// Realtime Database omits nulls and recursively empty containers on readback.
function emptyCloudNode(value) {
  return value == null || (typeof value === "object" && Object.values(value).every(emptyCloudNode));
}

export function sameWorkspaceValue(left, right) {
  if (left === right) return true;
  if (left == null || right == null) return emptyCloudNode(left) && emptyCloudNode(right);
  if (typeof left !== "object" || typeof right !== "object") return false;
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  for (const key of keys) {
    if (!sameWorkspaceValue(left[key], right[key])) return false;
  }
  return true;
}

export const unresolvedEdit = Symbol("conflicting edits");

export function mergeWorkspaceField(base, local, remote) {
  if (sameWorkspaceValue(local, remote) || sameWorkspaceValue(remote, base)) return local;
  if (sameWorkspaceValue(local, base)) return remote;
  if (![base, local, remote].every(value => value && typeof value === "object")) return unresolvedEdit;
  if ([base, local, remote].some(Array.isArray)) {
    // Merge independent edits to existing records. Preserve reordered or replaced lists as conflicts.
    if (
      ![base, local, remote].every(Array.isArray) ||
      base.length !== local.length ||
      base.length !== remote.length
    )
      return unresolvedEdit;
    if (!base.every((item, i) => item?.id && item.id === local[i]?.id && item.id === remote[i]?.id))
      return unresolvedEdit;
    const items = base.map((item, i) => mergeWorkspaceField(item, local[i], remote[i]));
    return items.includes(unresolvedEdit) ? unresolvedEdit : items;
  }
  const merged = {};
  for (const key of new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)])) {
    const value = mergeWorkspaceField(base[key], local[key], remote[key]);
    if (value === unresolvedEdit) return value;
    if (value !== undefined)
      Object.defineProperty(merged, key, { value, enumerable: true, writable: true, configurable: true });
  }
  return merged;
}

function mergeConcurrentWorkspaces(base, local, remote) {
  const baseProjects = new Map((base?.projects || []).map(project => [project.id, project]));
  const localProjects = new Map(local.projects.map(project => [project.id, project]));
  const remoteProjects = new Map(remote.projects.map(project => [project.id, project]));
  const projectIds = new Set([...localProjects.keys(), ...remoteProjects.keys(), ...baseProjects.keys()]);
  const mergedProjects = [];
  let conflicts = 0;
  projectIds.forEach(id => {
    const baseProject = baseProjects.get(id) || null;
    const localProject = localProjects.get(id) || null;
    const remoteProject = remoteProjects.get(id) || null;
    const localChanged = !sameWorkspaceValue(localProject, baseProject);
    const remoteChanged = !sameWorkspaceValue(remoteProject, baseProject);
    if (!localChanged && !remoteChanged) {
      if (baseProject) mergedProjects.push(baseProject);
      return;
    }
    if (!localProject || !remoteProject) {
      if (localChanged && remoteChanged) {
        // Keep the edited novel when a deletion races an edit.
        mergedProjects.push(localProject || remoteProject);
      } else {
        const chosen = localChanged ? localProject : remoteProject;
        if (chosen) mergedProjects.push(chosen);
      }
      return;
    }
    const mergedProject = {};
    const fields = new Set([
      ...Object.keys(baseProject || {}),
      ...Object.keys(localProject),
      ...Object.keys(remoteProject),
    ]);
    fields.delete("syncConflictBackups");
    fields.delete("sectionVersions");
    const backups = [...(localProject.syncConflictBackups || [])];
    for (const backup of remoteProject.syncConflictBackups || []) {
      if (!backups.some(saved => sameWorkspaceValue(saved, backup))) backups.push(backup);
    }
    const disputedFields = [];
    for (const field of fields) {
      let value = mergeWorkspaceField(baseProject?.[field], localProject[field], remoteProject[field]);
      if (value === unresolvedEdit) {
        disputedFields.push(field);
        value = localProject[field];
      }
      if (value !== undefined)
        Object.defineProperty(mergedProject, field, {
          value,
          enumerable: true,
          writable: true,
          configurable: true,
        });
    }
    if (disputedFields.length) {
      const backup = {
        fields: disputedFields.sort(),
        values: Object.fromEntries(
          disputedFields
            .filter(field => remoteProject[field] !== undefined)
            .map(field => [field, remoteProject[field]])
        ),
      };
      if (!backups.some(saved => sameWorkspaceValue(saved, backup))) backups.push(backup);
      conflicts++;
    }
    if (backups.length) mergedProject.syncConflictBackups = backups;
    const versions = {
      ...baseProject?.sectionVersions,
      ...remoteProject.sectionVersions,
      ...localProject.sectionVersions,
    };
    for (const section of Object.keys(versions)) {
      versions[section] = Math.max(
        Number(localProject.sectionVersions?.[section] || 0),
        Number(remoteProject.sectionVersions?.[section] || 0)
      );
    }
    if (Object.keys(versions).length) mergedProject.sectionVersions = versions;
    mergedProjects.push(mergedProject);
  });
  const baseActiveId = base?.activeProjectId || null;
  const activeProjectId = local.activeProjectId !== baseActiveId ? local.activeProjectId : remote.activeProjectId;
  const baseChats = base?.assistantChats || {};
  const localChats = local.assistantChats || {};
  const remoteChats = remote.assistantChats || {};
  const assistantChats = {};
  new Set([...Object.keys(baseChats), ...Object.keys(localChats), ...Object.keys(remoteChats)]).forEach(
    projectId => {
      const baseState = normalizeAssistantChatState(baseChats[projectId]);
      const localState = normalizeAssistantChatState(localChats[projectId]);
      const remoteState = normalizeAssistantChatState(remoteChats[projectId]);
      const baseById = new Map(baseState.chats.map(chat => [chat.id, chat]));
      const localById = new Map(localState.chats.map(chat => [chat.id, chat]));
      const remoteById = new Map(remoteState.chats.map(chat => [chat.id, chat]));
      const chats = [];
      new Set([...baseById.keys(), ...localById.keys(), ...remoteById.keys()]).forEach(chatId => {
        const baseChat = baseById.get(chatId) || null;
        const localChat = localById.get(chatId) || null;
        const remoteChat = remoteById.get(chatId) || null;
        // Merge pin changes independently so pinning cannot overwrite a new reply.
        const localContentChanged = !sameWorkspaceValue(
          localChat && { ...localChat, pinned: false },
          baseChat && { ...baseChat, pinned: false }
        );
        const chosen = localContentChanged ? localChat : remoteChat;
        if (chosen) {
          const pinned = localChat?.pinned !== baseChat?.pinned ? localChat?.pinned : remoteChat?.pinned;
          chats.push({ ...chosen, pinned: pinned === true });
        }
      });
      const localActiveChanged = localState.activeChatId !== baseState.activeChatId;
      const activeCandidate = localActiveChanged ? localState.activeChatId : remoteState.activeChatId;
      const activeChatId = chats.some(chat => chat.id === activeCandidate)
        ? activeCandidate
        : chats.reduce((latest, chat) => (!latest || chat.updatedAt > latest.updatedAt ? chat : latest), null)
            ?.id || null;
      if (chats.length || baseChats[projectId] || localChats[projectId] || remoteChats[projectId]) {
        assistantChats[projectId] = { activeChatId, chats };
      }
    }
  );
  return {
    workspace: { projects: mergedProjects, activeProjectId, assistantChats },
    conflicts,
  };
}
