import { unpackWordDocument } from "./zip.js";

// Small files finish faster inline. The caller handles DOMParser and layout.
export async function readWordPackage(blob) {
  if (blob.size < 64 * 1024 || typeof Worker !== "function") return unpackWordDocument(blob);
  let worker, reply;
  try {
    worker = new Worker(new URL("./package-worker.js", import.meta.url), { type: "module" });
    reply = await new Promise((resolve, reject) => {
      worker.onmessage = event => resolve(event.data);
      worker.onmessageerror = reject;
      worker.onerror = event => {
        event.preventDefault();
        reject(event);
      };
      worker.postMessage(blob);
    });
  } catch {
    // A blocked or unavailable module worker must not prevent opening the file.
    return unpackWordDocument(blob);
  } finally {
    worker?.terminate();
  }
  if (reply.error) throw new Error(reply.error);
  return reply.result;
}
