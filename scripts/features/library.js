import { showPage } from "../app/router.js";
import {
  authGeneration,
  authenticatedUser,
  cloudWorkspaceLoaded,
  data,
  firebaseDatabaseApi,
  libraryStore,
  setActiveProject,
  workspace,
} from "../app/session.js";
import { deleteLocalProjectSections, loadedSectionsFor } from "../data/indexed-db.js";
import { projectContentReference } from "../data/keys.js";
import { legacyProjectKey, pendingLegacyProjectPayloads } from "../data/local.js";
import { makeNovel, normalizeNovel, projectChecklistStatus, summarizeProject } from "../data/models.js";
import { ensureActiveProjectSections } from "../data/projects.js";
import { save } from "../data/save.js";
import { ACCOUNT_CACHE_PREFIX, PROJECT_SECTIONS } from "../data/schema.js";
import { checkinProjectCache, renderCheckins, resetCheckinSelection } from "./checkins.js";
import { deleteChapterWordArchiveFilesForNovel } from "./word/archive.js";
import { $, escapeHTML } from "../ui/dom.js";
import { showProjectLoadError } from "../ui/feedback.js";

function libraryCardCacheKey(uid) {
  return ACCOUNT_CACHE_PREFIX + uid + ":library-cards";
}

export function checklistStatus(project) {
  return projectChecklistStatus(project);
}

export function renderLibrary() {
  const loading = Boolean(authenticatedUser && !cloudWorkspaceLoaded);
  let cards = workspace.projects;
  if (authenticatedUser) {
    const key = libraryCardCacheKey(authenticatedUser.uid);
    if (loading) {
      cards = [];
      try {
        const saved = JSON.parse(localStorage.getItem(key));
        if (Array.isArray(saved))
          cards = saved.filter(card => card && typeof card.id === "string" && typeof card.title === "string");
      } catch {}
    } else {
      const summary = cards.map(({ id, title, genre, characters, characterCount }) => ({
        id,
        title,
        genre,
        characterCount: characterCount ?? characters?.length ?? 0,
      }));
      try {
        localStorage.setItem(key, JSON.stringify(summary));
      } catch {}
    }
  }
  $("#novel-grid").innerHTML = cards.length
    ? cards
        .map(
          project => `
        <article class="novel-card">
          <button type="button" class="novel-open-button" data-open-novel="${escapeHTML(project.id)}" ${loading ? "disabled" : ""}>
            <span class="novel-card-top"><span><span class="novel-title">${escapeHTML(project.title || "นิยายไม่มีชื่อ")}</span><span class="novel-genre">${escapeHTML(project.genre || "ยังไม่ได้ระบุแนวเรื่อง")}</span></span><span class="novel-cover">${escapeHTML((project.title || "น").slice(0, 1))}</span></span>
            <span class="novel-meta"><span>${loading ? "กำลังโหลด…" : escapeHTML(checklistStatus(project))}</span><span>${Number(project.characterCount ?? project.characters?.length) || 0} ตัวละคร</span></span>
          </button>
          ${
            loading
              ? ""
              : `<details class="novel-options">
            <summary aria-label="ตัวเลือกเพิ่มเติมสำหรับ ${escapeHTML(project.title || "นิยายไม่มีชื่อ")}" title="ตัวเลือกเพิ่มเติม">⋯</summary>
            <div class="novel-options-menu">${project.syncConflictBackups?.length ? `<button type="button" data-download-sync-backup="${escapeHTML(project.id)}">ดาวน์โหลดข้อมูลที่ซิงก์ขัดกัน</button>` : ""}<button type="button" data-delete-novel="${escapeHTML(project.id)}">ลบนิยายถาวร</button></div>
          </details>`
          }
        </article>`
        )
        .join("")
    : loading
      ? `<div class="library-empty" role="status">กำลังโหลดรายชื่อนิยาย…</div>`
      : `<div class="library-empty"><strong>ยังไม่มีนิยายในพื้นที่ทำงาน</strong>สร้างนิยายเรื่องแรกเพื่อเริ่มวางโครงเรื่องและเก็บไอเดีย</div>`;
  $("#novel-grid")
    .querySelectorAll("[data-open-novel]")
    .forEach(card => card.addEventListener("click", () => openNovel(card.dataset.openNovel)));
  $("#novel-grid")
    .querySelectorAll("[data-download-sync-backup]")
    .forEach(
      button =>
        (button.onclick = () => {
          const project = workspace.projects.find(item => item.id === button.dataset.downloadSyncBackup);
          if (!project?.syncConflictBackups?.length) return;
          const backup = { title: project.title, projectId: project.id, versions: project.syncConflictBackups };
          const url = URL.createObjectURL(
            new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" })
          );
          const link = document.createElement("a");
          link.href = url;
          link.download = "novel-sync-backup.json";
          link.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        })
    );
  $("#novel-grid")
    .querySelectorAll("[data-delete-novel]")
    .forEach(button =>
      button.addEventListener("click", () => {
        const project = workspace.projects.find(item => item.id === button.dataset.deleteNovel);
        if (!project) return;
        const confirmation = $("#delete-novel-confirmation");
        const dialog = $("#delete-novel-dialog");
        dialog.dataset.novelId = project.id;
        $("#delete-novel-message").textContent =
          `“${project.title || "นิยายไม่มีชื่อ"}” และข้อมูลทั้งหมดของเรื่องนี้จะถูกลบถาวร ไม่สามารถกู้คืนได้`;
        confirmation.value = "";
        confirmation.placeholder = project.title || "นิยายไม่มีชื่อ";
        $("#confirm-delete-novel").disabled = true;
        button.closest("details").open = false;
        dialog.showModal();
        confirmation.focus();
      })
    );
  renderCheckins();
}

let openNovelGeneration = 0;

async function openNovel(id) {
  const selectedProject = workspace.projects.find(project => project.id === id);
  if (!selectedProject) return;
  const generation = ++openNovelGeneration;
  if (libraryStore) {
    const store = libraryStore;
    try {
      await store.hydrate(selectedProject, ["overview"]);
    } catch (error) {
      if (store.current() && generation === openNovelGeneration) showProjectLoadError("library", error);
      return;
    }
    if (!store.current() || generation !== openNovelGeneration || !workspace.projects.includes(selectedProject))
      return;
  }
  if (libraryStore && data && data !== selectedProject) {
    libraryStore.release(data);
  }
  if (data?.storageSchema === 2 && data.id !== id) {
    const previousIndex = workspace.projects.findIndex(project => project.id === data.id);
    if (previousIndex >= 0) workspace.projects[previousIndex] = summarizeProject(data);
    loadedSectionsFor(data.id).clear();
  }
  setActiveProject(selectedProject.storageSchema === 2 ? normalizeNovel(selectedProject) : selectedProject);
  if (libraryStore && !data.characters) Object.assign(data, { ...makeNovel(data.title), ...data });
  const projectIndex = workspace.projects.findIndex(project => project.id === id);
  if (projectIndex >= 0) workspace.projects[projectIndex] = data;
  if (!libraryStore && data.storageSchema !== 2)
    Object.keys(PROJECT_SECTIONS).forEach(section => loadedSectionsFor(id).add(section));
  workspace.activeProjectId = data.id;
  try {
    if (!libraryStore) await ensureActiveProjectSections(id, ["overview"]);
    if (generation !== openNovelGeneration) return;
  } catch (error) {
    console.error("Could not open novel data:", error);
    showProjectLoadError(document.querySelector(".page.active")?.id || "library", error);
    return;
  }
  showPage("overview");
  save(0, "catalog");
}

const novelDialog = $("#novel-dialog");

$("#create-novel").addEventListener("click", () => {
  $("#novel-form").reset();
  novelDialog.showModal();
  $("#new-novel-title").focus();
});

$("#close-novel-dialog").addEventListener("click", () => novelDialog.close());

$("#cancel-novel-dialog").addEventListener("click", () => novelDialog.close());

const deleteNovelDialog = $("#delete-novel-dialog");
const closeDeleteNovelDialog = () => {
  deleteNovelDialog.close();
  $("#delete-novel-confirmation").value = "";
  $("#confirm-delete-novel").disabled = true;
};

export function resetLibrarySession() {
  ++openNovelGeneration;
  novelDialog.close();
  $("#novel-form").reset();
  closeDeleteNovelDialog();
  delete deleteNovelDialog.dataset.novelId;
  $("#delete-novel-message").textContent = "";
  $("#delete-novel-confirmation").placeholder = "";
}

$("#close-delete-novel-dialog").addEventListener("click", closeDeleteNovelDialog);

$("#cancel-delete-novel").addEventListener("click", closeDeleteNovelDialog);

$("#delete-novel-confirmation").addEventListener("input", event => {
  const project = workspace.projects.find(item => item.id === deleteNovelDialog.dataset.novelId);
  $("#confirm-delete-novel").disabled = !project || event.target.value !== (project.title || "นิยายไม่มีชื่อ");
});

$("#confirm-delete-novel").addEventListener("click", async () => {
  const project = workspace.projects.find(item => item.id === deleteNovelDialog.dataset.novelId);
  if (!project || $("#delete-novel-confirmation").value !== (project.title || "นิยายไม่มีชื่อ")) return;
  const confirmButton = $("#confirm-delete-novel");
  confirmButton.disabled = true;
  const generation = authGeneration;
  try {
    await deleteChapterWordArchiveFilesForNovel(project.id);
  } catch (error) {
    if (generation !== authGeneration) return;
    console.error("Could not remove Word archive for deleted novel:", error);
    window.alert(`ยังไม่ได้ลบนิยาย เนื่องจากจัดการคลังไฟล์ Word ไม่สำเร็จ กรุณาตรวจรายการไฟล์แล้วลองใหม่ · ${error.message}`);
    confirmButton.disabled = false;
    return;
  }
  if (generation !== authGeneration) return;
  try {
    if (window.indexedDB) await deleteLocalProjectSections(project.id, "local");
    if (generation !== authGeneration) return;
    if (authenticatedUser) {
      if (window.indexedDB) await deleteLocalProjectSections(project.id, authenticatedUser.uid);
      if (generation !== authGeneration) return;
      if (!libraryStore && firebaseDatabaseApi.remove)
        await firebaseDatabaseApi.remove(projectContentReference(authenticatedUser, project.id));
    }
  } catch (error) {
    if (generation !== authGeneration) return;
    console.error("Could not remove split novel data:", error);
    window.alert(`ลบนิยายไม่สำเร็จ: ${error.message || "ลบข้อมูลที่แยกเก็บไว้ไม่ได้"}`);
    confirmButton.disabled = false;
    return;
  }
  if (generation !== authGeneration) return;
  pendingLegacyProjectPayloads.delete(legacyProjectKey(project.id));
  if (authenticatedUser) pendingLegacyProjectPayloads.delete(legacyProjectKey(project.id, authenticatedUser.uid));
  checkinProjectCache.delete(project.id);
  if (libraryStore) libraryStore.dropChat(project.id);
  else delete workspace.assistantChats[project.id];
  const deletingActiveProject = data?.id === project.id;
  workspace.projects = workspace.projects.filter(item => item.id !== project.id);
  if (workspace.activeProjectId === project.id) workspace.activeProjectId = null;
  if (deletingActiveProject) setActiveProject(null);
  resetCheckinSelection(project.id);
  closeDeleteNovelDialog();
  save(250, "catalog");
  if (deletingActiveProject) showPage("library");
  else renderLibrary();
});

$("#novel-form").addEventListener("submit", event => {
  event.preventDefault();
  const project = makeNovel($("#new-novel-title").value.trim(), $("#new-novel-genre").value.trim());
  workspace.projects.push(project);
  save(250, "catalog");
  novelDialog.close();
  renderLibrary();
  openNovel(project.id);
});
