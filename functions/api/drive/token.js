import {
  decryptDriveRefreshToken,
  driveErrorResponse,
  exchangeGoogleToken,
  requireDriveOAuthConfig,
  validateDriveRequest,
  jsonResponse,
  requestError
} from "../../_shared/drive-oauth.js";

export async function onRequestPost({ request, env }) {
  let uid;
  try {
    uid = await validateDriveRequest(request, env);
    requireDriveOAuthConfig(env);
    const saved = await env.DRIVE_TOKENS.get(uid);
    if (!saved) {
      throw requestError("ยังไม่ได้บันทึกสิทธิ์ Drive แบบต่อเนื่อง กรุณาเชื่อมต่อ Google Drive หนึ่งครั้ง", 404);
    }

    let record;
    try {
      record = JSON.parse(saved);
    } catch {
      throw requestError("ข้อมูลสิทธิ์ Google Drive ที่บันทึกไว้ไม่ถูกต้อง", 500);
    }
    const refreshToken = await decryptDriveRefreshToken(record, env);
    const tokens = await exchangeGoogleToken({
      client_id: env.GOOGLE_OAUTH_CLIENT_ID.trim(),
      client_secret: env.GOOGLE_OAUTH_CLIENT_SECRET.trim(),
      refresh_token: refreshToken,
      grant_type: "refresh_token"
    });
    return jsonResponse({
      accessToken: tokens.access_token,
      expiresIn: tokens.expires_in
    });
  } catch (error) {
    if (uid && error.oauthError === "invalid_grant") {
      await env.DRIVE_TOKENS?.delete(uid);
      error.message = "สิทธิ์ Google Drive ถูกยกเลิกหรือหมดอายุ กรุณาเชื่อมต่อ Google Drive อีกครั้ง";
    }
    return driveErrorResponse(error);
  }
}
