import { authenticatedUser } from "../app/session.js";
import { PROJECT_DATA_DB_NAME, PROJECT_DATA_DB_VERSION, PROJECT_DATA_STORE } from "./schema.js";

let projectDataDatabasePromise = null;
let projectSectionCache = new Map();

// Restore points can include entire native maps. Keep them on disk, not
// permanently in the session cache, and read the latest copy across tabs.
function cacheSection(projectId, section) {
  return projectId !== "v3-record" && projectId !== "v3-draft" && !String(section).startsWith("ai-undo-");
}

export function openProjectDataDatabase() {
  if (projectDataDatabasePromise) return projectDataDatabasePromise;
  if (!window.indexedDB) return Promise.reject(new Error("เบราว์เซอร์นี้ไม่รองรับ IndexedDB สำหรับเก็บข้อมูลนิยายขนาดใหญ่"));
  projectDataDatabasePromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(PROJECT_DATA_DB_NAME, PROJECT_DATA_DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(PROJECT_DATA_STORE)) {
        database.createObjectStore(PROJECT_DATA_STORE, { keyPath: "key" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("เปิดฐานข้อมูลในเครื่องไม่สำเร็จ"));
    request.onblocked = () => reject(new Error("ฐานข้อมูลในเครื่องกำลังถูกใช้งานในแท็บอื่น"));
  });
  return projectDataDatabasePromise;
}

export function projectSectionKey(projectId, section, uid = authenticatedUser?.uid || "local") {
  return `${uid}:${projectId}:${section}`;
}

export async function readLocalProjectSection(projectId, section, uid = authenticatedUser?.uid || "local") {
  const key = projectSectionKey(projectId, section, uid);
  if (projectSectionCache.has(key)) return projectSectionCache.get(key);
  const database = await openProjectDataDatabase();
  const record = await new Promise((resolve, reject) => {
    const transaction = database.transaction(PROJECT_DATA_STORE, "readonly");
    const request = transaction.objectStore(PROJECT_DATA_STORE).get(key);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error || new Error("อ่านข้อมูลนิยายจากเครื่องไม่สำเร็จ"));
  });
  if (record && cacheSection(projectId, section)) projectSectionCache.set(key, record);
  return record;
}

export async function writeLocalProjectSection(
  projectId,
  section,
  value,
  uid = authenticatedUser?.uid || "local",
  revision = 0
) {
  const key = projectSectionKey(projectId, section, uid);
  const database = await openProjectDataDatabase();
  const record = { key, projectId, section, value, revision, updatedAt: Date.now() };
  await new Promise((resolve, reject) => {
    const transaction = database.transaction(PROJECT_DATA_STORE, "readwrite");
    transaction.objectStore(PROJECT_DATA_STORE).put(record);
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error || new Error("บันทึกข้อมูลนิยายลงเครื่องไม่สำเร็จ"));
    transaction.onabort = () => reject(transaction.error || new Error("บันทึกข้อมูลนิยายลงเครื่องถูกยกเลิก"));
  });
  if (cacheSection(projectId, section)) projectSectionCache.set(key, record);
}

export async function deleteLocalProjectSections(projectId, uid = authenticatedUser?.uid || "local") {
  const database = await openProjectDataDatabase();
  await new Promise((resolve, reject) => {
    const transaction = database.transaction(PROJECT_DATA_STORE, "readwrite");
    const store = transaction.objectStore(PROJECT_DATA_STORE);
    const request = store.openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      if (cursor.value.projectId === projectId && cursor.key.startsWith(`${uid}:`)) cursor.delete();
      cursor.continue();
    };
    request.onerror = () => reject(request.error || new Error("ลบข้อมูลนิยายจากเครื่องไม่สำเร็จ"));
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error || new Error("ลบข้อมูลนิยายจากเครื่องไม่สำเร็จ"));
  });
  for (const key of [...projectSectionCache.keys()]) {
    if (key.startsWith(`${uid}:${projectId}:`)) projectSectionCache.delete(key);
  }
  projectSectionCache.delete(`loaded:${uid}:${projectId}`);
}

export function loadedSectionsFor(projectId, owner = authenticatedUser?.uid || "local") {
  const key = `loaded:${owner}:${projectId}`;
  if (!projectSectionCache.has(key)) projectSectionCache.set(key, new Set());
  return projectSectionCache.get(key);
}
