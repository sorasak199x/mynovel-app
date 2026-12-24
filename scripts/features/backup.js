import { isCoverPhoto, isPresetCover } from "../data/covers.js";
import { authenticatedUser, data, libraryStore, setActiveProject, workspace } from "../app/session.js";
import { hasLegacyProjectContent, normalizeNovel } from "../data/models.js";
import { readProjectSection } from "../data/projects.js";
import { cacheWorkspaceLocally, queueCloudWorkspaceSave } from "../data/save.js";
import { PROJECT_SECTIONS } from "../data/schema.js";
import { renderLibrary } from "./library.js";
import { $, localDateKey } from "../ui/dom.js";

async function loadFullProjectForBackup(summary) {
  if (libraryStore) return libraryStore.full(summary);
  if (summary.storageSchema !== 2 || hasLegacyProjectContent(summary)) {
    return normalizeNovel(summary);
  }
  const project = normalizeNovel(summary);
  for (const section of Object.keys(PROJECT_SECTIONS)) {
    Object.assign(project, await readProjectSection(summary, section));
  }
  ["storageSchema", "characterCount", "checklistStatus", "chapterIndex", "sectionVersions"].forEach(
    key => delete project[key]
  );
  return project;
}

$("#export-workspace").addEventListener("click", async () => {
  const button = $("#export-workspace");
  button.disabled = true;
  try {
    const projects = await Promise.all(workspace.projects.map(loadFullProjectForBackup));
    const backup = {
      format: "fable-workspace-backup",
      version: 1,
      exportedAt: new Date().toISOString(),
      workspace: { projects, activeProjectId: workspace.activeProjectId },
    };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `fable-backup-${localDateKey(new Date())}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    console.error("Could not export complete Fable workspace:", error);
    window.alert(`ส่งออกข้อมูลสำรองไม่สำเร็จ: ${error.message || "กรุณาลองใหม่"}`);
  } finally {
    button.disabled = false;
  }
});

$("#import-workspace").addEventListener("click", () => $("#import-workspace-file").click());

$("#import-workspace-file").addEventListener("change", async event => {
  const file = event.target.files?.[0];
  event.target.value = "";
  if (!file) return;
  try {
    const backup = JSON.parse(await file.text());
    const projects =
      backup?.format === "fable-workspace-backup" && backup.version === 1 ? backup.workspace?.projects : null;
    if (
      !Array.isArray(projects) ||
      projects.some(project => !project || typeof project !== "object" || typeof project.id !== "string")
    ) {
      throw new Error("ไฟล์นี้ไม่ใช่ข้อมูลสำรอง Fable ที่รองรับ");
    }
    if (projects.some(({ cover }) => cover != null && !isPresetCover(cover) && !isCoverPhoto(cover))) {
      throw new Error("รูปปกในไฟล์สำรองไม่ถูกต้อง กรุณาตรวจสอบไฟล์อีกครั้ง");
    }
    const imported = projects.map(normalizeNovel);
    const merged = new Map(workspace.projects.map(project => [project.id, project]));
    imported.forEach(project => merged.set(project.id, project));
    workspace.projects = [...merged.values()];
    const activeId = backup.workspace.activeProjectId;
    if (imported.some(project => project.id === activeId)) workspace.activeProjectId = activeId;
    if (data && imported.some(project => project.id === data.id)) {
      setActiveProject(workspace.projects.find(project => project.id === data.id) || null);
    }
    cacheWorkspaceLocally();
    if (authenticatedUser) await queueCloudWorkspaceSave();
    renderLibrary();
    alert(`นำเข้าข้อมูลนิยาย ${imported.length} เรื่องเรียบร้อยแล้ว\nข้อมูลที่มี ID เดียวกันจะถูกแทนที่ด้วยข้อมูลจากไฟล์สำรอง`);
  } catch (error) {
    console.error("Could not import Fable backup:", error);
    alert(error.message || "นำเข้าข้อมูลไม่สำเร็จ");
  }
});
