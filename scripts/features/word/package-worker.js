import { unpackWordDocument } from "./zip.js";

self.onmessage = async ({ data: blob }) => {
  try {
    const result = await unpackWordDocument(blob);
    // All compressedData views reference the same input ZIP. Transfer it once
    // so embedded images and other untouched parts survive the next save.
    self.postMessage({ result }, [result.entries[0].compressedData.buffer]);
  } catch (error) {
    self.postMessage({ error: error.message || "เปิดไฟล์ Word ไม่สำเร็จ" });
  }
};
