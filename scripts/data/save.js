import { authenticatedUser, cloudWorkspaceLoaded, data, libraryStore, workspace } from "../app/session.js";
import { workspaceSnapshot } from "./local.js";
import { hasLegacyProjectContent, normalizeProjectSection } from "./models.js";
import { ACCOUNT_CACHE_PREFIX, PROJECT_INDEX_KEY, PROJECT_SECTIONS, STORAGE_KEY } from "./schema.js";

const LOCAL_MAX_WAIT_MS = 2000;
const CLOUD_SAVE_IDLE_MS = 15000;
let pendingLocal;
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
    return true;
  } catch (error) {
    console.error("Could not cache novel workspace locally:", error);
    setStatus("ซิงก์คลาวด์แล้ว แต่บันทึกในเครื่องไม่สำเร็จ");
    return false;
  }
}

function takeLocalBatch() {
  const batch = pendingLocal;
  if (!batch) return;
  pendingLocal = null;
  clearTimeout(batch.idle);
  clearTimeout(batch.deadline);
  return batch;
}

export async function flushLocalWorkspaceChanges() {
  const batch = takeLocalBatch();
  const store = libraryStore;
  const revision = store?.editRevision;
  let success = false;
  try {
    const saved = store ? await store.draft() : cacheWorkspaceLocally();
    if (store !== libraryStore) return false;
    if (revision === store?.editRevision) {
      if (store && !saved) setStatus("เก็บร่างในเครื่องไม่ได้—รอซิงก์คลาวด์");
      else if (saved && authenticatedUser) setStatus("บันทึกในเครื่องแล้ว—รอซิงก์คลาวด์");
      else if (saved && data) setStatus("บันทึกในเครื่องแล้ว");
    }
    success = Boolean(saved);
    return success;
  } catch (error) {
    if (store === libraryStore && revision === store?.editRevision) {
      console.error("Could not save split novel data locally:", error);
      setStatus(`บันทึกไม่สำเร็จ: ${error.message || "กรุณาตรวจสอบพื้นที่จัดเก็บ"}`);
    }
    throw error;
  } finally {
    batch?.resolve(success);
  }
}

export async function flushPendingWorkspaceSave() {
  const store = libraryStore;
  clearTimeout(cloudSaveTimer);
  cloudSaveTimer = null;
  if (pendingLocal) await flushLocalWorkspaceChanges();
  if (store && store === libraryStore) await queueCloudWorkspaceSave();
}

export function queueCloudWorkspaceSave() {
  const store = libraryStore;
  if (!store || !cloudWorkspaceLoaded) return Promise.resolve();
  return store.enqueue(() => store.commit());
}

export function savePendingDraft() {
  if (!pendingLocal) return;
  // flushLocalWorkspaceChanges reports errors and resolves any waiting UI.
  void flushLocalWorkspaceChanges().catch(() => {});
}

function scheduleWorkspaceSave(delay = 250) {
  if (authenticatedUser && !cloudWorkspaceLoaded) return Promise.resolve(false);
  const store = libraryStore;
  if (store) store.editRevision++;
  if (!pendingLocal) {
    const batch = { deadline: window.setTimeout(savePendingDraft, LOCAL_MAX_WAIT_MS) };
    batch.saved = new Promise(resolve => { batch.resolve = resolve; });
    pendingLocal = batch;
  }
  clearTimeout(pendingLocal.idle);
  pendingLocal.idle = window.setTimeout(savePendingDraft, delay);
  if (authenticatedUser) {
    clearTimeout(cloudSaveTimer);
    cloudSaveTimer = window.setTimeout(async () => {
      cloudSaveTimer = null;
      try {
        if (pendingLocal) await flushLocalWorkspaceChanges();
        if (!authenticatedUser || store !== libraryStore) return;
        setStatus("กำลังซิงก์...");
        await queueCloudWorkspaceSave();
      } catch (error) {
        if (store) store.error(error);
        else reportError(error);
      }
    }, CLOUD_SAVE_IDLE_MS);
  }
  return pendingLocal.saved;
}

export function persistProjectSectionChange(projectId, section, value, delay = 250) {
  if (!PROJECT_SECTIONS[section]) throw new RangeError(`Unknown project section: ${section}`);
  const project = workspace.projects.find(item => item.id === projectId);
  if (!project) return Promise.resolve(false);
  const normalized = libraryStore ? value : normalizeProjectSection(project, section, value);
  Object.assign(project, normalized);
  if (data?.id === projectId) Object.assign(data, normalized);
  libraryStore?.markSectionChanged(project, section);
  return scheduleWorkspaceSave(delay);
}

// Scope edits at the source, not by the page visible when a timer fires.
export function sectionSaver(section) {
  if (!Object.hasOwn(PROJECT_SECTIONS, section)) throw new RangeError(`Unknown section: ${section}`);
  return delay => save(delay, section);
}

export function save(delay = 250, section) {
  if (authenticatedUser && !cloudWorkspaceLoaded) return;
  if (data) {
    const index = workspace.projects.findIndex(project => project.id === data.id);
    if (index >= 0) workspace.projects[index] = data;
    if (section !== "chat" && section !== "catalog") libraryStore?.markSectionChanged(data, section);
    if (!section || section === "chat") libraryStore?.markChatChanged(data.id);
  }
  scheduleWorkspaceSave(delay);
  setStatus(authenticatedUser ? "กำลังบันทึกในเครื่อง..." : "กำลังบันทึก…");
}

export function cancelPendingSaves() {
  takeLocalBatch()?.resolve(false);
  clearTimeout(cloudSaveTimer);
  cloudSaveTimer = null;
}

// Auth can also change from another tab, bypassing our sign-out button.
// Capture the outgoing account synchronously, then keep its draft slot locked
// only until its own local writes have finished.
export function detachWorkspaceSaves() {
  const store = libraryStore;
  if (store && pendingLocal) {
    void flushLocalWorkspaceChanges().catch(error => console.error("Could not save outgoing draft:", error));
  }
  cancelPendingSaves();
  if (store) void store.draftQueue.then(() => store.releaseSlot?.());
}
