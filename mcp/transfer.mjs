import { mkdir, readFile, writeFile, lstat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { randomUUID, createHash } from "node:crypto";

const folder = join(homedir(), "Documents", "Codex", "FableMCP", "exchange");
const fail = error => ({ isError: true, content: [{ type: "text", text: JSON.stringify({ error }) }] });

export async function transfer({ action, project, sections, fileId, review }, send, directory = folder) {
  async function save(document, prefix) {
    const id = randomUUID();
    const path = join(directory, prefix + id + ".json");
    try {
      await mkdir(directory, { recursive: true });
      await writeFile(path, JSON.stringify(document, null, 2), { flag: "wx", mode: 0o600 });
      return { fileId: id, path };
    } catch { return fail("บันทึกไฟล์ในเครื่องไม่ได้ จึงหยุดก่อนนำเข้า"); }
  }
  if (action === "export") {
    const result = await send({ project, action, sections });
    if (result.isError) return result;
    const file = await save(result.document, "");
    if (file.isError) return file;
    return { ...file, project, sections: result.document.sections, revisions: result.revisions };
  }

  // Only accept generated filenames, never a caller-provided path.
  if (!/^[a-f0-9-]{36}$/.test(fileId)) return fail("รหัสไฟล์ไม่ถูกต้อง");
  const path = join(directory, fileId + ".json");
  let document;
  try {
    const stat = await lstat(path);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > 128 * 1024 * 1024) return fail("ไฟล์ไม่ถูกต้องหรือใหญ่เกินไป");
    document = JSON.parse((await readFile(path, "utf8")).replace(/^\uFEFF/, ""));
  } catch { return fail("อ่านไฟล์ JSON ไม่ได้ กรุณาตรวจไฟล์ที่ส่งออก"); }
  if (document?.format !== "fable-novel-exchange" || document.projectId !== project)
    return fail("รูปแบบไฟล์หรือรหัสนิยายไม่ตรงกัน");
  if (action === "validate") return send({ action, project, document });

  const current = await send({ action: "export", project, sections: document.sections });
  if (current.isError) return current;
  const digest = createHash("sha256").update(JSON.stringify([document, current.revisions])).digest("base64");
  if (digest !== review) return fail("ไฟล์หรือข้อมูลเปลี่ยนแล้ว กรุณาตรวจสอบใหม่");
  const backup = await save(current.document, "backup-");
  if (backup.isError) return backup;
  const result = await send({ action, project, document, review });
  return result.isError ? result : { ...result, backupPath: backup.path };
}
