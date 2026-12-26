import { authorize } from "../../_shared/fable-access.js";
import { errorResponse, readJson, requireValue } from "../../_shared/fable-cloud.js";
import { execute } from "../../_shared/fable-records.js";
import { jsonResponse } from "../../_shared/drive-oauth.js";

export async function onRequest({ request, env }) {
  try {
    requireValue(new URL(request.url).origin === "https://mynovel-app.pages.dev" &&
      !request.headers.has("Origin"), "ใช้ตัวเชื่อม Fable MCP เท่านั้น", 403);
    const scope = await authorize(request, env);
    const body = await readJson(request, 32 * 1024 * 1024);
    return jsonResponse(await execute(scope, body));
  } catch (error) {
    return errorResponse(error);
  }
}
