import {
  authGeneration,
  authenticatedUser,
  firebaseDatabaseApi,
  setCloudWorkspaceLoaded,
  setLibraryStore,
  workspace,
} from "../app/session.js";
import { firebaseSafeKey } from "./keys.js";
import { LibraryStore, catalogData } from "./library-store.js";
import { loadWorkspace, loadWorkspaceForAccount } from "./local.js";
import { sameWorkspaceValue } from "./merge.js";
import {
  cloudProjectMetadataRecovered,
  materializeCachedProject,
  materializeCachedWorkspace,
  materializeSplitProject,
  normalizeCloudWorkspaceIndex,
  resetMetadataRecovery,
  workspaceRootReference,
} from "./migration.js";
import { hasLegacyProjectContent, normalizeMonolithicWorkspace, normalizeProjectRecords } from "./models.js";
import { save } from "./save.js";
import { LEGACY_CACHE_OWNER_KEY } from "./schema.js";

let stopWorkspaceListener = null;

// Check only phrase records, one at a time after the shelf is interactive.
// Immutable IDs let us skip clean records on subsequent visits. A lost draft
// or a failed upload leaves the old, unverified ID eligible for another pass.
export async function repairSavedPhraseTags(store) {
  const key = "fable-phrase-tags-v1:" + store.uid;
  let checked = new Set();
  try {
    checked = new Set(JSON.parse(localStorage.getItem(key) || "[]"));
  } catch { /* Storage is optional. */ }
  const clean = new Set();
  for (const project of [...workspace.projects]) {
    if (!store.current()) return;
    const state = store.rows.get(project);
    const ref = state?.entry.parts?.phrases;
    if (!ref) continue;
    if (checked.has(ref) || state.loaded.has("phrases")) {
      clean.add(ref);
      continue;
    }
    await new Promise(resolve => window.setTimeout(resolve, 0));
    if (!store.current()) return;
    if (!workspace.projects.includes(project) || state.entry.parts.phrases !== ref) continue;
    try {
      await store.readPhraseSection(project);
      if (!store.current()) return;
      clean.add(state.entry.parts.phrases);
    } catch (error) {
      // An unreadable record must not block other novels or be marked complete.
      if (store.current()) console.warn("Could not check saved phrase tags", error);
    } finally {
      if (!state.loaded.has("phrases") && !store.pending.has(ref)) store.values.delete(ref);
    }
  }
  if (store.current()) {
    try { localStorage.setItem(key, JSON.stringify([...clean])); } catch { /* optional cache */ }
  }
}

export async function loadSignedInWorkspace(user, generation, view) {
  const store = new LibraryStore(user, view);
  setLibraryStore(store);

  const snapshot = await firebaseDatabaseApi.get(store.index);
  if (!store.current() || generation !== authGeneration) return;
  let value = snapshot.val();
  if (!value) {
    view.setStatus("กำลังจัดเก็บคลังนิยายในรูปแบบใหม่ครั้งแรก…");
    resetMetadataRecovery();
    const rootReference = workspaceRootReference(user);
    const rootSnapshot = await firebaseDatabaseApi.get(rootReference);
    if (generation !== authGeneration || authenticatedUser?.uid !== user.uid) return;
    const indexSnapshot = rootSnapshot.child("index");
    let remoteWorkspace;
    if (indexSnapshot.exists()) {
      // Older split workspaces can still need the original local recovery data.
      loadWorkspace();
      const rawIndex = indexSnapshot.val();
      const remoteIndex = await normalizeCloudWorkspaceIndex(user, rawIndex);
      if (generation !== authGeneration || authenticatedUser?.uid !== user.uid) return;
      const projects = [];
      const retained =
        rawIndex?.schemaVersion === 2 &&
        Array.isArray(rawIndex.projects) &&
        rawIndex.projects.length > 0 &&
        !rawIndex.projects.some(hasLegacyProjectContent);
      for (const summary of remoteIndex.projects) {
        const sections = retained ? rootSnapshot.child("content/" + firebaseSafeKey(summary.id)) : null;
        projects.push(await materializeSplitProject(user, summary, sections));
      }
      const localCache = loadWorkspaceForAccount(user.uid);
      const remoteIds = new Set(projects.map(project => project.id));
      for (const localProject of normalizeProjectRecords(localCache.projects)) {
        if (!remoteIds.has(localProject.id)) {
          projects.push(await materializeCachedProject(user, localProject));
        }
      }
      remoteWorkspace = {
        projects,
        activeProjectId: remoteIndex.activeProjectId,
        assistantChats: remoteIndex.assistantChats,
      };
    } else {
      const rootValue = rootSnapshot.exists() ? rootSnapshot.val() : null;
      if (
        rootValue &&
        typeof rootValue === "object" &&
        !Array.isArray(rootValue) &&
        rootValue.projects !== undefined
      ) {
        remoteWorkspace = normalizeMonolithicWorkspace(rootValue);
      } else if (rootValue && Object.keys(rootValue).length) {
        throw new Error("พบข้อมูลคลาวด์ที่ไม่รู้จักรูปแบบ จึงยังไม่เขียนทับข้อมูลเดิม");
      } else {
        const localWorkspace = await materializeCachedWorkspace(user, loadWorkspaceForAccount(user.uid));
        if (generation !== authGeneration || authenticatedUser?.uid !== user.uid) return;
        remoteWorkspace = normalizeMonolithicWorkspace(localWorkspace);
      }
    }
    if (!store.current() || generation !== authGeneration) return;
    const migrated = {
      version: 3,
      projects: remoteWorkspace.projects.map(project => store.packProject(project)),
      activeProjectId: remoteWorkspace.activeProjectId,
      assistantChats: store.packChats(remoteWorkspace.assistantChats, {}),
    };
    // Copy first, publish last. The previous layout remains readable for recovery.
    try {
      await store.uploadAll(store.pending);
      const latest = await firebaseDatabaseApi.get(rootReference);
      if (!sameWorkspaceValue(rootSnapshot.val(), latest.val()))
        throw new Error("คลังเดิมเปลี่ยนระหว่างคัดลอก กรุณาลองอีกครั้ง");
    } catch (error) {
      const discarded = Object.fromEntries([...store.pending.keys()].map(key => ["records/" + key, null]));
      if (Object.keys(discarded).length) await firebaseDatabaseApi.update(store.root, discarded).catch(() => {});
      throw error;
    }
    if (!store.current() || generation !== authGeneration) return;
    const migration = await firebaseDatabaseApi.runTransaction(
      store.index,
      current => (current ? undefined : migrated),
      { applyLocally: false }
    );
    value = migration.snapshot.val();
    if (!value) throw new Error("ย้ายคลังนิยายไม่สำเร็จ กรุณาลองซิงก์อีกครั้ง");
    if (!migration.committed) {
      const garbage = Object.fromEntries([...store.pending.keys()].map(key => ["records/" + key, null]));
      if (Object.keys(garbage).length) await firebaseDatabaseApi.update(store.root, garbage);
    }
    store.pending.clear();
    store.values.clear();
  }
  const remote = catalogData(value);
  store.base = remote;
  let visible = remote;
  const draft = await store.resumeSlot();
  if (!store.current() || generation !== authGeneration) {
    store.releaseSlot?.();
    return;
  }
  if (draft) {
    const { base, next, records } = draft;
    try {
      visible = store.merge(base, next, remote);
    } catch (error) {
      // Let the owner open and export their draft even if a remote edit overlaps it.
      store.base = base;
      visible = next;
      store.error(error);
    }
    for (const [key, text] of Object.entries(records)) {
      store.pending.set(key, text);
      store.values.set(key, text);
    }
  }
  setCloudWorkspaceLoaded(true);
  view.setLoading(false);
  store.onPhraseRepair = () => save(250, "catalog");
  store.apply(visible);
  if (!localStorage.getItem(LEGACY_CACHE_OWNER_KEY)) localStorage.setItem(LEGACY_CACHE_OWNER_KEY, user.uid);
  if (stopWorkspaceListener) stopWorkspaceListener();
  stopWorkspaceListener = firebaseDatabaseApi.onValue(
    store.index,
    snapshot => {
      if (!store.current() || generation !== authGeneration) return;
      void store
        .enqueue(async () => {
          // A previous write can complete before this queued notification. Read the
          // newest catalog when reconciling rather than applying an obsolete event.
          const observed = catalogData(snapshot.val());
          if (sameWorkspaceValue(observed, store.base)) return;
          const latest = catalogData((await firebaseDatabaseApi.get(store.index)).val());
          if (!store.current() || sameWorkspaceValue(latest, store.base)) return;
          const desired = store.pack();
          const merged = store.merge(store.base, desired, latest);
          store.base = latest;
          store.apply(merged);
          await store.draft();
        })
        .catch(error => {
          store.error(error);
        });
    },
    error => {
      store.error(error);
    }
  );
  if (draft) save(0, "catalog");
  view.setStatus(cloudProjectMetadataRecovered ? "กู้คืนเนื้อหาแล้ว—กรุณาตรวจชื่อเรื่อง" : "ซิงก์ข้อมูลแล้ว");
  view.onReady();
  void repairSavedPhraseTags(store);
}

export function stopWorkspaceSync() {
  if (stopWorkspaceListener) stopWorkspaceListener();
  stopWorkspaceListener = null;
}
