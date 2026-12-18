import { data, firebaseDatabase, firebaseDatabaseApi, workspace } from "../app/session.js";
import { sanitizeAssistantChats } from "./chat-models.js";
import { loadedSectionsFor, readLocalProjectSection, writeLocalProjectSection } from "./indexed-db.js";
import {
  originalFirebaseSafeKey,
  projectContentReference,
  projectSectionReference,
  workspaceIndexReference,
} from "./keys.js";
import {
  legacyProjectKey,
  loadCachedWorkspaceForRecovery,
  normalizeCloudWorkspace,
  normalizeWorkspaceIndex,
  pendingLegacyProjectPayloads,
  rememberLegacyProjectPayloads,
  workspaceSnapshot,
} from "./local.js";
import {
  hasLegacyProjectContent,
  makeNovel,
  normalizeMonolithicWorkspace,
  normalizeNovel,
  normalizeProjectRecords,
  normalizeProjectSection,
  projectSectionPayload,
  summarizeProject,
} from "./models.js";
import { PROJECT_SECTIONS } from "./schema.js";

export let cloudProjectMetadataRecovered = false;

async function copyCloudProjectSections(user, sourceId, targetId, sectionVersions = {}) {
  for (const section of Object.keys(PROJECT_SECTIONS)) {
    const snapshot = await firebaseDatabaseApi.get(projectSectionReference(user, sourceId, section));
    if (!snapshot.exists()) throw new Error(`ไม่พบข้อมูลส่วน ${section} ของสำเนานิยาย`);
    const value = normalizeProjectSection({ id: targetId }, section, snapshot.val());
    const revision = Number(sectionVersions[section] || 0);
    await firebaseDatabaseApi.set(projectSectionReference(user, targetId, section), value);
    await writeLocalProjectSection(targetId, section, value, user.uid, revision);
  }
}

export async function normalizeCloudWorkspaceIndex(user, value) {
  const currentWorkspace = () => (workspace.projects.length ? workspaceSnapshot() : null);
  const recoverFromCachedProjects = async cachedWorkspace => {
    if (!cachedWorkspace?.projects.length) return null;
    const verified = [];
    for (const project of cachedWorkspace.projects) {
      const snapshot = await firebaseDatabaseApi.get(projectContentReference(user, project.id));
      if (snapshot.exists()) verified.push(project);
    }
    if (!verified.length) return null;
    const activeProjectId = verified.some(project => project.id === cachedWorkspace.activeProjectId)
      ? cachedWorkspace.activeProjectId
      : verified[0].id;
    const recovered = normalizeWorkspaceIndex({
      schemaVersion: 2,
      projects: verified,
      activeProjectId,
      assistantChats: value?.assistantChats
        ? sanitizeAssistantChats(value.assistantChats)
        : cachedWorkspace.assistantChats,
    });
    console.warn("Restoring a malformed cloud project index from the available workspace cache.");
    await firebaseDatabaseApi.set(workspaceIndexReference(user), recovered);
    return recovered;
  };
  const recoverFromCloudContent = async () => {
    const snapshot = await firebaseDatabaseApi.get(
      firebaseDatabaseApi.ref(firebaseDatabase, `users/${user.uid}/workspace/content`)
    );
    if (!snapshot.exists()) return null;
    const content = snapshot.val();
    if (!content || typeof content !== "object" || Array.isArray(content)) {
      throw new Error("ข้อมูลเนื้อหานิยายบนคลาวด์มีรูปแบบไม่ถูกต้อง จึงยังไม่เขียนทับข้อมูลเดิม");
    }
    const recoveredProjects = [];
    for (const [encodedId, sections] of Object.entries(content)) {
      const id = originalFirebaseSafeKey(encodedId);
      if (!id || !sections || typeof sections !== "object" || Array.isArray(sections)) {
        throw new Error("ไม่สามารถอ่านรหัสนิยายจากข้อมูลบนคลาวด์ได้ จึงยังไม่เขียนทับข้อมูลเดิม");
      }
      const project = makeNovel(`นิยายที่กู้คืน ${recoveredProjects.length + 1}`);
      project.id = id;
      project.storageSchema = 2;
      project.sectionVersions = {};
      for (const section of Object.keys(PROJECT_SECTIONS)) {
        const value = sections[section];
        if (!value || typeof value !== "object" || Array.isArray(value)) continue;
        Object.assign(project, normalizeProjectSection(project, section, value));
        project.sectionVersions[section] = 1;
        loadedSectionsFor(id, user.uid).add(section);
      }
      recoveredProjects.push(summarizeProject(project));
    }
    if (!recoveredProjects.length) {
      throw new Error("ไม่พบรายการนิยายที่กู้คืนได้จากเนื้อหาบนคลาวด์ จึงยังไม่เขียนทับข้อมูลเดิม");
    }
    const recovered = normalizeWorkspaceIndex({
      schemaVersion: 2,
      projects: recoveredProjects,
      activeProjectId: recoveredProjects[0].id,
      assistantChats: value?.assistantChats,
    });
    await firebaseDatabaseApi.set(workspaceIndexReference(user), recovered);
    cloudProjectMetadataRecovered = true;
    console.warn(
      "Recovered novel content without its original titles; rename the recovered projects after opening the workspace."
    );
    return recovered;
  };
  let projects = null;
  try {
    projects = normalizeProjectRecords(value?.projects);
  } catch (error) {
    const cachedWorkspace = currentWorkspace() || loadCachedWorkspaceForRecovery(user.uid);
    const recovered = await recoverFromCachedProjects(cachedWorkspace);
    if (recovered) return recovered;
    throw error;
  }
  if (!projects.length) {
    const cachedWorkspace = currentWorkspace() || loadCachedWorkspaceForRecovery(user.uid);
    const recovered = await recoverFromCachedProjects(cachedWorkspace);
    if (recovered) return recovered;
    const recoveredFromContent = await recoverFromCloudContent();
    if (recoveredFromContent) return recoveredFromContent;
  }
  const containsLegacyContent = projects.some(hasLegacyProjectContent);
  if (value?.schemaVersion === 2 && !containsLegacyContent) {
    return normalizeWorkspaceIndex({ ...value, projects });
  }
  rememberLegacyProjectPayloads(projects, user.uid);
  return publishWorkspaceToCloud(user, normalizeCloudWorkspace({ ...value, projects }), user.uid);
}

function cloudWorkspacePayload(value) {
  return {
    ...value,
    assistantChats: Object.entries(sanitizeAssistantChats(value.assistantChats)).map(([projectId, state]) => ({
      projectId,
      ...state,
    })),
  };
}

export function workspaceRootReference(user) {
  return firebaseDatabaseApi.ref(firebaseDatabase, `users/${user.uid}/workspace`);
}

async function readWorkspaceSectionForMigration(project, section, sourceOwner) {
  if (project.storageSchema !== 2) return normalizeProjectSection(project, section, project);
  const localRecord = window.indexedDB ? await readLocalProjectSection(project.id, section, sourceOwner) : null;
  if (localRecord) return localRecord.value;
  const legacy = pendingLegacyProjectPayloads.get(legacyProjectKey(project.id, sourceOwner));
  if (legacy) {
    const values = Object.fromEntries(
      (PROJECT_SECTIONS[section] || [])
        .filter(key => Object.prototype.hasOwnProperty.call(legacy, key))
        .map(key => [key, legacy[key]])
    );
    return normalizeProjectSection(project, section, values);
  }
  if (sourceOwner !== "local") {
    const localLegacy = pendingLegacyProjectPayloads.get(legacyProjectKey(project.id));
    if (localLegacy) {
      const values = Object.fromEntries(
        (PROJECT_SECTIONS[section] || [])
          .filter(key => Object.prototype.hasOwnProperty.call(localLegacy, key))
          .map(key => [key, localLegacy[key]])
      );
      return normalizeProjectSection(project, section, values);
    }
  }
  if (data?.id === project.id && loadedSectionsFor(project.id, sourceOwner).has(section)) {
    return projectSectionPayload(data, section);
  }
  const localFallback =
    sourceOwner !== "local" && window.indexedDB
      ? await readLocalProjectSection(project.id, section, "local")
      : null;
  if (localFallback) return localFallback.value;
  return normalizeProjectSection(project, section, {});
}

async function publishWorkspaceToCloud(user, sourceWorkspace, sourceOwner) {
  const normalized =
    sourceWorkspace.schemaVersion === 2
      ? normalizeWorkspaceIndex(sourceWorkspace)
      : normalizeCloudWorkspace(sourceWorkspace);
  const sourceProjects = new Map(sourceWorkspace.projects.map(project => [project.id, project]));
  const projects = [];
  for (const summary of normalized.projects) {
    const source = sourceProjects.get(summary.id) || summary;
    const project = summarizeProject(source);
    const sectionVersions = { ...project.sectionVersions };
    for (const section of Object.keys(PROJECT_SECTIONS)) {
      const value = await readWorkspaceSectionForMigration(source, section, sourceOwner);
      const revision = Math.max(1, Number(sectionVersions[section] || 0));
      await firebaseDatabaseApi.set(projectSectionReference(user, project.id, section), value);
      await writeLocalProjectSection(project.id, section, value, user.uid, revision);
      sectionVersions[section] = revision;
    }
    projects.push({ ...project, sectionVersions });
  }
  const index = {
    schemaVersion: 2,
    projects,
    activeProjectId: normalized.activeProjectId,
    assistantChats: normalized.assistantChats,
  };
  await firebaseDatabaseApi.set(workspaceIndexReference(user), index);
  return normalizeWorkspaceIndex(index);
}

export async function materializeSplitProject(user, summary, cachedSections) {
  const project = normalizeNovel(summary);
  const sections = await Promise.all(
    Object.keys(PROJECT_SECTIONS).map(async section => {
      const remoteRevision = Number(summary.sectionVersions?.[section] || 0);
      const localRecord = window.indexedDB ? await readLocalProjectSection(project.id, section, user.uid) : null;
      if (localRecord && Number(localRecord.revision || 0) > remoteRevision) {
        return localRecord.value;
      }
      const cached = cachedSections?.child(section);
      const snapshot = cached?.exists()
        ? cached
        : await firebaseDatabaseApi.get(projectSectionReference(user, project.id, section));
      if (snapshot.exists()) return normalizeProjectSection(summary, section, snapshot.val());
      if (localRecord) return localRecord.value;
      const legacy =
        pendingLegacyProjectPayloads.get(legacyProjectKey(project.id, user.uid)) ||
        pendingLegacyProjectPayloads.get(legacyProjectKey(project.id, "local"));
      if (legacy) {
        const value = Object.fromEntries(
          (PROJECT_SECTIONS[section] || [])
            .filter(key => Object.prototype.hasOwnProperty.call(legacy, key))
            .map(key => [key, legacy[key]])
        );
        return normalizeProjectSection(summary, section, value);
      }
      if (remoteRevision > 0) {
        throw new Error(`ไม่พบข้อมูลส่วน ${section} ของนิยาย “${summary.title || "นิยายไม่มีชื่อ"}” จึงยังไม่เขียนทับข้อมูลคลาวด์`);
      }
      return {};
    })
  );
  Object.assign(project, ...sections);
  ["storageSchema", "sectionVersions", "characterCount", "checklistStatus", "chapterIndex"].forEach(
    key => delete project[key]
  );
  return normalizeNovel(project);
}

export async function materializeCachedProject(user, source) {
  if (source.storageSchema !== 2 || hasLegacyProjectContent(source)) return normalizeNovel(source);
  const project = normalizeNovel(source);
  for (const section of Object.keys(PROJECT_SECTIONS)) {
    Object.assign(project, await readWorkspaceSectionForMigration(source, section, user.uid));
  }
  ["storageSchema", "sectionVersions", "characterCount", "checklistStatus", "chapterIndex"].forEach(
    key => delete project[key]
  );
  return normalizeNovel(project);
}

export async function materializeCachedWorkspace(user, cached) {
  const splitCache =
    cached.schemaVersion === 2 &&
    normalizeProjectRecords(cached.projects).some(
      project => project.storageSchema === 2 && !hasLegacyProjectContent(project)
    );
  const workspaceValue = splitCache ? normalizeWorkspaceIndex(cached) : normalizeMonolithicWorkspace(cached);
  const projects = [];
  for (const project of workspaceValue.projects) {
    projects.push(await materializeCachedProject(user, project));
  }
  return {
    projects,
    activeProjectId: projects.some(project => project.id === workspaceValue.activeProjectId)
      ? workspaceValue.activeProjectId
      : null,
    assistantChats: sanitizeAssistantChats(workspaceValue.assistantChats),
  };
}

export function resetMetadataRecovery() {
  cloudProjectMetadataRecovered = false;
}
