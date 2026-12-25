import { validateDriveRequest } from "./drive-oauth.js";
import { cloud, findProject, firebaseFetch, invalidSession, requireValue } from "./fable-cloud.js";

const utf8 = new TextEncoder();
const storePath = "codexAccess";
const ttl = 30 * 86400;
const slot = device => "fable-mcp-v1:" + device;
const bytes = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));
const base64 = value => btoa(String.fromCharCode(...new Uint8Array(value)));
const configured = env => requireValue(env.DRIVE_TOKENS && env.DRIVE_TOKEN_ENCRYPTION_KEY &&
  env.FIREBASE_API_KEY, "ต้องตั้งค่าพื้นที่เก็บสิทธิ์และกุญแจของ Fable ก่อน", 503);

export async function deviceId(secret) {
  const hash = await crypto.subtle.digest("SHA-256", utf8.encode(secret));
  return base64(hash).slice(0, 24).replaceAll("+", "-").replaceAll("/", "_");
}

// Derive a separate key for MCP and bind each ciphertext to its KV slot.
async function tokenKey(env) {
  const raw = bytes(env.DRIVE_TOKEN_ENCRYPTION_KEY.trim());
  requireValue(raw.length === 32, "กุญแจยืนยันสิทธิ์ไม่พร้อม", 503);
  const material = await crypto.subtle.importKey("raw", raw, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({
    name: "HKDF", hash: "SHA-256", salt: utf8.encode("Fable"), info: utf8.encode("mcp/grant/v1"),
  }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
async function saveGrant(env, grant) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = slot(grant.device);
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: utf8.encode(key) },
    await tokenKey(env), utf8.encode(JSON.stringify(grant)));
  await env.DRIVE_TOKENS.put(key, JSON.stringify({ iv: base64(iv), value: base64(cipher) }),
    { expiration: Math.ceil(grant.expires / 1000) });
}
async function getGrant(env, device) {
  const key = slot(device);
  const record = await env.DRIVE_TOKENS.get(key, "json");
  requireValue(record, invalidSession, 401);
  const data = await crypto.subtle.decrypt({
    name: "AES-GCM", iv: bytes(record.iv), additionalData: utf8.encode(key),
  }, await tokenKey(env), bytes(record.value));
  const grant = JSON.parse(new TextDecoder().decode(data));
  requireValue(grant.device === device && grant.expires > Date.now(), invalidSession, 401);
  return grant;
}
async function renew(env, refreshToken, uid) {
  const response = await firebaseFetch("https://securetoken.googleapis.com/v1/token?key=" +
    encodeURIComponent(env.FIREBASE_API_KEY.trim()), {
    method: "POST",
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken }),
  });
  requireValue(response.ok, invalidSession, 401);
  const session = await response.json();
  requireValue(session.user_id === uid && session.id_token && session.refresh_token, invalidSession, 401);
  return session;
}

export async function access(request, env, body) {
  configured(env);
  const uid = await validateDriveRequest(request, env);
  const db = cloud(uid, request.headers.get("Authorization").slice(7));
  const { value: current, tag } = await db(storePath);
  if (body.action === "status") {
    if (!current || current.expires <= Date.now()) return { connected: false };
    return { connected: true, project: current.project, write: current.write,
      expires: current.expires, suffix: current.device.slice(-5), id: current.id };
  }
  if (body.action === "revoke") {
    requireValue(current?.id && body.id === current.id, "สิทธิ์เปลี่ยนไปแล้ว โปรดตรวจสอบอีกครั้ง", 409);
    await db(storePath, null, tag);
    // The RTDB check below is authoritative even if a KV replica still has the old ciphertext.
    if (/^[\w-]{24}$/.test(current.device)) {
      const saved = await getGrant(env, current.device).catch(() => null);
      if (saved?.uid === uid && saved.id === current.id) await env.DRIVE_TOKENS.delete(slot(current.device));
    }
    return { connected: false };
  }
  const { device, project, write, refreshToken } = body;
  requireValue(body.action === "connect" && typeof project === "string" && project &&
    typeof write === "boolean" && typeof device === "string" && /^[\w-]{24}$/.test(device) &&
    typeof refreshToken === "string" && refreshToken);
  requireValue(!current || current.expires <= Date.now(), "ยกเลิกการเชื่อมต่อเดิมก่อน", 409);
  const bound = await getGrant(env, device).catch(error => {
    if (error.status !== 401) throw error;
    return null;
  });
  requireValue(!bound || bound.uid === uid, "เครื่องนี้เชื่อมกับบัญชีอื่นอยู่", 409);
  const session = await renew(env, refreshToken, uid);
  await findProject(db, project);
  const grant = { id: crypto.randomUUID(), project, device, write, expires: Date.now() + ttl * 1000 };
  await saveGrant(env, { ...grant, uid, refreshToken: session.refresh_token });
  await db(storePath, grant, tag);
  return { connected: true, project, write, id: grant.id, expires: grant.expires, suffix: device.slice(-5) };
}

export async function authorize(request, env) {
  configured(env);
  const match = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.get("Authorization") || "");
  requireValue(match, invalidSession, 401);
  const device = await deviceId(match[1]);
  const grant = await getGrant(env, device);
  const session = await renew(env, grant.refreshToken, grant.uid);
  const db = cloud(grant.uid, session.id_token);
  async function active() {
    const { value } = await db(storePath);
    requireValue(value && ["device","id","project","expires","write"].every(k => value[k] === grant[k])
      && value.expires > Date.now(), invalidSession, 401);
  }
  await active();
  if (session.refresh_token !== grant.refreshToken) {
    await saveGrant(env, { ...grant, refreshToken: session.refresh_token });
  }
  return { db, active, project: grant.project, write: grant.write, expires: grant.expires };
}
