import { authenticatedUser, firebaseDatabaseApi } from "../../app/session.js";
import {
  captureChapterWordAccount,
  chapterWordCloudDatabaseReady,
  chapterWordCloudMetadataFromValue,
  chapterWordCloudMetadataRef,
  chapterWordDriveReady,
  chapterWordDriveSetupMessage,
  deleteChapterWordDriveFile,
  downloadChapterWordFileFromDrive,
  renameChapterWordDriveFile,
  uploadChapterWordFileToDrive,
} from "./drive.js";
import {
  chapterWordArchiveTransactionDone,
  deleteLocalChapterWordArchiveFile,
  listLocalChapterWordArchiveFiles,
  matchesWordArchiveOwner,
  openChapterWordArchiveDatabase,
  updateLocalChapterWordArchiveFile,
} from "./local.js";
import { $ } from "../../ui/dom.js";

export async function listChapterWordArchiveFiles(novelId) {
  const assertSession = captureChapterWordAccount();
  const localFiles = (await listLocalChapterWordArchiveFiles(novelId, authenticatedUser?.uid ?? null)).map(file => ({
    ...file,
    cloudSynced: false,
  }));
  assertSession();
  if (!chapterWordCloudDatabaseReady()) return localFiles;
  try {
    const snapshot = await firebaseDatabaseApi.get(chapterWordCloudMetadataRef(novelId));
    assertSession();
    if (!snapshot.exists()) return localFiles;
    const value = snapshot.val();
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error("รายการไฟล์ Word ในบัญชี Google มีรูปแบบไม่ถูกต้อง");
    }
    const localById = new Map(localFiles.map(file => [file.id, file]));
    const cloudFiles = Object.entries(value).map(([fileId, metadata]) => {
      const cloudFile = chapterWordCloudMetadataFromValue(novelId, fileId, metadata);
      const localFile = localById.get(fileId);
      if (localFile?.cloudPendingSync) return localFile;
      return {
        ...cloudFile,
        hasBlob: Boolean(localFile?.hasBlob),
        cloudPendingSync: false,
      };
    });
    const cloudIds = new Set(cloudFiles.map(file => file.id));
    return [...cloudFiles, ...localFiles.filter(file => !cloudIds.has(file.id))].sort(
      (left, right) => right.createdAt - left.createdAt || left.name.localeCompare(right.name, "th")
    );
  } catch (error) {
    assertSession();
    console.error("Could not load cloud chapter Word archive:", error);
    const status = $("#chapter-word-archive-status");
    if (status)
      status.textContent = `เชื่อมรายการไฟล์ในบัญชี Google ไม่สำเร็จ กำลังแสดงไฟล์ในเครื่อง: ${error.message || "ลองรีเฟรชหน้า"}`;
    return localFiles;
  }
}

const pendingCloudWrites = new Map();

export async function saveChapterWordArchiveFile(record, { uploadBlob = true } = {}) {
  const assertSession = captureChapterWordAccount();
  const ownerUid = authenticatedUser?.uid ?? null;
  const renameOnly =
    !uploadBlob || !(record.blob instanceof Blob) || (record.cloudPendingSync && record.contentPendingSync === false);
  const pending = await updateLocalChapterWordArchiveFile(record.id, local => {
    assertSession();
    if (!matchesWordArchiveOwner(local, ownerUid) || !matchesWordArchiveOwner(record, ownerUid))
      throw new Error("ไฟล์ Word ในเครื่องนี้อยู่ในบัญชีอื่น");
    if (local && local.novelId !== record.novelId) throw new Error("ไฟล์นี้อยู่ในนิยายเรื่องอื่น");
    if (uploadBlob && record.archiveRevision && record.archiveRevision !== local?.archiveRevision)
      throw new Error("ไฟล์ Word มีการเปลี่ยนแปลง กรุณาซิงก์อีกครั้ง");
    // A rename can start from an old dialog snapshot. Change only the latest copy's name.
    const source = renameOnly ? local || record : record;
    if (!(source.blob instanceof Blob)) return null;
    return {
      ...source,
      ownerUid,
      name: record.name,
      size: source.blob.size,
      archiveRevision: createChapterWordArchiveId(),
      cloudSynced: false,
      cloudPendingSync: true,
      // Older cache entries have only cloudPendingSync. Treat them as unsent content.
      contentPendingSync: !renameOnly || (source.contentPendingSync ?? source.cloudPendingSync ?? !source.cloudSynced),
    };
  });
  assertSession();
  if (!chapterWordDriveReady()) {
    if (!pending) throw new Error(chapterWordDriveSetupMessage());
    return { cloudSynced: false };
  }

  // Persist edits immediately above, but never let two uploads to one Drive file race.
  const previous = pendingCloudWrites.get(record.id);
  const write = (previous || Promise.resolve()).then(() =>
    syncChapterWordArchiveFile(pending || record, renameOnly, assertSession)
  );
  const settled = write.catch(() => {});
  pendingCloudWrites.set(record.id, settled);
  try {
    return await write;
  } finally {
    if (pendingCloudWrites.get(record.id) === settled) pendingCloudWrites.delete(record.id);
  }
}

async function syncChapterWordArchiveFile(record, renameOnly, assertSession) {
  assertSession();
  if (!chapterWordDriveReady()) throw new Error(chapterWordDriveSetupMessage());
  const metadataRef = chapterWordCloudMetadataRef(record.novelId, record.id);
  const currentSnapshot = await firebaseDatabaseApi.get(metadataRef);
  assertSession();
  const current = currentSnapshot.exists()
    ? chapterWordCloudMetadataFromValue(record.novelId, record.id, currentSnapshot.val())
    : null;
  if (renameOnly) {
    if (!current) {
      if (!record.blob) throw new Error("ไม่พบไฟล์ อาจถูกลบไปแล้ว");
      return { cloudSynced: false };
    }
    await renameChapterWordDriveFile(current.driveFileId, record.name);
    assertSession();
    const metadata = { ...currentSnapshot.val(), name: record.name, updatedAt: Date.now() };
    await firebaseDatabaseApi.set(metadataRef, metadata);
    assertSession();
    if (!record.blob) return { cloudSynced: true };
    if (record.contentPendingSync) return { cloudSynced: false };
    // A newer remote version must still invalidate a stale cached blob on open.
    const sameVersion = current.driveFileId === record.driveFileId && current.updatedAt === record.updatedAt;
    return markChapterWordArchiveSynced(record, sameVersion ? { updatedAt: metadata.updatedAt } : {});
  }
  if (record.blob.size > MAX_CHAPTER_WORD_FILE_SIZE) {
    throw new Error("ไฟล์ Word มีขนาดเกินขีดจำกัด 100 MB");
  }
  const uploaded = await uploadChapterWordFileToDrive(record, current);
  assertSession();
  const metadata = {
    id: record.id,
    novelId: record.novelId,
    name: record.name,
    type: record.type || record.blob.type || "application/octet-stream",
    size: record.blob.size,
    createdAt: record.createdAt,
    driveFileId: uploaded.driveFileId,
    updatedAt: Date.now(),
  };
  try {
    await firebaseDatabaseApi.set(metadataRef, metadata);
  } catch (error) {
    assertSession();
    if (!current && !record.driveFileId) {
      let cleanupError = null;
      try {
        await deleteChapterWordDriveFile(uploaded.driveFileId);
      } catch (errorDuringCleanup) {
        cleanupError = errorDuringCleanup;
        console.error("Could not remove an unlinked Drive upload:", cleanupError);
      }
      if (cleanupError) {
        throw new Error(
          `บันทึกรายการไฟล์ไม่สำเร็จ (${error.message || "เกิดข้อผิดพลาด"}) และลบไฟล์ที่อัปโหลดไม่สำเร็จ (${cleanupError.message || "เกิดข้อผิดพลาด"})`
        );
      }
    }
    throw error;
  }
  assertSession();
  return markChapterWordArchiveSynced(record, metadata);
}

async function markChapterWordArchiveSynced(record, metadata) {
  try {
    const saved = await updateLocalChapterWordArchiveFile(record.id, local => {
      if (local?.archiveRevision !== record.archiveRevision || !matchesWordArchiveOwner(local, record.ownerUid))
        return null;
      return { ...local, ...metadata, cloudPendingSync: false, contentPendingSync: false, cloudSynced: true };
    });
    return { cloudSynced: saved?.archiveRevision === record.archiveRevision, cacheWarning: null };
  } catch (error) {
    console.error("Could not update the local Word sync marker:", error);
    return { cloudSynced: true, cacheWarning: error };
  }
}

export async function loadChapterWordArchiveFile(novelId, fileId) {
  const assertSession = captureChapterWordAccount();
  const ownerUid = authenticatedUser?.uid ?? null;
  const database = await openChapterWordArchiveDatabase();
  const request = database.transaction("files", "readonly").objectStore("files").get(fileId);
  const local = await new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  assertSession();
  let file = local?.novelId === novelId && matchesWordArchiveOwner(local, ownerUid) ? local : null;
  if (file?.cloudPendingSync && file.blob instanceof Blob) return file;
  if (chapterWordCloudDatabaseReady()) {
    try {
      const snap = await firebaseDatabaseApi.get(chapterWordCloudMetadataRef(novelId, fileId));
      if (snap.exists() && !file?.cloudPendingSync) {
        const remote = chapterWordCloudMetadataFromValue(novelId, fileId, snap.val());
        if (!file || file.driveFileId !== remote.driveFileId || file.updatedAt !== remote.updatedAt) {
          if (chapterWordDriveReady() || !file?.blob) file = remote;
        }
      }
    } catch (error) {
      if (!file) throw error;
    }
  }
  assertSession();
  if (!file) throw new Error("ไม่พบไฟล์ อาจถูกลบไปแล้ว");
  if (file.blob instanceof Blob) return file;
  if (!file.cloudSynced) throw new Error("ไม่พบข้อมูลไฟล์ในเบราว์เซอร์");
  if (!chapterWordDriveReady()) throw new Error(chapterWordDriveSetupMessage());
  const blob = await downloadChapterWordFileFromDrive(file.driveFileId);
  assertSession();
  const loadedFile = {
    ...file,
    ownerUid,
    blob,
    archiveRevision: createChapterWordArchiveId(),
    cloudSynced: true,
    cloudPendingSync: false,
  };
  let cached;
  try {
    cached = await updateLocalChapterWordArchiveFile(fileId, latest => {
      assertSession();
      if (
        !matchesWordArchiveOwner(latest, ownerUid) ||
        (latest && latest.novelId !== novelId) ||
        latest?.cloudPendingSync ||
        latest?.archiveRevision !== local?.archiveRevision ||
        Boolean(latest) !== Boolean(local)
      )
        return null;
      return loadedFile;
    });
  } catch (error) {
    assertSession();
    console.error("Could not cache downloaded chapter Word file:", error);
    return { ...loadedFile, cacheWarning: error };
  }
  assertSession();
  if (!cached) throw new Error("ไม่พบไฟล์ อาจถูกลบไปแล้ว");
  if (cached.novelId !== novelId || !matchesWordArchiveOwner(cached, ownerUid)) return loadedFile;
  return cached;
}

export async function deleteChapterWordArchiveFile(id, novelId) {
  const assertSession = captureChapterWordAccount();
  const ownerUid = authenticatedUser?.uid ?? null;
  if (chapterWordCloudDatabaseReady()) {
    const metadataRef = chapterWordCloudMetadataRef(novelId, id);
    const snapshot = await firebaseDatabaseApi.get(metadataRef);
    assertSession();
    if (snapshot.exists()) {
      if (!chapterWordDriveReady()) throw new Error(chapterWordDriveSetupMessage());
      const cloudFile = chapterWordCloudMetadataFromValue(novelId, id, snapshot.val());
      await deleteChapterWordDriveFile(cloudFile.driveFileId);
      assertSession();
      await firebaseDatabaseApi.remove(metadataRef);
    }
  }
  assertSession();
  await deleteLocalChapterWordArchiveFile(id, novelId, ownerUid);
}

export async function deleteChapterWordArchiveFilesForNovel(novelId) {
  const assertSession = captureChapterWordAccount();
  const ownerUid = authenticatedUser?.uid ?? null;
  if (chapterWordCloudDatabaseReady()) {
    const metadataRef = chapterWordCloudMetadataRef(novelId);
    const snapshot = await firebaseDatabaseApi.get(metadataRef);
    assertSession();
    if (snapshot.exists()) {
      const value = snapshot.val();
      if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new Error("รายการไฟล์ Word บนคลาวด์มีรูปแบบไม่ถูกต้อง");
      }
      const cloudFiles = Object.entries(value).map(([fileId, metadata]) =>
        chapterWordCloudMetadataFromValue(novelId, fileId, metadata)
      );
      if (cloudFiles.length && !chapterWordDriveReady()) {
        throw new Error(chapterWordDriveSetupMessage());
      }
      await Promise.all(cloudFiles.map(file => deleteChapterWordDriveFile(file.driveFileId)));
      assertSession();
      await firebaseDatabaseApi.remove(metadataRef);
    }
  }
  const database = await openChapterWordArchiveDatabase();
  assertSession();
  const transaction = database.transaction(["files", "headers"], "readwrite");
  const done = chapterWordArchiveTransactionDone(transaction);
  const request = transaction.objectStore("files").index("novelId").openCursor(IDBKeyRange.only(novelId));
  request.onsuccess = () => {
    const cursor = request.result;
    if (cursor) {
      if (matchesWordArchiveOwner(cursor.value, ownerUid)) {
        transaction.objectStore("headers").delete(cursor.primaryKey);
        cursor.delete();
      }
      cursor.continue();
    }
  };
  await done;
}

export function formatChapterWordFileSize(size) {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

export const MAX_CHAPTER_WORD_FILE_SIZE = 100 * 1024 * 1024;

export function createChapterWordArchiveId() {
  return typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `word-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
