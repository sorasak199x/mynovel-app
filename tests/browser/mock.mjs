export const initializeApp = config => ({ config });
export const getAuth = app => ({ app });
export const browserLocalPersistence = {};
export const setPersistence = async () => {};
export class GoogleAuthProvider {
  setCustomParameters() {}
}
const user = {
  uid: "smoke-" + crypto.randomUUID(),
  displayName: "Smoke",
  email: "demo@example.invalid",
  getIdToken: async () => "mock",
};
let authCallback;
export function onAuthStateChanged(auth, callback) {
  authCallback = callback;
  queueMicrotask(() => callback(user));
}
export async function signOut() {
  authCallback(null);
}
export async function signInWithPopup() {
  authCallback(user);
}
const database = {
  users: {
    [user.uid]: {
      workspaceV3: { catalog: { version: 3, projects: [], assistantChats: {}, activeProjectId: null } },
    },
  },
};
export const ref = (db, p) => p,
  child = (p, k) => p + "/" + k;
export const getDatabase = () => database;
window.waitForWordLayout = async () => {
  const { wordSession } = await import("/current/scripts/features/word/session.js");
  const { chapterWordLayoutPending } = await import("/current/scripts/features/word/pagination.js");
  const start = performance.now();
  while (chapterWordLayoutPending(wordSession.state)) {
    if (performance.now() - start > 30000) throw Error("Word layout did not settle");
    await new Promise(resolve => requestAnimationFrame(resolve));
  }
};
window.captureLocalSave = async () => {
  const { libraryStore } = await import("/current/scripts/app/session.js");
  const { flushLocalWorkspaceChanges } = await import("/current/scripts/data/save.js");
  const { readLocalProjectSection } = await import("/current/scripts/data/indexed-db.js");
  if (!await flushLocalWorkspaceChanges()) throw Error("Local draft missing");
  const saved = await readLocalProjectSection("v3-draft", libraryStore.tabKey, libraryStore.uid);
  return { draft: JSON.stringify(saved.value), pending: JSON.stringify([...libraryStore.pending]) };
};
// Use the same project ID in each account to catch accidental ownership by ID alone.
window.switchTestAccount = email => {
  const uid = crypto.randomUUID();
  const copy = structuredClone(database.users[user.uid].workspaceV3);
  for (const key of Object.values(copy.catalog.assistantChats)) delete copy.records[key];
  copy.catalog.assistantChats = {};
  database.users[uid] = { workspaceV3: copy };
  authCallback({ ...user, uid, email });
  return database.users[uid];
};
// Publish a pre-fix V3 record while signed out, bypassing the current form.
window.seedCombinedTags = () => {
  const db = database.users[user.uid].workspaceV3;
  const parts = db.catalog.projects[0].parts;
  const readSection = () => JSON.parse(db.records[db.catalog.projects[0].parts.phrases].join(""));
  const entry = section => section.phraseLibrary.categories.flatMap(group => group.entries)[0];
  const section = readSection();
  entry(section).tags = ["เสียใจ เศร้าใจ ไม่มีความสุข"];
  parts.phrases = crypto.randomUUID();
  db.records[parts.phrases] = [JSON.stringify(section)];
  return () => entry(readSection()).tags;
};
const read = p => p.split("/").reduce((v, k) => v?.[k], database);
const snap = v => ({ val: () => structuredClone(v ?? null), exists: () => v != null, child: k => snap(v?.[k]) });
export const get = async p => snap(read(p));
export async function set(p, value) {
  const parts = p.split("/"),
    key = parts.pop();
  let item = database;
  for (let i = 0; i < parts.length; i++) item = item[parts[i]] ??= /^\d+$/.test(parts[i + 1] ?? key) ? [] : {};
  if (value === null) delete item[key];
  else item[key] = structuredClone(value);
}
export const remove = async p => set(p, null);
export async function update(p, patch) {
  for (const [key, value] of Object.entries(patch)) await set(p + "/" + key, value);
}
export function onValue(p, fn) {
  queueMicrotask(() => fn(snap(read(p))));
  return () => {};
}
export async function runTransaction(p, updater) {
  const result = updater(structuredClone(read(p) ?? null));
  if (result !== undefined) await set(p, result);
  return { committed: result !== undefined, snapshot: snap(read(p)) };
}
