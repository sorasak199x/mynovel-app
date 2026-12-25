import { authenticatedUser, authGeneration, cloudWorkspaceLoaded, workspace } from "../app/session.js";
import { flushPendingWorkspaceSave } from "../data/save.js";
import { refreshCustomSelect } from "./selects.js";

const element = id => document.getElementById("codex-" + id);
const dialog = element("dialog");
const form = element("form");
const status = element("status");
const project = element("project");
const grant = element("write");
const submit = element("connect");
let currentId, generation, pending = false;

function current() {
  return generation === authGeneration && authenticatedUser && cloudWorkspaceLoaded;
}

async function api(action, fields = {}) {
  const token = await authenticatedUser.getIdToken();
  if (!current()) throw new Error("บัญชีเปลี่ยนไป โปรดเปิดหน้าต่างใหม่");
  const response = await fetch("/api/mcp/access", {
    method: "POST", redirect: "error", cache: "no-store",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
    body: JSON.stringify({ action, ...fields }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "เชื่อมต่อไม่สำเร็จ");
  if (!current()) return;
  form.hidden = result.connected;
  element("linked").hidden = !result.connected;
  currentId = result.id;
  if (result.connected) {
    element("book").textContent = workspace.projects.find(p => p.id === result.project)?.title || "ไม่พบนิยายเรื่องนี้";
    const scope = result.write ? "อ่าน เพิ่ม และแก้ไข" : "อ่านอย่างเดียว";
    element("access").textContent = scope + " · เครื่อง …" + result.suffix + " · หมดอายุ " +
      new Date(result.expires).toLocaleDateString("th-TH", { dateStyle: "long" });
    status.textContent = "เชื่อมต่อแล้ว ใช้คำสั่ง fable_status ใน Codex เพื่อตรวจสอบสิทธิ์";
  } else {
    status.textContent = action === "revoke" ? "ยกเลิกสิทธิ์แล้ว" : "";
    if (!workspace.projects.length) {
      form.hidden = true;
      status.textContent = "สร้างนิยายก่อนเชื่อมต่อ Codex";
    }
  }
}

async function run(message, work) {
  if (pending || !current()) return;
  pending = true;
  status.textContent = message;
  const controls = [...form.elements, element("revoke"), element("close")];
  controls.forEach(c => c.disabled = true);
  try { await work(); }
  catch (error) {
    if (current()) status.textContent = error?.code ? "ยืนยันบัญชีไม่สำเร็จ โปรดตรวจสอบบัญชีและหน้าต่างป๊อปอัป"
      : error instanceof SyntaxError || error instanceof TypeError ? "ติดต่อบริการ Codex ไม่สำเร็จ" : error.message;
  } finally {
    pending = false;
    controls.forEach(c => c.disabled = false);
  }
}

function show() {
  if (pending || !authenticatedUser || !cloudWorkspaceLoaded || dialog.open) return;
  if (window.top !== window.self) return;
  generation = authGeneration;
  form.reset();
  form.hidden = element("linked").hidden = true;
  submit.textContent = "ยืนยันสิทธิ์อ่านอย่างเดียว";
  element("account").textContent = authenticatedUser.email || authenticatedUser.displayName;
  project.replaceChildren(new Option("เลือกนิยาย", ""));
  for (const book of workspace.projects) project.add(new Option(book.title, book.id));
  refreshCustomSelect(project);
  dialog.showModal();
  void run("กำลังตรวจสิทธิ์…", () => api("status"));
}

// Use a distinct, in-memory Firebase login. The website's normal login
// and Drive authorization are never exported to the MCP client.
async function enable(fields) {
  const [appApi, authApi] = await Promise.all([
    import("https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js"),
    import("https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js"),
  ]);
  const app = appApi.initializeApp(window.FABLE_FIREBASE_CONFIG, "fable-codex-" + crypto.randomUUID());
  try {
    const auth = authApi.initializeAuth(app, { persistence: authApi.inMemoryPersistence,
      popupRedirectResolver: authApi.browserPopupRedirectResolver });
    const provider = new authApi.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    const { user } = await authApi.signInWithPopup(auth, provider);
    if (!current() || user.uid !== authenticatedUser.uid) throw new Error("กรุณาใช้บัญชีเดียวกับที่เปิด Fable");
    status.textContent = "กำลังซิงก์ข้อมูลล่าสุด…";
    await flushPendingWorkspaceSave();
    if (!current()) return;
    await api("connect", { ...fields, refreshToken: user.refreshToken });
  } finally {
    await appApi.deleteApp(app);
  }
}

grant.addEventListener("change", () => {
  submit.textContent = grant.checked ? "ยืนยันสิทธิ์อ่านและแก้ไข" : "ยืนยันสิทธิ์อ่านอย่างเดียว";
});
form.addEventListener("submit", event => {
  event.preventDefault();
  const fields = { device: element("device").value.trim(), project: project.value, write: grant.checked };
  if (!fields.project) { status.textContent = "กรุณาเลือกนิยาย"; return; }
  void run("ยืนยันบัญชี Google…", () => enable(fields));
});
element("revoke").addEventListener("click", () =>
  run("กำลังยกเลิกสิทธิ์…", () => api("revoke", { id: currentId })));
element("open").addEventListener("click", show);
element("close").addEventListener("click", () => dialog.close());
dialog.addEventListener("cancel", event => { if (pending) event.preventDefault(); });
function syncLogin() {
  if (dialog.open && !current()) dialog.close();
  if (location.hash === "#codex" && cloudWorkspaceLoaded && authenticatedUser && !dialog.open) {
    history.replaceState(null, "", location.pathname + location.search);
    show();
  }
}
new MutationObserver(syncLogin).observe(document.body, { attributeFilter: ["class"] });
window.addEventListener("hashchange", syncLogin);
syncLogin();
