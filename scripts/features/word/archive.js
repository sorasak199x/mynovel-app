import { firebaseDatabaseApi } from "../../app/session.js";
import {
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
  openChapterWordArchiveDatabase,
  saveLocalChapterWordArchiveFile,
} from "./local.js";
import { $ } from "../../ui/dom.js";

export async function listChapterWordArchiveFiles(novelId) {
  const localFiles = (await listLocalChapterWordArchiveFiles(novelId)).map(file => ({
    ...file,
    cloudSynced: false,
  }));
  if (!chapterWordCloudDatabaseReady()) return localFiles;
  try {
    const snapshot = await firebaseDatabaseApi.get(chapterWordCloudMetadataRef(novelId));
    if (!snapshot.exists()) return localFiles;
    const value = snapshot.val();
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error("รายการไฟล์ Word ในบัญชี Google มีรูปแบบไม่ถูกต้อง");
    }
    const localById = new Map(localFiles.map(file => [file.id, file]));
    const cloudFiles = Object.entries(value).map(([fileId, metadata]) => {
      const cloudFile = chapterWordCloudMetadataFromValue(novelId, fileId, metadata);
      const localFile = localById.get(fileId);
      return {
        ...cloudFile,
        hasBlob: Boolean(localFile?.hasBlob),
        cloudPendingSync: Boolean(localFile?.cloudPendingSync),
        cloudSynced: !localFile?.cloudPendingSync,
      };
    });
    const cloudIds = new Set(cloudFiles.map(file => file.id));
    return [...cloudFiles, ...localFiles.filter(file => !cloudIds.has(file.id))].sort(
      (left, right) => right.createdAt - left.createdAt || left.name.localeCompare(right.name, "th")
    );
  } catch (error) {
    console.error("Could not load cloud chapter Word archive:", error);
    const status = $("#chapter-word-archive-status");
    if (status)
      status.textContent = `เชื่อมรายการไฟล์ในบัญชี Google ไม่สำเร็จ กำลังแสดงไฟล์ในเครื่อง: ${error.message || "ลองรีเฟรชหน้า"}`;
    return localFiles;
  }
}

export async function saveChapterWordArchiveFile(record, { uploadBlob = true } = {}) {
  const hasBlob = record.blob instanceof Blob;
  if (hasBlob) await saveLocalChapterWordArchiveFile({ ...record, cloudPendingSync: true });
  if (!chapterWordCloudDatabaseReady()) return { cloudSynced: false };
  const metadataRef = chapterWordCloudMetadataRef(record.novelId, record.id);
  if (!uploadBlob || !hasBlob) {
    const currentSnapshot = await firebaseDatabaseApi.get(metadataRef);
    if (!currentSnapshot.exists()) return { cloudSynced: false };
    const current = chapterWordCloudMetadataFromValue(record.novelId, record.id, currentSnapshot.val());
    await renameChapterWordDriveFile(current.driveFileId, record.name);
    await firebaseDatabaseApi.set(metadataRef, {
      id: current.id,
      novelId: current.novelId,
      name: record.name,
      type: record.type || current.type,
      size: Number.isFinite(record.size) ? record.size : current.size,
      createdAt: current.createdAt,
      driveFileId: current.driveFileId,
      updatedAt: Date.now(),
    });
    let cacheWarning = null;
    if (hasBlob) {
      try {
        await saveLocalChapterWordArchiveFile({ ...record, cloudPendingSync: false, cloudSynced: true });
      } catch (error) {
        console.error("Could not update the local Word sync marker:", error);
        cacheWarning = error;
      }
    }
    return { cloudSynced: true, cacheWarning };
  }
  if (!chapterWordDriveReady()) return { cloudSynced: false };
  if (record.blob.size > MAX_CHAPTER_WORD_FILE_SIZE) {
    throw new Error("ไฟล์ Word มีขนาดเกินขีดจำกัด 100 MB");
  }
  const currentSnapshot = await firebaseDatabaseApi.get(metadataRef);
  const current = currentSnapshot.exists()
    ? chapterWordCloudMetadataFromValue(record.novelId, record.id, currentSnapshot.val())
    : null;
  const uploaded = await uploadChapterWordFileToDrive(record, current);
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
    if (!current) {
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
  let cacheWarning = null;
  try {
    await saveLocalChapterWordArchiveFile({ ...record, ...metadata, cloudPendingSync: false, cloudSynced: true });
  } catch (error) {
    console.error("Could not update the local Word sync marker:", error);
    cacheWarning = error;
  }
  return { cloudSynced: true, cacheWarning };
}

export async function loadChapterWordArchiveFile(novelId, fileId) {
  const database = await openChapterWordArchiveDatabase();
  const request = database.transaction("files", "readonly").objectStore("files").get(fileId);
  const local = await new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  let file = local?.novelId === novelId ? local : null;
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
  if (!file) throw new Error("ไม่พบไฟล์ อาจถูกลบไปแล้ว");
  if (file.blob instanceof Blob) return file;
  if (!file.cloudSynced) throw new Error("ไม่พบข้อมูลไฟล์ในเบราว์เซอร์");
  if (!chapterWordDriveReady()) throw new Error(chapterWordDriveSetupMessage());
  const blob = await downloadChapterWordFileFromDrive(file.driveFileId);
  const loadedFile = { ...file, blob, cloudSynced: true, cloudPendingSync: false };
  let cacheWarning = null;
  try {
    await saveLocalChapterWordArchiveFile(loadedFile);
  } catch (error) {
    console.error("Could not cache downloaded chapter Word file:", error);
    cacheWarning = error;
  }
  return { ...loadedFile, cacheWarning };
}

export async function deleteChapterWordArchiveFile(id, novelId) {
  if (chapterWordCloudDatabaseReady()) {
    const metadataRef = chapterWordCloudMetadataRef(novelId, id);
    const snapshot = await firebaseDatabaseApi.get(metadataRef);
    if (snapshot.exists()) {
      if (!chapterWordDriveReady()) throw new Error(chapterWordDriveSetupMessage());
      const cloudFile = chapterWordCloudMetadataFromValue(novelId, id, snapshot.val());
      await deleteChapterWordDriveFile(cloudFile.driveFileId);
      await firebaseDatabaseApi.remove(metadataRef);
    }
  }
  await deleteLocalChapterWordArchiveFile(id);
}

export async function deleteChapterWordArchiveFilesForNovel(novelId) {
  if (chapterWordCloudDatabaseReady()) {
    const metadataRef = chapterWordCloudMetadataRef(novelId);
    const snapshot = await firebaseDatabaseApi.get(metadataRef);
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
      await firebaseDatabaseApi.remove(metadataRef);
    }
  }
  const database = await openChapterWordArchiveDatabase();
  const transaction = database.transaction(["files", "headers"], "readwrite");
  const done = chapterWordArchiveTransactionDone(transaction);
  const request = transaction.objectStore("files").index("novelId").openCursor(IDBKeyRange.only(novelId));
  request.onsuccess = () => {
    const cursor = request.result;
    if (cursor) {
      transaction.objectStore("headers").delete(cursor.primaryKey);
      cursor.delete();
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
