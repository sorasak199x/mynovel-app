import {
  authGeneration,
  authenticatedUser,
  cloudWorkspaceLoaded,
  data,
  firebaseDatabase,
  firebaseDatabaseApi,
} from "../../app/session.js";
import { $ } from "../../ui/dom.js";

let driveAccessToken = null;
let driveTokenUserUid = null;
let driveFolderId = null;
let driveFolderUserUid = null;

export function bindDriveConnection(refreshWordArchive) {
  $("#chapter-word-connect-drive").addEventListener("click", async event => {
    const button = event.currentTarget;
    if (!authenticatedUser) return;
    button.disabled = true;
    button.textContent = "กำลังเชื่อมต่อ Google Drive…";
    const user = authenticatedUser;
    const generation = authGeneration;
    const isCurrent = () => generation === authGeneration && user.uid === authenticatedUser?.uid;
    try {
      const authorizationCode = await requestChapterWordDriveAuthorizationCode();
      if (!isCurrent()) return;
      const tokens = await exchangeChapterWordDriveAuthorizationCode(user, authorizationCode);
      if (!isCurrent()) return;
      driveAccessToken = tokens.accessToken;
      driveTokenUserUid = user.uid;
      driveFolderId = null;
      driveFolderUserUid = null;
      await ensureChapterWordDriveFolder();
      if (!isCurrent()) return;
      $("#chapter-word-archive-status").textContent =
        "อนุญาต Google Drive แล้ว ระบบจะต่ออายุสิทธิ์ให้อัตโนมัติเมื่อเข้าเว็บครั้งถัดไป";
      updateChapterWordDriveButton();
      syncActiveNovelFolder();
      await refreshWordArchive();
    } catch (error) {
      if (!isCurrent()) return;
      driveAccessToken = null;
      driveTokenUserUid = null;
      driveFolderId = null;
      driveFolderUserUid = null;
      console.error("Google Drive connection failed:", error);
      $("#chapter-word-archive-status").textContent =
        `เชื่อมต่อ Google Drive ไม่สำเร็จ: ${error.message || "กรุณาลองอีกครั้ง"}`;
      updateChapterWordDriveButton();
    } finally {
      if (isCurrent()) button.disabled = false;
    }
  });
}

export function chapterWordCloudDatabaseReady() {
  return Boolean(authenticatedUser && firebaseDatabaseApi && firebaseDatabase && cloudWorkspaceLoaded);
}

export function captureChapterWordAccount() {
  const generation = authGeneration;
  const uid = authenticatedUser?.uid;
  return () => {
    if (generation !== authGeneration || uid !== authenticatedUser?.uid)
      throw new Error("บัญชีที่เข้าสู่ระบบเปลี่ยนไป กรุณาลองใหม่");
  };
}

const GOOGLE_DRIVE_API_ROOT = "https://www.googleapis.com/drive/v3";
const GOOGLE_DRIVE_UPLOAD_ROOT = "https://www.googleapis.com/upload/drive/v3";
const GOOGLE_DRIVE_FILE_SCOPE = "https://www.googleapis.com/auth/drive.file";
let googleIdentityServicesPromise = null;
const GOOGLE_DRIVE_FOLDER_NAME = "Fable Word Archive";
const GOOGLE_DRIVE_FOLDER_MARKER = "fableWordArchive";
const GOOGLE_DRIVE_NOVEL_FOLDER_MARKER = "fableWordNovelFolder";
const GOOGLE_DRIVE_NOVEL_ID_PROPERTY = "fableNovelId";

export function loadGoogleIdentityServices() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (googleIdentityServicesPromise) return googleIdentityServicesPromise;
  googleIdentityServicesPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = () => {
      if (window.google?.accounts?.oauth2) resolve();
      else reject(new Error("โหลดระบบอนุญาต Google ไม่สำเร็จ"));
    };
    script.onerror = () => reject(new Error("โหลดระบบอนุญาต Google ไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ต"));
    document.head.append(script);
  }).catch(error => {
    googleIdentityServicesPromise = null;
    throw error;
  });
  return googleIdentityServicesPromise;
}

function requestChapterWordDriveAuthorizationCode() {
  const clientId = window.FABLE_FIREBASE_CONFIG?.googleOAuthClientId?.trim();
  if (!clientId) throw new Error("ยังไม่ได้ตั้งค่า Google OAuth Client ID ใน firebase-config.js");
  if (!window.google?.accounts?.oauth2) {
    throw new Error("ระบบอนุญาต Google ยังโหลดไม่เสร็จ กรุณารอสักครู่แล้วลองใหม่");
  }
  return new Promise((resolve, reject) => {
    const client = window.google.accounts.oauth2.initCodeClient({
      client_id: clientId,
      scope: GOOGLE_DRIVE_FILE_SCOPE,
      ux_mode: "popup",
      login_hint: authenticatedUser?.email || undefined,
      callback: response => {
        if (response.error) {
          reject(new Error(response.error_description || response.error));
        } else if (typeof response.code !== "string" || !response.code) {
          reject(new Error("Google ไม่ได้ส่งรหัสอนุญาตกลับมา"));
        } else resolve(response.code);
      },
      error_callback: error => {
        reject(
          new Error(
            error.type === "popup_failed_to_open"
              ? "เบราว์เซอร์บล็อกหน้าต่าง Google กรุณาอนุญาต popup แล้วลองอีกครั้ง"
              : "หน้าต่างอนุญาต Google ถูกปิดก่อนดำเนินการเสร็จ"
          )
        );
      },
    });
    client.requestCode();
  });
}

async function chapterWordDriveBackendRequest(endpoint, user, body, { popupAuthorization = false } = {}) {
  if (!user || typeof user.getIdToken !== "function") throw new Error("กรุณาเข้าสู่ระบบใหม่ก่อนเชื่อมต่อ Google Drive");
  const idToken = await user.getIdToken();
  const headers = {
    "Authorization": `Bearer ${idToken}`,
    "Content-Type": "application/json",
  };
  if (popupAuthorization) headers["X-Requested-With"] = "XmlHttpRequest";
  const response = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  let result = {};
  try {
    result = await response.json();
  } catch {
    if (response.ok) throw new Error("เซิร์ฟเวอร์ไม่ได้ส่งข้อมูล Google Drive กลับมา");
  }
  if (!response.ok) {
    const error = new Error(result.error || `ขอสิทธิ์ Google Drive ไม่สำเร็จ (HTTP ${response.status})`);
    error.status = response.status;
    throw error;
  }
  if (
    typeof result.accessToken !== "string" ||
    !result.accessToken ||
    !Number.isFinite(result.expiresIn) ||
    result.expiresIn <= 0
  ) {
    throw new Error("เซิร์ฟเวอร์ไม่ได้ส่ง access token Google Drive ที่ถูกต้องกลับมา");
  }
  return result;
}

function exchangeChapterWordDriveAuthorizationCode(user, code) {
  return chapterWordDriveBackendRequest("/api/drive/authorize", user, { code }, { popupAuthorization: true });
}

function refreshChapterWordDriveAccessToken(user) {
  return chapterWordDriveBackendRequest("/api/drive/token", user, {});
}

export async function restoreChapterWordDriveAccess(user, generation, refreshWordArchive) {
  try {
    const tokens = await refreshChapterWordDriveAccessToken(user);
    if (generation !== authGeneration || authenticatedUser?.uid !== user.uid) return;
    driveAccessToken = tokens.accessToken;
    driveTokenUserUid = user.uid;
    await ensureChapterWordDriveFolder();
    if (generation !== authGeneration || authenticatedUser?.uid !== user.uid) return;
    updateChapterWordDriveButton();
    const status = $("#chapter-word-archive-status");
    if (status && /เชื่อมต่อ Google Drive|อนุญาต Google Drive|ยังไม่ได้บันทึกสิทธิ์ Drive/.test(status.textContent)) {
      status.textContent = "";
    }
    syncActiveNovelFolder();
    if (document.querySelector(".page.active")?.id === "chapters") void refreshWordArchive();
  } catch (error) {
    if (generation !== authGeneration || authenticatedUser?.uid !== user.uid) return;
    driveAccessToken = null;
    driveTokenUserUid = null;
    driveFolderId = null;
    driveFolderUserUid = null;
    updateChapterWordDriveButton();
    const status = $("#chapter-word-archive-status");
    if (status) {
      status.textContent =
        error.status === 404
          ? "เชื่อมต่อ Google Drive หนึ่งครั้ง เพื่อให้ระบบต่ออายุสิทธิ์ให้อัตโนมัติในครั้งถัดไป"
          : `เตรียม Google Drive ไม่สำเร็จ: ${error.message || "กรุณาลองอีกครั้ง"}`;
    }
    if (error.status !== 404) console.error("Could not restore persistent Google Drive access:", error);
  }
}

function chapterWordDriveTokenReady() {
  return Boolean(authenticatedUser && driveAccessToken && driveTokenUserUid === authenticatedUser.uid);
}

export function chapterWordDriveReady() {
  return Boolean(
    chapterWordCloudDatabaseReady() &&
    chapterWordDriveTokenReady() &&
    driveFolderId &&
    driveFolderUserUid === authenticatedUser.uid
  );
}

export function chapterWordDriveSetupMessage() {
  if (!authenticatedUser) return "เข้าสู่ระบบด้วยบัญชี Google เพื่อซิงก์ไฟล์ Word";
  if (!firebaseDatabaseApi || !firebaseDatabase || !cloudWorkspaceLoaded) return "กำลังเชื่อมต่อคลังไฟล์บนคลาวด์…";
  if (!chapterWordDriveTokenReady()) return "กด “เชื่อมต่อ Google Drive” เพื่ออนุญาตให้ Fable จัดการไฟล์ของแอป";
  if (!driveFolderId || driveFolderUserUid !== authenticatedUser.uid)
    return "ยังไม่ได้เตรียมโฟลเดอร์ Google Drive กรุณาเชื่อมต่ออีกครั้ง";
  return "";
}

export function updateChapterWordDriveButton() {
  const button = $("#chapter-word-connect-drive");
  if (!button) return;
  button.hidden = !authenticatedUser || chapterWordDriveReady();
  button.textContent = "เชื่อมต่อ Google Drive";
  button.removeAttribute("aria-pressed");
}

function chapterWordCloudPathSegment(value) {
  return encodeURIComponent(String(value)).replace(/\./g, "%2E");
}

export function chapterWordCloudMetadataRef(novelId, fileId) {
  const base = `users/${authenticatedUser.uid}/wordArchive/${chapterWordCloudPathSegment(novelId)}`;
  return firebaseDatabaseApi.ref(
    firebaseDatabase,
    fileId ? `${base}/${chapterWordCloudPathSegment(fileId)}` : base
  );
}

export function chapterWordCloudMetadataFromValue(novelId, fileId, value) {
  if (
    !value ||
    value.id !== fileId ||
    value.novelId !== novelId ||
    typeof value.name !== "string" ||
    typeof value.type !== "string" ||
    !Number.isFinite(value.size) ||
    value.size < 0 ||
    !Number.isFinite(value.createdAt) ||
    typeof value.driveFileId !== "string" ||
    !value.driveFileId
  ) {
    throw new Error("ข้อมูลไฟล์ Word ในรายการ Google Drive ไม่ถูกต้อง");
  }
  return { ...value, blob: null, cloudSynced: true };
}

async function chapterWordDriveRequest(url, options = {}) {
  const assertSession = captureChapterWordAccount();
  if (!chapterWordDriveTokenReady()) throw new Error(chapterWordDriveSetupMessage());
  const headers = new Headers(options.headers || {});
  headers.set("Authorization", `Bearer ${driveAccessToken}`);
  let response = await fetch(url, { ...options, headers });
  assertSession();
  if (response.status === 401) {
    const user = authenticatedUser;
    driveAccessToken = null;
    driveTokenUserUid = null;
    updateChapterWordDriveButton();
    try {
      const tokens = await refreshChapterWordDriveAccessToken(user);
      assertSession();
      driveAccessToken = tokens.accessToken;
      driveTokenUserUid = user.uid;
      headers.set("Authorization", `Bearer ${driveAccessToken}`);
      response = await fetch(url, { ...options, headers });
      assertSession();
      if (response.status === 401) throw new Error("Google ปฏิเสธสิทธิ์ Drive ที่ต่ออายุแล้ว");
    } catch (error) {
      assertSession();
      driveAccessToken = null;
      driveTokenUserUid = null;
      driveFolderId = null;
      driveFolderUserUid = null;
      updateChapterWordDriveButton();
      const expiredError = new Error(
        `สิทธิ์ Google Drive หมดอายุและต่ออายุไม่สำเร็จ: ${error.message || "กรุณาเชื่อมต่อ Google Drive ใหม่"}`
      );
      expiredError.status = response.status;
      throw expiredError;
    }
  }
  if (!response.ok) {
    let detail = response.statusText || "เกิดข้อผิดพลาด";
    const body = await response.text();
    if (body) {
      try {
        detail = JSON.parse(body).error?.message || body;
      } catch {
        detail = body;
      }
    }
    const error = new Error(`Google Drive API: ${detail} (HTTP ${response.status})`);
    error.status = response.status;
    throw error;
  }
  return response;
}

async function ensureChapterWordDriveFolder() {
  const assertSession = captureChapterWordAccount();
  if (!chapterWordDriveTokenReady()) throw new Error(chapterWordDriveSetupMessage());
  if (driveFolderId && driveFolderUserUid === authenticatedUser.uid) return driveFolderId;
  const query = new URLSearchParams({
    q: `mimeType = 'application/vnd.google-apps.folder' and trashed = false and appProperties has { key='${GOOGLE_DRIVE_FOLDER_MARKER}' and value='1' }`,
    fields: "files(id,name,mimeType,appProperties)",
    pageSize: "100",
  });
  const listResponse = await chapterWordDriveRequest(`${GOOGLE_DRIVE_API_ROOT}/files?${query}`);
  const result = await listResponse.json();
  assertSession();
  if (!Array.isArray(result.files)) throw new Error("Google Drive ไม่ส่งรายการโฟลเดอร์กลับมา");
  let folder = result.files.find(
    file =>
      file.mimeType === "application/vnd.google-apps.folder" &&
      file.appProperties?.[GOOGLE_DRIVE_FOLDER_MARKER] === "1"
  );
  if (!folder) {
    const createResponse = await chapterWordDriveRequest(
      `${GOOGLE_DRIVE_API_ROOT}/files?fields=id,name,mimeType`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: GOOGLE_DRIVE_FOLDER_NAME,
          mimeType: "application/vnd.google-apps.folder",
          appProperties: { [GOOGLE_DRIVE_FOLDER_MARKER]: "1" },
        }),
      }
    );
    folder = await createResponse.json();
    assertSession();
  }
  if (typeof folder.id !== "string" || !folder.id)
    throw new Error("สร้างหรือค้นหาโฟลเดอร์ Fable ใน Google Drive ไม่สำเร็จ");
  driveFolderId = folder.id;
  driveFolderUserUid = authenticatedUser.uid;
  updateChapterWordDriveButton();
  return folder.id;
}

function chapterWordDriveQueryValue(value) {
  return String(value).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

// Serialize uploads and title changes for one novel so a slow PATCH cannot
// overwrite a newer name. Never resolve the target by its display name.
const folderOperations = new Map();

function ensureChapterWordNovelDriveFolder(novelId, novelTitle, create = true) {
  const assertSession = captureChapterWordAccount();
  const key = JSON.stringify([authGeneration, authenticatedUser?.uid, novelId]);
  const previous = folderOperations.get(key);
  const task = (async () => {
    if (previous) await previous.catch(() => {});
    assertSession();
    return updateNovelFolder(novelId, novelTitle, create);
  })().finally(() => {
    if (folderOperations.get(key) === task) folderOperations.delete(key);
  });
  folderOperations.set(key, task);
  return task;
}

export async function syncActiveNovelFolder() {
  const project = data;
  if (!project || !chapterWordDriveReady()) return;
  const title = project.title;
  const generation = authGeneration;
  const status = $("#novel-folder-status");
  if (status) status.textContent = "";
  try {
    await ensureChapterWordNovelDriveFolder(project.id, title, false);
  } catch (error) {
    if (generation !== authGeneration || project !== data || title !== project.title) return;
    console.warn("Could not sync Drive folder name", error);
    if (status) status.textContent = "ยังซิงก์ชื่อโฟลเดอร์ Drive ไม่สำเร็จ จะลองใหม่เมื่อเปิดเรื่องอีกครั้ง";
  }
}

async function updateNovelFolder(novelId, novelTitle, create) {
  const assertSession = captureChapterWordAccount();
  if (typeof novelId !== "string" || !novelId) throw new Error("ไม่พบรหัสนิยายสำหรับสร้างโฟลเดอร์ Google Drive");
  const rootFolderId = await ensureChapterWordDriveFolder();
  assertSession();
  const escapedNovelId = chapterWordDriveQueryValue(novelId);
  const escapedRootFolderId = chapterWordDriveQueryValue(rootFolderId);
  const query = new URLSearchParams({
    q: `mimeType = 'application/vnd.google-apps.folder' and trashed = false and '${escapedRootFolderId}' in parents and appProperties has { key='${GOOGLE_DRIVE_NOVEL_FOLDER_MARKER}' and value='1' } and appProperties has { key='${GOOGLE_DRIVE_NOVEL_ID_PROPERTY}' and value='${escapedNovelId}' }`,
    fields: "files(id,name,mimeType,appProperties,parents)",
    pageSize: "100",
  });
  const listResponse = await chapterWordDriveRequest(`${GOOGLE_DRIVE_API_ROOT}/files?${query}`);
  const result = await listResponse.json();
  assertSession();
  if (!Array.isArray(result.files)) throw new Error("Google Drive ไม่ส่งรายการโฟลเดอร์นิยายกลับมา");
  let folder = result.files.find(
    file =>
      file.mimeType === "application/vnd.google-apps.folder" &&
      file.appProperties?.[GOOGLE_DRIVE_NOVEL_FOLDER_MARKER] === "1" &&
      file.appProperties?.[GOOGLE_DRIVE_NOVEL_ID_PROPERTY] === novelId
  );
  if (!folder && !create) return null;
  const title = typeof novelTitle === "string" && novelTitle.trim() ? novelTitle.trim() : "นิยายไม่มีชื่อ";
  if (folder && (typeof folder.id !== "string" || !folder.id)) {
    throw new Error("พบโฟลเดอร์นิยายใน Google Drive แต่ไม่มีรหัสโฟลเดอร์ที่ถูกต้อง");
  }
  if (!folder) {
    const createResponse = await chapterWordDriveRequest(
      `${GOOGLE_DRIVE_API_ROOT}/files?fields=id,name,mimeType,appProperties,parents`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: title,
          mimeType: "application/vnd.google-apps.folder",
          parents: [rootFolderId],
          appProperties: {
            [GOOGLE_DRIVE_NOVEL_FOLDER_MARKER]: "1",
            [GOOGLE_DRIVE_NOVEL_ID_PROPERTY]: novelId,
          },
        }),
      }
    );
    folder = await createResponse.json();
  } else if (novelTitle !== null && folder.name !== title) {
    const updateResponse = await chapterWordDriveRequest(
      `${GOOGLE_DRIVE_API_ROOT}/files/${encodeURIComponent(folder.id)}?fields=id,name`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: title }),
      }
    );
    folder = await updateResponse.json();
  }
  if (typeof folder.id !== "string" || !folder.id)
    throw new Error("สร้างหรือค้นหาโฟลเดอร์นิยายใน Google Drive ไม่สำเร็จ");
  return folder.id;
}

async function moveChapterWordDriveFileToFolder(driveFileId, folderId) {
  const assertSession = captureChapterWordAccount();
  const query = new URLSearchParams({ fields: "id,parents" });
  const response = await chapterWordDriveRequest(
    `${GOOGLE_DRIVE_API_ROOT}/files/${encodeURIComponent(driveFileId)}?${query}`
  );
  const file = await response.json();
  assertSession();
  const parents = Array.isArray(file.parents) ? file.parents : [];
  const parentsToRemove = parents.filter(parent => parent !== folderId);
  if (parents.includes(folderId) && !parentsToRemove.length) return;
  const updateQuery = new URLSearchParams({ addParents: folderId, fields: "id,parents" });
  if (parentsToRemove.length) updateQuery.set("removeParents", parentsToRemove.join(","));
  await chapterWordDriveRequest(
    `${GOOGLE_DRIVE_API_ROOT}/files/${encodeURIComponent(driveFileId)}?${updateQuery}`,
    { method: "PATCH" }
  );
}

export async function uploadChapterWordFileToDrive(record, current = null) {
  const assertSession = captureChapterWordAccount();
  const folderId = await ensureChapterWordNovelDriveFolder(
    record.novelId,
    data?.id === record.novelId ? data.title : null
  );
  const driveFileId = current?.driveFileId || record.driveFileId || "";
  assertSession();
  if (driveFileId) await moveChapterWordDriveFileToFolder(driveFileId, folderId);
  assertSession();
  const query = new URLSearchParams({ uploadType: "resumable", fields: "id,name,mimeType,size,modifiedTime" });
  const url = driveFileId
    ? `${GOOGLE_DRIVE_UPLOAD_ROOT}/files/${encodeURIComponent(driveFileId)}?${query}`
    : `${GOOGLE_DRIVE_UPLOAD_ROOT}/files?${query}`;
  const contentType = record.type || record.blob.type || "application/octet-stream";
  const initiation = await chapterWordDriveRequest(url, {
    method: driveFileId ? "PATCH" : "POST",
    headers: {
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Type": contentType,
      "X-Upload-Content-Length": String(record.blob.size),
    },
    body: JSON.stringify({
      name: record.name,
      ...(driveFileId
        ? {}
        : {
            parents: [folderId],
            appProperties: { fableWordFile: "1" },
          }),
    }),
  });
  const uploadUrl = initiation.headers.get("Location");
  assertSession();
  if (!uploadUrl) throw new Error("Google Drive ไม่ได้ส่ง URL สำหรับอัปโหลดไฟล์กลับมา");
  const uploadResponse = await chapterWordDriveRequest(uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": contentType },
    body: record.blob,
  });
  const uploaded = await uploadResponse.json();
  const uploadedId = uploaded.id || driveFileId;
  if (!uploadedId) throw new Error("Google Drive อัปโหลดเสร็จแล้วแต่ไม่ส่งรหัสไฟล์กลับมา");
  return { driveFileId: uploadedId, folderId };
}

export async function downloadChapterWordFileFromDrive(driveFileId) {
  const response = await chapterWordDriveRequest(
    `${GOOGLE_DRIVE_API_ROOT}/files/${encodeURIComponent(driveFileId)}?alt=media`
  );
  return response.blob();
}

export async function renameChapterWordDriveFile(driveFileId, name) {
  await chapterWordDriveRequest(
    `${GOOGLE_DRIVE_API_ROOT}/files/${encodeURIComponent(driveFileId)}?fields=id,name`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    }
  );
}

export async function trashChapterWordDriveFile(driveFileId) {
  const response = await chapterWordDriveRequest(
    `${GOOGLE_DRIVE_API_ROOT}/files/${encodeURIComponent(driveFileId)}?fields=id,trashed`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ trashed: true }),
    }
  );
  const file = await response.json();
  if (file.id !== driveFileId || file.trashed !== true)
    throw new Error("Google Drive ยังไม่ยืนยันการย้ายไฟล์ไปถังขยะ");
}

export function resetDriveAccess() {
  driveAccessToken = null;
  driveTokenUserUid = null;
  driveFolderId = null;
  driveFolderUserUid = null;
  const button = $("#chapter-word-connect-drive");
  if (button) button.disabled = false;
}
