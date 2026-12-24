import { $ } from "./dom.js";
import { isCoverPhoto } from "../data/covers.js";

const canvas = $("#cover-crop");
const zoom = $("#cover-zoom");
const clamp = (value, max) => Math.max(-max, Math.min(max, value));
let bitmap;
let drag;
let x = 0, y = 0;

// Offsets are fractions of the visible frame. Use the same crop on the
// responsive preview canvas and the larger saved image.
function paint(target = canvas) {
  if (!bitmap) return;
  const { width, height } = target;
  const scale = Math.max(width / bitmap.width, height / bitmap.height) * Number(zoom.value);
  const w = bitmap.width * scale;
  const h = bitmap.height * scale;
  x = clamp(x, Math.max(0, (w / width - 1) / 2));
  y = clamp(y, Math.max(0, (h / height - 1) / 2));
  const ctx = target.getContext("2d");
  ctx.fillStyle = "#f6f3ec";
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, (width - w) / 2 + width * x, (height - h) / 2 + height * y, w, h);
}

function center() {
  x = y = 0;
  zoom.value = "1";
  paint();
}

export function clearCrop() {
  bitmap?.close();
  bitmap = drag = null;
  canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
  toggleCrop(false);
}

export function toggleCrop(visible) {
  canvas.hidden = $("#cover-adjust").hidden = !visible;
  $("#cover-preview").hidden = visible;
  $("#restore-crop").hidden = visible || !bitmap;
}

export async function readCoverFile(file) {
  if (file.size > 10 * 1024 * 1024) throw new Error("ไฟล์ใหญ่เกิน 10 MB กรุณาเลือกรูปขนาดเล็กลง");
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const starts = (offset, text) => [...text].every((ch, i) => header[offset + i] === ch.charCodeAt(0));
  if (!starts(0, "\xff\xd8\xff") && !starts(0, "\x89PNG\r\n\x1a\n") &&
      !(starts(0, "RIFF") && starts(8, "WEBP"))) {
    throw new Error("กรุณาเลือกรูป JPG, PNG หรือ WebP");
  }
  try {
    return await createImageBitmap(file);
  } catch {
    throw new Error("เปิดรูปนี้ไม่ได้ กรุณาตรวจสอบไฟล์หรือเลือกรูปอื่น");
  }
}

export function showCrop(image) {
  clearCrop();
  bitmap = image;
  toggleCrop(true);
  center();
  canvas.focus({ preventScroll: true });
}

export function croppedPhoto() {
  if (!bitmap) return null;
  const output = document.createElement("canvas");
  output.width = 600;
  output.height = 840;
  paint(output);
  for (const quality of [0.88, 0.74, 0.58, 0.4]) {
    const photo = output.toDataURL("image/jpeg", quality);
    if (isCoverPhoto(photo)) return photo;
  }
  throw new Error("บันทึกรูปนี้ไม่ได้ กรุณาเลือกรูปอื่น");
}

zoom.addEventListener("input", () => paint());
$("#cover-center").addEventListener("click", center);
canvas.addEventListener("pointerdown", event => {
  if (event.button !== 0 || drag) return;
  canvas.setPointerCapture(event.pointerId);
  drag = { id: event.pointerId, left: event.clientX, top: event.clientY, x, y };
});
canvas.addEventListener("pointermove", event => {
  if (event.pointerId !== drag?.id) return;
  x = drag.x + (event.clientX - drag.left) / canvas.clientWidth;
  y = drag.y + (event.clientY - drag.top) / canvas.clientHeight;
  paint();
});
canvas.addEventListener("lostpointercapture", () => { drag = null; });
canvas.addEventListener("keydown", event => {
  const step = event.shiftKey ? 0.1 : 0.02;
  switch (event.key) {
    case "ArrowLeft": x -= step; break;
    case "ArrowRight": x += step; break;
    case "ArrowUp": y -= step; break;
    case "ArrowDown": y += step; break;
    default: return;
  }
  event.preventDefault();
  paint();
});
