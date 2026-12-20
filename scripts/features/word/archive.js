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
  deleteLocalChapterWordArchiveFile,
  listLocalChapterWordArchiveFiles,
  matchesWordArchiveOwner,
  openChapterWordArchiveDatabase,
  separateLocalChapterWordFile,
  updateLocalChapterWordArchiveFile,
} from "./local.js";
import { $ } from "../../ui/dom.js";

// The cache records the cloud version from which the user started editing.
// Keep it across offline edits, including local-only filename changes.
function cloudVersion(file) {
  if (!file?.driveFileId) return null;
  return {
    driveFileId: file.driveFileId,
    name: file.name,
    revision: file.wordRevision ?? null,
    updatedAt: file.updatedAt ?? null,
    writing: file.wordWriting ?? null,
  };
}

function sameVersion(left, right) {
  return left?.driveFileId === right?.driveFileId && left?.name === right?.name &&
    left?.revision === right?.revision && left?.updatedAt === right?.updatedAt &&
    left?.writing === right?.writing;
}

function localCopy(source, label) {
  return {
    id: createChapterWordArchiveId(),
    archiveRevision: createChapterWordArchiveId(),
    ownerUid: authenticatedUser.uid,
    novelId: source.novelId,
    name: source.name.replace(/(\.docx?)?$/i, ` (${label})$1`),
    category: source.category || "ทั่วไป",
    type: source.type,
    createdAt: Date.now(),
    cloudSynced: false,
    cloudPendingSync: true,
    contentPendingSync: true,
  };
}

export async function legacyWordFileCount(novelId) {
  return (await listLocalChapterWordArchiveFiles(novelId, undefined)).length;
}

export async function recoverLegacyWordFiles(novelId) {
  if (!authenticatedUser) throw new Error("กรุณาเข้าสู่ระบบก่อนกู้ไฟล์");
  const assertSession = captureChapterWordAccount();
  const headers = await listLocalChapterWordArchiveFiles(novelId, undefined);
  let recovered = 0;
  for (const file of headers) {
    assertSession();
    const copy = localCopy(file, "กู้คืน");
    if (await separateLocalChapterWordFile(file, copy, assertSession, true)) recovered++;
  }
  return recovered;
}

async function conflict(record, assertSession) {
  assertSession();
  if (!record.blob) throw new Error("ไฟล์บนคลาวด์เปลี่ยนไป กรุณาเปิดรายการล่าสุดแล้วลองใหม่");
  const copy = await separateLocalChapterWordFile(record, localCopy(record, "สำเนาในเครื่อง"), assertSession);
  return { cloudSynced: false, file: copy, conflict: true };
}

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
        archiveRevision: localFile?.archiveRevision,
        baseVersion: cloudVersion(cloudFile),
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

export async function saveChapterWordArchiveFile(record, { uploadBlob = true, editor = false } = {}) {
  const assertSession = captureChapterWordAccount();
  const ownerUid = authenticatedUser?.uid ?? null;
  const renameOnly = !uploadBlob || !(record.blob instanceof Blob) ||
    (!editor && record.cloudPendingSync && record.contentPendingSync === false);
  let staleEditor = false;
  let parentRevision;
  const pending = await updateLocalChapterWordArchiveFile(record.id, local => {
    assertSession();
    if (editor && record.ownerUid === ownerUid && local && !matchesWordArchiveOwner(local, ownerUid)) {
      staleEditor = true;
      return null;
    }
    if ((local && !matchesWordArchiveOwner(local, ownerUid)) ||
        (record.ownerUid !== undefined && !matchesWordArchiveOwner(record, ownerUid)))
      throw new Error("ไฟล์ Word ในเครื่องนี้อยู่ในบัญชีอื่น กรุณากู้ไฟล์เก่าหากยังไม่ได้ระบุเจ้าของ");
    if (local && local.novelId !== record.novelId) throw new Error("ไฟล์นี้อยู่ในนิยายเรื่องอื่น");
    if (record.archiveRevision && record.archiveRevision !== local?.archiveRevision) {
      if (editor) {
        staleEditor = true;
        return null;
      }
      throw new Error("ไฟล์ Word มีการเปลี่ยนแปลง กรุณาเปิดไฟล์ล่าสุด");
    }
    parentRevision = local?.archiveRevision;
    const source = renameOnly ? local || record : record;
    if (!(source.blob instanceof Blob)) return null;
    // Retain a write ID on explicit retry so a lost acknowledgement can be recognized.
    if (uploadBlob && !editor && local?.cloudPendingSync && local.archiveRevision &&
        record.archiveRevision === local.archiveRevision)
      return local;
    // Syncing an open offline draft can publish its exact bytes without
    // reopening the editor. Use the acknowledged base for that revision.
    const acknowledged = record.archiveRevision && local?.archiveRevision === record.archiveRevision &&
      !local.cloudPendingSync && local.baseVersion;
    return {
      ...source,
      ownerUid,
      baseVersion: acknowledged || source.baseVersion || cloudVersion(source),
      name: record.name,
      size: source.blob.size,
      archiveRevision: createChapterWordArchiveId(),
      cloudSynced: false,
      cloudPendingSync: true,
      contentPendingSync: !renameOnly || (source.contentPendingSync ?? source.cloudPendingSync ?? !source.cloudSynced),
    };
  });
  assertSession();
  if (staleEditor) return conflict(record, assertSession);
  if (!chapterWordDriveReady()) {
    if (!pending) throw new Error(chapterWordDriveSetupMessage());
    return { cloudSynced: false, file: pending };
  }

  const key = JSON.stringify([ownerUid, record.novelId, record.id]);
  const previous = pendingCloudWrites.get(key);
  const write = (previous || Promise.resolve()).then(prior => {
    if (pending && prior?.accepted && parentRevision === prior.revision)
      pending.baseVersion = prior.accepted;
    return syncChapterWordArchiveFile(pending || record, renameOnly, assertSession);
  });
  const settled = write.catch(() => {});
  pendingCloudWrites.set(key, settled);
  try {
    return await write;
  } catch (error) {
    if (pending) error.localFile = pending;
    throw error;
  } finally {
    if (pendingCloudWrites.get(key) === settled) pendingCloudWrites.delete(key);
  }
}

// Firebase may call the transaction with null before it has filled its local
// cache. Returning null in that case requests a retry at the server version.
async function compareAndSet(ref, expected, replacement, assertSession) {
  const version = cloudVersion(expected);
  let matched = false;
  const result = await firebaseDatabaseApi.runTransaction(ref, raw => {
    assertSession();
    matched = false;
    if (!raw && expected) return null;
    if (Boolean(raw) !== Boolean(expected) || !sameVersion(cloudVersion(raw), version)) return;
    matched = true;
    return replacement;
  }, { applyLocally: false });
  assertSession();
  return matched && result.committed && (replacement === null || result.snapshot.exists());
}

const STALE_WRITE_MS = 15 * 60_000;

async function syncChapterWordArchiveFile(record, renameOnly, assertSession) {
  assertSession();
  if (!chapterWordDriveReady()) throw new Error(chapterWordDriveSetupMessage());
  if (record.blob?.size > MAX_CHAPTER_WORD_FILE_SIZE) throw new Error("ไฟล์ Word มีขนาดเกินขีดจำกัด 100 MB");
  const ref = chapterWordCloudMetadataRef(record.novelId, record.id);
  const snapshot = await firebaseDatabaseApi.get(ref);
  assertSession();
  const current = snapshot.val();
  if (current) chapterWordCloudMetadataFromValue(record.novelId, record.id, current);
  const revision = (renameOnly ? "name-" : "body-") + (record.archiveRevision || createChapterWordArchiveId());
  const base = record.baseVersion ?? cloudVersion(record);
  const same = sameVersion(base, cloudVersion(current));
  if (current?.wordRevision === revision && !current.wordWriting)
    return acknowledge(record, current, renameOnly, true);

  // A name-only change can merge with a newer body if the remote name did
  // not change. Never promote cached bytes to a revision we did not read.
  const independentRename = renameOnly && !record.contentPendingSync && current &&
    base?.name === current.name && base.driveFileId === current.driveFileId;
  if (!same && !independentRename) return conflict(record, assertSession);
  if (renameOnly && !current) return { cloudSynced: false, file: record };

  // Only a newly reopened document may replace an abandoned reservation.
  // Create a separate Drive file and swap the metadata atomically; even a
  // very late completion of the old upload cannot overwrite these new bytes.
  const recover = current?.wordWriting && same && !renameOnly &&
    Date.now() - current.wordWritingAt > STALE_WRITE_MS;
  if (current?.wordWriting && !recover) return conflict(record, assertSession);
  let reserved = current;
  if (current && !recover) {
    reserved = {
      ...current,
      wordWriting: createChapterWordArchiveId(),
      wordWritingAt: firebaseDatabaseApi.serverTimestamp?.() ?? Date.now(),
    };
    if (!await compareAndSet(ref, current, reserved, assertSession)) return conflict(record, assertSession);
  }

  let metadata;
  try {
    assertSession();
    if (renameOnly) {
      await renameChapterWordDriveFile(current.driveFileId, record.name);
      metadata = { ...current, name: record.name };
    } else {
      const target = recover ? { ...record, driveFileId: null } : record;
      const uploaded = await uploadChapterWordFileToDrive(target, recover ? null : current);
      metadata = {
        id: record.id,
        novelId: record.novelId,
        name: record.name,
        type: record.type || record.blob.type || "application/octet-stream",
        size: record.blob.size,
        createdAt: record.createdAt,
        driveFileId: uploaded.driveFileId,
      };
    }
    assertSession();
    metadata.wordRevision = revision;
    metadata.updatedAt = Date.now();
    if (!await compareAndSet(ref, reserved, metadata, assertSession)) return conflict(record, assertSession);
  } catch (error) {
    assertSession();
    // Network errors can hide a successful publication. Never delete Drive
    // data or undo an acknowledgement that the server may have committed.
    if (reserved && !recover) {
      const uncertain = {
        ...current,
        wordRevision: "uncertain-" + reserved.wordWriting,
        updatedAt: Date.now(),
      };
      await compareAndSet(ref, reserved, uncertain, assertSession).catch(() => {});
    }
    throw error;
  }
  const result = await acknowledge(record, metadata, renameOnly, same);
  return { ...result, recovered: Boolean(recover) };
}

async function acknowledge(record, metadata, renameOnly, same) {
  if (!record.blob) return { cloudSynced: true };
  const pending = Boolean(renameOnly && record.contentPendingSync);
  const accepted = cloudVersion(metadata);
  const file = {
    ...record,
    ...(same && !pending ? metadata : {}),
    baseVersion: same ? accepted : record.baseVersion,
    cloudPendingSync: pending,
    contentPendingSync: pending,
    cloudSynced: !pending,
  };
  const response = { file, accepted: same ? accepted : undefined, revision: record.archiveRevision };
  if (same && !pending) {
    delete file.wordWriting;
    delete file.wordWritingAt;
  }
  try {
    const saved = await updateLocalChapterWordArchiveFile(record.id, local => {
      if (local?.archiveRevision !== record.archiveRevision || !matchesWordArchiveOwner(local, record.ownerUid))
        return null;
      return file;
    });
    return { ...response, cloudSynced: !pending && saved?.archiveRevision === record.archiveRevision };
  } catch (error) {
    return { ...response, cloudSynced: !pending, cacheWarning: error };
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
        if (!file || remote.wordWriting || !sameVersion(cloudVersion(file), cloudVersion(remote))) {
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
    baseVersion: cloudVersion(file),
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

const deleteConflict = () =>
  new Error("ไฟล์ Word กำลังซิงก์หรือมีการเปลี่ยนแปลง กรุณาเปิดรายการล่าสุดก่อนลบ");

async function removeCloudFile(ref, current, assertSession) {
  if (current.wordWriting) throw deleteConflict();
  if (!chapterWordDriveReady()) throw new Error(chapterWordDriveSetupMessage());
  // A concurrent save that has already reserved the row wins. Remove just
  // this version first, so another client cannot start writing to that ID.
  if (!await compareAndSet(ref, current, null, assertSession)) throw deleteConflict();
  try {
    assertSession();
    await deleteChapterWordDriveFile(current.driveFileId);
  } catch (error) {
    assertSession();
    await compareAndSet(ref, null, current, assertSession);
    throw error;
  }
}

export async function deleteChapterWordArchiveFile(id, novelId, expected) {
  const assertSession = captureChapterWordAccount();
  const ownerUid = authenticatedUser?.uid ?? null;
  const pending = pendingCloudWrites.get(JSON.stringify([ownerUid, novelId, id]));
  if (pending) throw deleteConflict();
  if (chapterWordCloudDatabaseReady()) {
    const ref = chapterWordCloudMetadataRef(novelId, id);
    const snapshot = await firebaseDatabaseApi.get(ref);
    assertSession();
    if (snapshot.exists()) {
      const current = snapshot.val();
      chapterWordCloudMetadataFromValue(novelId, id, current);
      if (expected && !sameVersion(expected.baseVersion ?? cloudVersion(expected), cloudVersion(current)))
        throw deleteConflict();
      await removeCloudFile(ref, current, assertSession);
    }
  }
  assertSession();
  await deleteLocalChapterWordArchiveFile(id, novelId, ownerUid, expected);
}

export async function deleteChapterWordArchiveFilesForNovel(novelId) {
  const assertSession = captureChapterWordAccount();
  const ownerUid = authenticatedUser?.uid ?? null;
  const files = await listLocalChapterWordArchiveFiles(novelId, ownerUid);
  assertSession();
  if (chapterWordCloudDatabaseReady()) {
    const snapshot = await firebaseDatabaseApi.get(chapterWordCloudMetadataRef(novelId));
    assertSession();
    if (snapshot.exists()) {
      const value = snapshot.val();
      if (!value || typeof value !== "object" || Array.isArray(value))
        throw new Error("รายการไฟล์ Word บนคลาวด์มีรูปแบบไม่ถูกต้อง");
      const rows = Object.entries(value);
      for (const [id, current] of rows) {
        chapterWordCloudMetadataFromValue(novelId, id, current);
        if (current.wordWriting) throw deleteConflict();
      }
      // Never remove the parent node: new uploads may have arrived since the read.
      await Promise.all(rows.map(([id, current]) =>
        removeCloudFile(chapterWordCloudMetadataRef(novelId, id), current, assertSession)
      ));
    }
  }
  assertSession();
  await Promise.all(files.map(file =>
    deleteLocalChapterWordArchiveFile(file.id, novelId, ownerUid, file)
  ));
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
