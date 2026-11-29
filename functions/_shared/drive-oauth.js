function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

function requestError(message, status) {
  return Object.assign(new Error(message), { status });
}

export async function validateDriveRequest(request, env, { requirePopupHeader = false } = {}) {
  if (request.headers.get("Origin") !== new URL(request.url).origin) {
    throw requestError("คำขอมาจากเว็บไซต์ที่ไม่ได้รับอนุญาต", 403);
  }
  if (!request.headers.get("Content-Type")?.toLowerCase().startsWith("application/json")) {
    throw requestError("รูปแบบข้อมูลคำขอไม่รองรับ", 415);
  }
  if (requirePopupHeader && request.headers.get("X-Requested-With") !== "XmlHttpRequest") {
    throw requestError("คำขออนุญาต Google ไม่ถูกต้อง", 403);
  }

  const authorization = request.headers.get("Authorization") || "";
  const match = authorization.match(/^Bearer ([\w.-]+)$/);
  if (!match) throw requestError("กรุณาเข้าสู่ระบบใหม่", 401);
  if (!env.FIREBASE_API_KEY?.trim()) {
    throw requestError("เจ้าของเว็บยังไม่ได้ตั้งค่า Firebase API key ใน Cloudflare", 503);
  }

  const response = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(env.FIREBASE_API_KEY.trim())}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken: match[1] })
    }
  );
  const result = await response.json().catch(() => ({}));
  const uid = result.users?.[0]?.localId;
  if (!response.ok || typeof uid !== "string" || !uid) {
    throw requestError("เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่", 401);
  }
  return uid;
}

export async function readDriveJson(request) {
  const text = await request.text();
  if (new TextEncoder().encode(text).length > 16_384) {
    throw requestError("ข้อมูลคำขอมีขนาดใหญ่เกินกำหนด", 413);
  }
  try {
    const body = JSON.parse(text);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new Error("invalid body");
    }
    return body;
  } catch {
    throw requestError("ข้อมูลคำขอไม่ถูกต้อง", 400);
  }
}

export function requireDriveOAuthConfig(env) {
  if (!env.GOOGLE_OAUTH_CLIENT_ID?.trim() ||
      !env.GOOGLE_OAUTH_CLIENT_SECRET?.trim() ||
      !env.DRIVE_TOKEN_ENCRYPTION_KEY?.trim() ||
      !env.DRIVE_TOKENS) {
    throw requestError("เจ้าของเว็บยังตั้งค่าระบบเชื่อมต่อ Google Drive ไม่ครบ", 503);
  }
}

export function driveErrorResponse(error) {
  return jsonResponse(
    { error: error.message || "เชื่อมต่อ Google Drive ไม่สำเร็จ" },
    Number.isInteger(error.status) ? error.status : 500
  );
}

function decodeBase64(value) {
  try {
    const binary = atob(value);
    return Uint8Array.from(binary, character => character.charCodeAt(0));
  } catch {
    throw requestError("การตั้งค่ารหัสเข้ารหัส Drive ใน Cloudflare ไม่ถูกต้อง", 503);
  }
}

function encodeBase64(value) {
  let binary = "";
  value.forEach(byte => { binary += String.fromCharCode(byte); });
  return btoa(binary);
}

async function getEncryptionKey(env, usages) {
  const raw = decodeBase64(env.DRIVE_TOKEN_ENCRYPTION_KEY.trim());
  if (raw.byteLength !== 32) {
    throw requestError("รหัสเข้ารหัส Drive ใน Cloudflare ต้องมีข้อมูล 32 ไบต์ในรูปแบบ Base64", 503);
  }
  return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, usages);
}

export async function encryptDriveRefreshToken(token, env) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await getEncryptionKey(env, ["encrypt"]);
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(token)
  );
  return { iv: encodeBase64(iv), ciphertext: encodeBase64(new Uint8Array(ciphertext)) };
}

export async function decryptDriveRefreshToken(record, env) {
  if (!record || record.version !== 1 || typeof record.iv !== "string" ||
      typeof record.ciphertext !== "string") {
    throw requestError("ข้อมูลสิทธิ์ Google Drive ที่บันทึกไว้ไม่ถูกต้อง", 500);
  }
  const key = await getEncryptionKey(env, ["decrypt"]);
  try {
    const plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: decodeBase64(record.iv) },
      key,
      decodeBase64(record.ciphertext)
    );
    return new TextDecoder().decode(plaintext);
  } catch {
    throw requestError("ถอดรหัสสิทธิ์ Google Drive ไม่สำเร็จ กรุณาเชื่อมต่อ Google Drive ใหม่", 500);
  }
}

export async function exchangeGoogleToken(parameters) {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(parameters)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = typeof result.error_description === "string"
      ? result.error_description.slice(0, 240)
      : typeof result.error === "string" ? result.error : "";
    const action = parameters.grant_type === "refresh_token"
      ? "ต่ออายุสิทธิ์ Drive"
      : "แลกรหัสอนุญาต Google";
    const error = requestError(
      `Google ไม่สามารถ${action} ได้${detail ? `: ${detail}` : ""}`,
      response.status === 400 || response.status === 401 ? 401 : 502
    );
    error.oauthError = result.error;
    throw error;
  }
  if (typeof result.access_token !== "string" ||
      !Number.isFinite(result.expires_in) || result.expires_in <= 0) {
    throw requestError("Google ไม่ได้ส่ง access token ที่ถูกต้องกลับมา", 502);
  }
  return result;
}

export { jsonResponse, requestError };
