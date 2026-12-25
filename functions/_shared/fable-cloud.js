// Only the account authenticated by Firebase can supply the workspace root.
// Every request uses the user's database rules, including reads after revocation.
import { requestError } from "./drive-oauth.js";

const base = "https://fable-novel-default-rtdb.firebaseio.com/users/";
export function requireValue(ok, reason = "คำขอไม่ถูกต้อง", status = 400) {
  if (!ok) throw requestError(reason, status);
}
export const invalidSession = "ให้เปิด Fable เพื่ออนุญาตการเชื่อมต่อใหม่";

// Our Workers compatibility date does not support redirect: "error".
// Reject redirects explicitly, without forwarding credentials to another URL.
export async function firebaseFetch(url, options) {
  let result;
  try {
    result = await fetch(url, { ...options, redirect: "manual" });
  } catch {
    throw requestError("เซิร์ฟเวอร์ Fable ติดต่อ Firebase ไม่สำเร็จ โปรดลองอีกครั้ง", 502);
  }
  requireValue(result.status < 300 || result.status >= 400,
    "Firebase ขอเปลี่ยนเส้นทาง ระบบจึงหยุดการเชื่อมต่อเพื่อป้องกันข้อมูลบัญชี", 502);
  return result;
}

export function cloud(uid, token) {
  requireValue(/^[a-zA-Z0-9_-]{1,128}$/.test(uid) && token, invalidSession, 401);
  return async function database(path, body, expected) {
    const url = new URL(base + uid + "/workspaceV3/" + path + ".json");
    url.searchParams.set("auth", token);
    const write = body !== undefined;
    const result = await firebaseFetch(url, {
      method: write ? "PUT" : "GET",
      headers: write ? { "Content-Type": "application/json", "If-Match": expected }
        : { "X-Firebase-ETag": "true" },
      body: write ? JSON.stringify(body) : undefined,
    });
    requireValue(result.status !== 412, "ข้อมูลเปลี่ยนแล้ว โปรดอ่านใหม่ก่อนบันทึก", 409);
    requireValue(result.ok, "อ่านหรือบันทึกข้อมูลคลาวด์ไม่สำเร็จ โปรดตรวจสอบสิทธิ์และอ่านใหม่", 502);
    if (write) return;
    const tag = result.headers.get("ETag");
    requireValue(tag, "ไม่พบเวอร์ชันของข้อมูล", 502);
    return { value: await result.json(), tag };
  };
}

export async function findProject(db, id) {
  const { value } = await db("catalog");
  requireValue(value?.version === 3 && value.projects, "เปิดคลังนิยายใน Fable ก่อนเชื่อมต่อ", 409);
  const matches = Object.entries(value.projects).filter(([, p]) => p?.id === id);
  requireValue(matches.length === 1 && /^\d+$/.test(matches[0][0]), "ไม่พบนิยายที่อนุญาต", 404);
  const path = "catalog/projects/" + matches[0][0];
  const { value: row, tag } = await db(path);
  requireValue(row?.id === id && row.parts, "รายการนิยายเปลี่ยนแล้ว โปรดเปิดใหม่", 409);
  return { path, tag, row };
}

export async function readJson(request, limit) {
  requireValue(request.method === "POST", "ใช้ POST เท่านั้น", 405);
  requireValue(request.headers.get("Content-Type")?.split(";")[0].trim() === "application/json", "ใช้ JSON เท่านั้น", 415);
  requireValue(request.body && Number(request.headers.get("Content-Length") || 0) <= limit,
    "ไม่พบข้อมูลหรือคำขอใหญ่เกินไป", 413);
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let text = "", bytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.length;
    if (bytes > limit) {
      await reader.cancel();
      throw requestError("คำขอใหญ่เกินไป", 413);
    }
    text += decoder.decode(value, { stream: true });
  }
  text += decoder.decode();
  let data;
  try { data = JSON.parse(text); } catch { throw requestError("JSON ไม่ถูกต้อง", 400); }
  requireValue(data && typeof data === "object" && !Array.isArray(data));
  return data;
}

export function errorResponse(e) {
  const known = Number.isInteger(e.status) && e.status >= 400 && e.status < 600;
  return Response.json({ error: known ? e.message : "บริการเชื่อมต่อ Codex ขัดข้อง โปรดลองอีกครั้ง" },
    { status: known ? e.status : 502, headers: { "Cache-Control": "no-store" } });
}
