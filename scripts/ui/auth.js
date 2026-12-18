import { authenticatedUser } from "../app/session.js";
import { $ } from "./dom.js";

export function updateAuthGate(
  message,
  { error = false, allowSignin = false, allowRetry = false, allowSignout = false, showSetup = false } = {}
) {
  $("#auth-message").textContent = message;
  $("#auth-message").toggleAttribute("role", error);
  if (error) $("#auth-message").setAttribute("role", "alert");
  $("#google-signin").hidden = !allowSignin;
  $("#google-signin").disabled = !allowSignin;
  $("#auth-retry").hidden = !allowRetry;
  $("#auth-signout").hidden = !allowSignout;
  $("#auth-setup-hint").hidden = !showSetup;
  $("#auth-gate").hidden = false;
}

export function reportCloudError(error) {
  console.error("Could not sync Fable workspace:", error);
  const message =
    error?.code === "PERMISSION_DENIED"
      ? "เข้าใช้ฐานข้อมูลไม่ได้ กรุณาตรวจสอบว่าเปิด Realtime Database และเผยแพร่ database.rules.json แล้ว"
      : `ซิงก์ข้อมูลไม่สำเร็จ: ${error?.message || "กรุณาตรวจสอบการเชื่อมต่อแล้วลองอีกครั้ง"}`;
  if (authenticatedUser) {
    $("#save-label").textContent = "ซิงก์ไม่สำเร็จ";
    updateAuthGate(message, { error: true, allowRetry: true, allowSignout: true });
  } else {
    updateAuthGate(message, { error: true, allowSignin: true });
  }
}
