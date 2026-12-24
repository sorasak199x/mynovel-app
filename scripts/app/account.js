import { showPage } from "./router.js";
import {
  authGeneration,
  authenticatedUser,
  cloudWorkspaceLoaded,
  data,
  firebaseDatabase,
  libraryStore,
  nextAuthGeneration,
  setActiveProject,
  setAuthenticatedUser,
  setCloudWorkspaceLoaded,
  setDatabase,
  setLibraryStore,
  workspace,
} from "./session.js";
import { loadSignedInWorkspace, stopWorkspaceSync } from "../data/cloud-sync.js";
import { detachWorkspaceSaves, flushPendingWorkspaceSave, save } from "../data/save.js";
import { refreshWordArchive, resetWordSession } from "../features/chapters.js";
import { cancelAssistantRequest, resetAdvisorSession } from "../features/advisor/index.js";
import { checkinProjectCache } from "../features/checkins.js";
import { resetLibrarySession } from "../features/library.js";
import { resetCartographer } from "../features/maps.js";
import {
  bindDriveConnection,
  loadGoogleIdentityServices,
  resetDriveAccess,
  restoreChapterWordDriveAccess,
  updateChapterWordDriveButton,
} from "../features/word/drive.js";
import { reportCloudError, updateAuthGate } from "../ui/auth.js";
import { $ } from "../ui/dom.js";
import { clearAccountConfirmations } from "../ui/dialogs.js";
import { setSaveStatus } from "../ui/feedback.js";

let firebaseAuth = null;

function setLibraryLoading(loading) {
  $("#library .desk-hero").inert = loading;
  $("#library .shelf-tools").inert = loading;
  $("#library-calendar").inert = loading;
  $("#novel-grid").setAttribute("aria-busy", String(loading));
}

function showLibraryWhileLoading() {
  setLibraryLoading(true);
  showPage("library");
  $("#auth-gate").hidden = true;
  document.body.classList.remove("auth-required");
  $("#save-label").textContent = "กำลังโหลดคลังนิยาย…";
}

async function handleAuthStateChange(user) {
  if (user && authenticatedUser?.uid === user.uid && cloudWorkspaceLoaded && libraryStore) return;
  cancelAssistantRequest();
  detachWorkspaceSaves();
  const generation = nextAuthGeneration();
  setLibraryStore(null);
  $("#signout-button").disabled = false;
  $("#auth-signout").disabled = false;
  setLibraryLoading(false);
  if (authenticatedUser?.uid !== user?.uid) {
    setCloudWorkspaceLoaded(false);
    setActiveProject(null);
    workspace.projects = [];
    workspace.activeProjectId = null;
    workspace.assistantChats = {};
    clearAccountConfirmations();
    resetLibrarySession();
    resetAdvisorSession();
    resetCartographer();
    resetWordSession();
    checkinProjectCache.clear();
    resetDriveAccess();
  }
  stopWorkspaceSync();
  setAuthenticatedUser(user);
  updateChapterWordDriveButton();
  if (!user) {
    document.body.classList.add("auth-required");
    setCloudWorkspaceLoaded(false);
    $("#account-name").textContent = "ยังไม่ได้เข้าสู่ระบบ";
    $("#account-avatar").textContent = "?";
    $("#signout-button").hidden = true;
    updateChapterWordDriveButton();
    updateAuthGate("เข้าสู่ระบบด้วย Google เพื่อซิงก์ข้อมูลนิยายข้ามอุปกรณ์", { allowSignin: true });
    return;
  }
  const accountName = user.displayName || user.email || "บัญชี Google";
  $("#account-name").textContent = user.email || accountName;
  $("#account-avatar").textContent = accountName.slice(0, 1).toUpperCase();
  $("#signout-button").hidden = false;
  updateChapterWordDriveButton();
  if (!cloudWorkspaceLoaded) showLibraryWhileLoading();
  try {
    if (!firebaseDatabase) {
      const api = await import("https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js");
      if (generation !== authGeneration) return;
      setDatabase(api, api.getDatabase(firebaseAuth.app));
    }
    await loadSignedInWorkspace(user, generation, workspaceView);
    if (generation === authGeneration && authenticatedUser?.uid === user.uid) {
      void restoreChapterWordDriveAccess(user, generation, refreshWordArchive);
    }
  } catch (error) {
    if (generation === authGeneration) reportCloudError(error);
  }
}

export async function retryCloudSync() {
  const generation = authGeneration;
  if (!authenticatedUser) {
    await initializeCloudSync();
    return;
  }
  if (!cloudWorkspaceLoaded) {
    await handleAuthStateChange(authenticatedUser);
    return;
  }
  try {
    await flushPendingWorkspaceSave();
    if (generation !== authGeneration) return;
    $("#auth-gate").hidden = true;
    document.body.classList.remove("auth-required");
  } catch (error) {
    if (generation === authGeneration) reportCloudError(error);
  }
}

export async function initializeCloudSync() {
  const config = window.FABLE_FIREBASE_CONFIG;
  const requiredConfig = ["apiKey", "authDomain", "databaseURL", "projectId", "appId"];
  if (
    !config ||
    requiredConfig.some(
      key => typeof config[key] !== "string" || !config[key].trim() || config[key].includes("REPLACE_WITH")
    )
  ) {
    updateAuthGate("ตั้งค่า Firebase ก่อนเพื่อเปิด Google login และซิงก์ข้อมูล", { error: true, showSetup: true });
    return;
  }
  try {
    const [appApi, authApi] = await Promise.all([
      import("https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js"),
      import("https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js"),
    ]);
    const app = appApi.initializeApp(config);
    firebaseAuth = authApi.getAuth(app);
    await authApi.setPersistence(firebaseAuth, authApi.browserLocalPersistence);
    const provider = new authApi.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    if (config.googleOAuthClientId?.trim()) {
      void loadGoogleIdentityServices().catch(error => {
        console.error("Could not load Google Identity Services:", error);
      });
    }
    $("#google-signin").addEventListener("click", async () => {
      $("#google-signin").disabled = true;
      updateAuthGate("กำลังเปิดหน้าต่างเข้าสู่ระบบ Google...");
      try {
        await authApi.signInWithPopup(firebaseAuth, provider);
      } catch (error) {
        console.error("Google sign-in failed:", error);
        updateAuthGate(
          error?.code === "auth/popup-blocked"
            ? "เบราว์เซอร์บล็อกหน้าต่างเข้าสู่ระบบ กรุณาอนุญาต popup แล้วลองอีกครั้ง"
            : `เข้าสู่ระบบไม่สำเร็จ: ${error?.message || "กรุณาลองอีกครั้ง"}`,
          { error: true, allowSignin: true }
        );
      }
    });
    bindDriveConnection(refreshWordArchive);
    const signOutAccount = async () => {
      const generation = authGeneration;
      $("#signout-button").disabled = true;
      $("#auth-signout").disabled = true;
      document.body.classList.add("auth-required");
      updateAuthGate("กำลังบันทึกข้อมูลก่อนออกจากระบบ...");
      try {
        cancelAssistantRequest();
        if (cloudWorkspaceLoaded) await flushPendingWorkspaceSave();
        if (generation !== authGeneration) return;
        await authApi.signOut(firebaseAuth);
      } catch (error) {
        if (generation === authGeneration) reportCloudError(error);
      } finally {
        if (generation === authGeneration) {
          $("#signout-button").disabled = false;
          $("#auth-signout").disabled = false;
        }
      }
    };
    $("#signout-button").addEventListener("click", signOutAccount);
    $("#auth-signout").addEventListener("click", signOutAccount);
    window.addEventListener("offline", () => {
      if (authenticatedUser) setSaveStatus("ออฟไลน์—เก็บข้อมูลในเครื่อง");
    });
    window.addEventListener("online", () => {
      if (authenticatedUser) save(0, "catalog");
    });
    authApi.onAuthStateChanged(firebaseAuth, user => {
      void handleAuthStateChange(user);
    });
  } catch (error) {
    console.error("Firebase initialization failed:", error);
    updateAuthGate(`โหลดระบบ Firebase ไม่สำเร็จ: ${error?.message || "กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองอีกครั้ง"}`, {
      error: true,
      allowRetry: true,
      showSetup: true,
    });
  }
}

// Keep library hydration and reconciliation independent of page rendering.
const workspaceView = {
  setLoading: setLibraryLoading,
  setStatus: setSaveStatus,
  onApply() {
    const page = document.querySelector(".page.active")?.id || "library";
    checkinProjectCache.clear();
    showPage(data ? page : "library");
  },
  onReady() {
    updateChapterWordDriveButton();
    document.body.classList.remove("auth-required");
    $("#auth-gate").hidden = true;
    if (document.querySelector(".page.active")?.id === "chapters") void refreshWordArchive();
  },
};
