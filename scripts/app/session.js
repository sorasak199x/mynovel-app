export const workspace = { projects: [], activeProjectId: null, assistantChats: {} };
export let data = null;
export let firebaseDatabase = null;
export let firebaseDatabaseApi = null;
export let authenticatedUser = null;
export let authGeneration = 0;
export let cloudWorkspaceLoaded = false;
export let libraryStore = null;

// Read live bindings from feature modules. Only the corresponding lifecycle
// operations below replace the active project, account or database connection.
export function setActiveProject(project) {
  data = project;
}
export function setLibraryStore(store) {
  libraryStore = store;
}
export function setAuthenticatedUser(user) {
  authenticatedUser = user;
}
export function setCloudWorkspaceLoaded(loaded) {
  cloudWorkspaceLoaded = loaded;
}
export function nextAuthGeneration() {
  return ++authGeneration;
}
export function setDatabase(api, database) {
  firebaseDatabaseApi = api;
  firebaseDatabase = database;
}
