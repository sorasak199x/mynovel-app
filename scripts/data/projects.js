import {
  authenticatedUser,
  cloudWorkspaceLoaded,
  data,
  firebaseDatabaseApi,
  libraryStore,
  workspace,
} from "../app/session.js";
import {
  loadedSectionsFor,
  projectSectionKey,
  readLocalProjectSection,
  writeLocalProjectSection,
} from "./indexed-db.js";
import { projectSectionReference } from "./keys.js";
import { legacyProjectKey, pendingLegacyProjectPayloads } from "./local.js";
import { makeNovel, normalizeProjectSection, splitStoredPhraseTags } from "./models.js";
import { PAGE_PROJECT_SECTIONS, PROJECT_SECTIONS } from "./schema.js";

export async function readProjectSection(project, section) {
  const owner = authenticatedUser?.uid || "local";
  const key = projectSectionKey(project.id, section, owner);
  let record = await readLocalProjectSection(project.id, section, owner);
  const remoteRevision = Number(project.sectionVersions?.[section] || 0);
  if (
    authenticatedUser &&
    firebaseDatabaseApi &&
    cloudWorkspaceLoaded &&
    remoteRevision > (record?.revision || 0)
  ) {
    const snapshot = await firebaseDatabaseApi.get(
      projectSectionReference(authenticatedUser, project.id, section)
    );
    const remoteValue = snapshot.exists() ? snapshot.val() : null;
    if (remoteValue && typeof remoteValue === "object") {
      const value = normalizeProjectSection(project, section, remoteValue);
      await writeLocalProjectSection(project.id, section, value, owner, remoteRevision);
      record = { key, projectId: project.id, section, value, revision: remoteRevision };
    }
  }
  if (record) {
    if (section === "phrases" && splitStoredPhraseTags(record.value?.phraseLibrary)) {
      await writeLocalProjectSection(project.id, section, record.value, owner, record.revision);
    }
    return record.value;
  }
  const legacy = pendingLegacyProjectPayloads.get(legacyProjectKey(project.id, owner));
  const legacyValue = legacy
    ? Object.fromEntries(
        (PROJECT_SECTIONS[section] || [])
          .filter(key => Object.prototype.hasOwnProperty.call(legacy, key))
          .map(key => [key, legacy[key]])
      )
    : {};
  const value = normalizeProjectSection(project, section, legacyValue);
  await writeLocalProjectSection(project.id, section, value, owner, remoteRevision);
  return value;
}

export async function ensureActiveProjectSections(projectId, sections) {
  if (!data || data.id !== projectId) throw new Error("นิยายที่กำลังโหลดไม่ใช่นิยายที่เปิดอยู่");
  if (libraryStore) {
    const project = data;
    await libraryStore.hydrate(project, sections);
    if (project !== data) throw new Error("เปลี่ยนนิยายระหว่างโหลดข้อมูล");
    return project;
  }
  const loaded = loadedSectionsFor(projectId);
  if (data.storageSchema !== 2) {
    Object.keys(PROJECT_SECTIONS).forEach(section => loaded.add(section));
    return data;
  }
  const project = workspace.projects.find(item => item.id === projectId) || data;
  const missing = sections.filter(section => !loaded.has(section));
  try {
    const values = await Promise.all(missing.map(section => readProjectSection(project, section)));
    if (data?.id !== projectId) throw new Error("เปลี่ยนนิยายระหว่างกำลังโหลดข้อมูล");
    missing.forEach((section, index) => {
      const value = values[index];
      Object.assign(data, value);
      if (section === "characters") project.characterCount = data.characters.length;
      if (section === "chapters")
        project.chapterIndex = data.chapters.map(chapter => ({ id: chapter.id, title: chapter.title || "" }));
      if (project !== data) Object.assign(project, value);
    });
    missing.forEach(section => loaded.add(section));
  } catch (error) {
    missing.forEach(section => loaded.delete(section));
    throw error;
  }
  return data;
}

// Return a promise only for sections that need I/O. A fully loaded project
// can be displayed immediately without another visit to the store.
export function prepareProjectPage(page) {
  if (!data) return;
  const row = libraryStore?.rows.get(data);
  if (row && !data.characters) Object.assign(data, { ...makeNovel(data.title), ...data });
  if (!data.id || (!row && data.storageSchema !== 2)) return;
  const required = PAGE_PROJECT_SECTIONS[page] || [];
  const loaded = row ? row.loaded : loadedSectionsFor(data.id);
  if (required.some(section => !loaded.has(section))) {
    return ensureActiveProjectSections(data.id, required);
  }
}
