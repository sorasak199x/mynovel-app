import { authGeneration, authenticatedUser, data } from "../../app/session.js";

// One open document is shared by the editor, spell checker and archive UI.
export const wordSession = { fileId: null, state: null };

export function captureWordProject(novelId = data?.id) {
  const generation = authGeneration;
  const uid = authenticatedUser?.uid;
  return () => authGeneration === generation && authenticatedUser?.uid === uid && data?.id === novelId;
}

// Saving A must not lock B, even when the user switches documents mid-upload.
const pendingSaves = new Map();

export function chapterWordSaveInProgress(fileId) {
  return Boolean(pendingSaves.get(fileId)?.isCurrentProject());
}

export function beginChapterWordSave(state) {
  if (!state?.editing || !state.dirty || state.saving) return null;
  const { file, editRevision } = state;
  const ownsEditor = () =>
    wordSession.state === state && wordSession.fileId === state.file.id && state.isCurrentProject();
  if (!ownsEditor() || chapterWordSaveInProgress(file.id)) return null;
  const token = { isCurrentProject: state.isCurrentProject };
  const isCurrent = () => pendingSaves.get(file.id) === token && ownsEditor();
  pendingSaves.set(file.id, token);
  state.saving = true;
  state.savingRevision = editRevision;
  return {
    file,
    isCurrent,
    apply(savedFile, rendered) {
      if (!isCurrent()) return false;
      // Cancel should restore the last successful save, even if typing continued.
      state.file = savedFile;
      wordSession.fileId = savedFile.id;
      state.blob = savedFile.blob;
      if (state.editRevision !== editRevision) return false;
      Object.assign(state, rendered, { dirty: false, undoStack: [], redoStack: [], pendingEdit: null });
      return true;
    },
    finish() {
      if (pendingSaves.get(file.id) !== token) return false;
      pendingSaves.delete(file.id);
      state.saving = false;
      state.savingRevision = null;
      return ownsEditor();
    },
  };
}
