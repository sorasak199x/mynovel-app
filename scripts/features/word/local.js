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

export async function listLocalChapterWordArchiveFiles(novelId) {
  const database = await openChapterWordArchiveDatabase();
  const transaction = database.transaction("headers", "readonly");
  const done = chapterWordArchiveTransactionDone(transaction);
  const request = transaction.objectStore("headers").index("novelId").getAll(novelId);
  const files = await new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("อ่านคลังไฟล์ Word ไม่สำเร็จ"));
  });
  await done;
  return files.sort(
    (left, right) => right.createdAt - left.createdAt || left.name.localeCompare(right.name, "th")
  );
}

export async function saveLocalChapterWordArchiveFile(record) {
  const database = await openChapterWordArchiveDatabase();
  const transaction = database.transaction(["files", "headers"], "readwrite");
  const done = chapterWordArchiveTransactionDone(transaction);
  transaction.objectStore("files").put(record);
  transaction.objectStore("headers").put(chapterFileHeader(record));
  await done;
}

export async function deleteLocalChapterWordArchiveFile(id) {
  const database = await openChapterWordArchiveDatabase();
  const transaction = database.transaction(["files", "headers"], "readwrite");
  const done = chapterWordArchiveTransactionDone(transaction);
  transaction.objectStore("files").delete(id);
  transaction.objectStore("headers").delete(id);
  await done;
}
