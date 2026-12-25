import { access } from "../../_shared/fable-access.js";
import { jsonResponse } from "../../_shared/drive-oauth.js";
import { readJson, errorResponse, requireValue } from "../../_shared/fable-cloud.js";

export async function onRequest({ request, env }) {
  try {
    requireValue(new URL(request.url).origin === "https://mynovel-app.pages.dev", "ใช้เว็บหลักเท่านั้น", 403);
    return jsonResponse(await access(request, env, await readJson(request, 16384)));
  } catch (error) {
    return errorResponse(error);
  }
}
