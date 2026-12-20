let chapterWordArchiveDatabasePromise = null;

export function openChapterWordArchiveDatabase() {
  if (chapterWordArchiveDatabasePromise) return chapterWordArchiveDatabasePromise;
  chapterWordArchiveDatabasePromise = new Promise((resolve, reject) => {
    const request = indexedDB.open("fable-test-word-archive-v1", 2);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains("files")) {
        const store = database.createObjectStore("files", { keyPath: "id" });
        store.createIndex("novelId", "novelId", { unique: false });
      }
      if (!database.objectStoreNames.contains("headers")) {
        const headers = database.createObjectStore("headers", { keyPath: "id" });
        headers.createIndex("novelId", "novelId", { unique: false });
        const scan = request.transaction.objectStore("files").openCursor();
        scan.onsuccess = () => {
          const cursor = scan.result;
          if (cursor) {
            headers.put(chapterFileHeader(cursor.value));
            cursor.continue();
          }
        };
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("เปิดคลังไฟล์ Word ไม่สำเร็จ"));
    request.onblocked = () => reject(new Error("คลังไฟล์กำลังถูกใช้งานในแท็บอื่น กรุณาปิดแท็บอื่นที่กำลังใช้คลังไฟล์แล้วลองอีกครั้ง"));
  }).catch(error => {
    chapterWordArchiveDatabasePromise = null;
    throw error;
  });
  return chapterWordArchiveDatabasePromise;
}

export function chapterWordArchiveTransactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error || new Error("ไม่สามารถบันทึกคลังไฟล์ Word ได้"));
    transaction.onerror = () => reject(transaction.error || new Error("ไม่สามารถบันทึกคลังไฟล์ Word ได้"));
  });
}

function chapterFileHeader(record) {
  const { blob, ...metadata } = record;
  return { ...metadata, hasBlob: blob instanceof Blob };
}

export function matchesWordArchiveOwner(file, ownerUid) {
  return !file || file.ownerUid === ownerUid;
}

// Only the explicit recovery flow requests headers whose owner is undefined.
export async function listLocalChapterWordArchiveFiles(novelId, ownerUid) {
  const database = await openChapterWordArchiveDatabase();
  const transaction = database.transaction("headers", "readonly");
  const done = chapterWordArchiveTransactionDone(transaction);
  const request = transaction.objectStore("headers").index("novelId").getAll(novelId);
  const files = await new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("อ่านคลังไฟล์ Word ไม่สำเร็จ"));
  });
  await done;
  return files.filter(file => ownerUid === undefined ? file.ownerUid == null : matchesWordArchiveOwner(file, ownerUid)).sort(
    (left, right) => right.createdAt - left.createdAt || left.name.localeCompare(right.name, "th")
  );
}

// Read, check the revision and update both stores in the same transaction.
// Returning null from update keeps the current copy (e.g. a newer edit).
export async function updateLocalChapterWordArchiveFile(id, update) {
  const database = await openChapterWordArchiveDatabase();
  const transaction = database.transaction(["files", "headers"], "readwrite");
  const done = chapterWordArchiveTransactionDone(transaction);
  const files = transaction.objectStore("files");
  const request = files.get(id);
  let result;
  let failure;
  request.onsuccess = () => {
    try {
      const record = update(request.result);
      result = record ?? request.result;
      if (!record) return;
      files.put(record);
      transaction.objectStore("headers").put(chapterFileHeader(record));
    } catch (error) {
      failure = error;
      transaction.abort();
    }
  };
  try {
    await done;
  } catch (error) {
    throw failure || error;
  }
  return result;
}

export async function deleteLocalChapterWordArchiveFile(id, novelId, ownerUid, expected) {
  const database = await openChapterWordArchiveDatabase();
  const transaction = database.transaction(["files", "headers"], "readwrite");
  const done = chapterWordArchiveTransactionDone(transaction);
  const files = transaction.objectStore("files");
  const request = files.get(id);
  request.onsuccess = () => {
    const file = request.result;
    if (file?.novelId !== novelId || !matchesWordArchiveOwner(file, ownerUid)) return;
    if (expected && file.archiveRevision !== expected.archiveRevision) {
      // Opening the file may have populated a clean cache after the list
      // rendered. Only remove that cache if it is the displayed cloud version.
      if (file.cloudPendingSync || !file.driveFileId || file.driveFileId !== expected.driveFileId ||
          file.wordRevision !== expected.wordRevision || file.updatedAt !== expected.updatedAt) return;
    }
    files.delete(id);
    transaction.objectStore("headers").delete(id);
  };
  await done;
}

// Move a pending or legacy blob to its own independent ID in one transaction.
// The old key is freed only if it still represents the exact same draft.
export async function separateLocalChapterWordFile(source, copy, assertSession, legacy = false) {
  const db = await openChapterWordArchiveDatabase();
  assertSession();
  const transaction = db.transaction(["files", "headers"], "readwrite");
  const done = chapterWordArchiveTransactionDone(transaction);
  const files = transaction.objectStore("files");
  const headers = transaction.objectStore("headers");
  const request = files.get(source.id);
  let result, failure;
  request.onsuccess = () => {
    try {
      assertSession();
      const previous = request.result;
      const same = previous && previous.novelId === source.novelId &&
        previous.ownerUid === source.ownerUid && previous.archiveRevision === source.archiveRevision;
      if (legacy && (!same || previous.ownerUid != null)) return;
      const blob = legacy ? previous.blob : source.blob;
      if (!(blob instanceof Blob)) throw new Error("ไม่พบต้นฉบับในเครื่อง");
      result = { ...copy, blob, size: blob.size };
      files.add(result);
      headers.add(chapterFileHeader(result));
      if (same) {
        files.delete(source.id);
        headers.delete(source.id);
      }
    } catch (error) {
      failure = error;
      transaction.abort();
    }
  };
  try {
    await done;
  } catch (error) {
    throw failure || error;
  }
  return result;
}
