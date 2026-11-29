import {
  driveErrorResponse,
  decryptDriveRefreshToken,
  encryptDriveRefreshToken,
  exchangeGoogleToken,
  readDriveJson,
  requireDriveOAuthConfig,
  validateDriveRequest,
  jsonResponse,
  requestError
} from "../../_shared/drive-oauth.js";

export async function onRequestPost({ request, env }) {
  try {
    const uid = await validateDriveRequest(request, env, { requirePopupHeader: true });
    requireDriveOAuthConfig(env);
    const body = await readDriveJson(request);
    if (typeof body.code !== "string" || !body.code.trim() || body.code.length > 8_192) {
      throw requestError("ไม่พบรหัสอนุญาตจาก Google กรุณาเชื่อมต่อใหม่", 400);
    }

    const tokens = await exchangeGoogleToken({
      code: body.code,
      client_id: env.GOOGLE_OAUTH_CLIENT_ID.trim(),
      client_secret: env.GOOGLE_OAUTH_CLIENT_SECRET.trim(),
      redirect_uri: new URL(request.url).origin,
      grant_type: "authorization_code"
    });

    let refreshToken = tokens.refresh_token;
    if (typeof refreshToken !== "string" || !refreshToken) {
      const saved = await env.DRIVE_TOKENS.get(uid);
      if (saved) {
        let record;
        try {
          record = JSON.parse(saved);
        } catch {
          throw requestError("ข้อมูลสิทธิ์ Google Drive ที่บันทึกไว้ไม่ถูกต้อง", 500);
        }
        refreshToken = await decryptDriveRefreshToken(record, env);
      }
    }
    if (!refreshToken) {
      throw requestError(
        "Google ไม่ได้ส่ง refresh token มา กรุณาตรวจ OAuth client ใน Cloudflare แล้วลองอนุญาตอีกครั้ง",
        502
      );
    }

    const encrypted = await encryptDriveRefreshToken(refreshToken, env);
    await env.DRIVE_TOKENS.put(uid, JSON.stringify({
      version: 1,
      ...encrypted,
      updatedAt: Date.now()
    }));
    return jsonResponse({
      accessToken: tokens.access_token,
      expiresIn: tokens.expires_in
    });
  } catch (error) {
    return driveErrorResponse(error);
  }
}
