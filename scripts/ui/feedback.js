import { $ } from "./dom.js";

export function setSaveStatus(message) {
  $("#save-label").textContent = message;
}

export function showProjectLoadError(page, error) {
  const container = document.getElementById(page);
  if (!container) return;
  let message = container.querySelector(".project-data-load-error");
  if (!message) {
    message = document.createElement("p");
    message.className = "project-data-load-error";
    message.setAttribute("role", "alert");
    message.style.cssText =
      "margin:16px;padding:12px;border:1px solid #b75b4b;border-radius:10px;color:#ffd2c9;background:#3a201d";
    container.prepend(message);
  }
  message.textContent = `โหลดข้อมูลไม่สำเร็จ: ${error?.message || "กรุณาตรวจสอบการเชื่อมต่อแล้วลองใหม่"}`;
}
