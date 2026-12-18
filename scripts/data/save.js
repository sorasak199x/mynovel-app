import { authenticatedUser, cloudWorkspaceLoaded, data, libraryStore, workspace } from "../app/session.js";
import { workspaceSnapshot } from "./local.js";
import { hasLegacyProjectContent, normalizeProjectSection } from "./models.js";
import { ACCOUNT_CACHE_PREFIX, PROJECT_INDEX_KEY, PROJECT_SECTIONS, STORAGE_KEY } from "./schema.js";

let saveTimer;
let cloudSaveTimer;
let setStatus = () => {};
let reportError = error => console.error(error);

export function configureSaveFeedback(status, error) {
  setStatus = status;
  reportError = error;
}

export function cacheWorkspaceLocally() {
  if (libraryStore) return;
  if (authenticatedUser && !cloudWorkspaceLoaded) return;
  try {
    const snapshot = workspaceSnapshot();
    const cacheKey = authenticatedUser ? ACCOUNT_CACHE_PREFIX + authenticatedUser.uid : STORAGE_KEY;
    localStorage.setItem(cacheKey, JSON.stringify(snapshot));
    if (!workspace.projects.some(project => project.storageSchema === 2 && !hasLegacyProjectContent(project))) {
      localStorage.removeItem(PROJECT_INDEX_KEY);
    }
  } catch (error) {
    console.error("Could not cache novel workspace locally:", error);
    setStatus("ซิงก์คลาวด์แล้ว แต่บันทึกในเครื่องไม่สำเร็จ");
  }
}

async function flushLocalWorkspaceChanges() {
  if (libraryStore) {
    const store = libraryStore;
    await store.enqueue(() => store.draft());
  }
  cacheWorkspaceLocally();
  if (authenticatedUser) setStatus("บันทึกในเครื่องแล้ว—รอซิงก์คลาวด์");
  else if (data) setStatus("บันทึกในเครื่องแล้ว");
}

export async function flushPendingWorkspaceSave() {
  const localSavePending = Boolean(saveTimer);
  cancelPendingSaves();
  if (localSavePending) await flushLocalWorkspaceChanges();
  if (authenticatedUser) {
    await queueCloudWorkspaceSave();
  }
}

export function queueCloudWorkspaceSave() {
  const store = libraryStore;
  if (!store || !cloudWorkspaceLoaded) return Promise.resolve();
  return store.enqueue(() => store.commit());
}

const CLOUD_SAVE_IDLE_MS = 15000;

function scheduleWorkspaceSave(delay = 250) {
  if (authenticatedUser && !cloudWorkspaceLoaded) return;
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    saveTimer = null;
    void flushLocalWorkspaceChanges().catch(error => {
      console.error("Could not save split novel data locally:", error);
      setStatus(`บันทึกไม่สำเร็จ: ${error.message || "กรุณาตรวจสอบพื้นที่จัดเก็บ"}`);
    });
  }, delay);
  if (authenticatedUser) {
    clearTimeout(cloudSaveTimer);
    cloudSaveTimer = window.setTimeout(async () => {
      cloudSaveTimer = null;
      if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
        await flushLocalWorkspaceChanges();
      }
      if (!authenticatedUser) return;
      setStatus("กำลังซิงก์...");
      try {
        await queueCloudWorkspaceSave();
      } catch (error) {
        if (libraryStore) libraryStore.error(error);
        else reportError(error);
      }
    }, CLOUD_SAVE_IDLE_MS);
  }
}

export function persistProjectSectionChange(projectId, section, value, delay = 250) {
  if (!PROJECT_SECTIONS[section]) throw new RangeError(`Unknown project section: ${section}`);
  const project = workspace.projects.find(item => item.id === projectId);
  if (!project) return;
  const normalized = libraryStore ? value : normalizeProjectSection(project, section, value);
  Object.assign(project, normalized);
  if (data?.id === projectId) Object.assign(data, normalized);
  scheduleWorkspaceSave(delay);
}

export function save(delay = 250) {
  if (authenticatedUser && !cloudWorkspaceLoaded) return;
  if (data) {
    const index = workspace.projects.findIndex(project => project.id === data.id);
    if (index >= 0) workspace.projects[index] = data;
  }
  scheduleWorkspaceSave(delay);
  setStatus(authenticatedUser ? "กำลังบันทึกในเครื่อง..." : "กำลังบันทึก…");
}

export function cancelPendingSaves() {
  clearTimeout(saveTimer);
  saveTimer = null;
  clearTimeout(cloudSaveTimer);
  cloudSaveTimer = null;
}
