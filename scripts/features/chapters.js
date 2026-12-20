import { lazyView } from "../app/lazy-view.js";

export const chapterView = lazyView(
  () => import("./word/index.js"),
  editor => editor.renderChapters(),
  editor => editor.cancelChapterScan()
);

// Authentication and Drive can finish before the user ever opens the editor.
export function refreshWordArchive() {
  return chapterView.loaded?.renderChapterWordArchive();
}

export function resetWordSession() {
  chapterView.loaded?.resetWordSession();
}
