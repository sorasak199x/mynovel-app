import "./config/firebase-config.js";
import { initializeCloudSync, retryCloudSync } from "./app/account.js";
import { lazyView } from "./app/lazy-view.js";
import { initRouter } from "./app/router.js";
import { setupProjectToolReordering } from "./app/tool-order.js";
import { configureSaveFeedback, savePendingDraft } from "./data/save.js";
import { openAdvisorPage, syncAdvisorNavigation } from "./features/advisor/index.js";
import "./features/backup.js";
import { chapterView } from "./features/chapters.js";
import { renderLibrary } from "./features/library.js";
import { openCartographer, syncMapSession } from "./features/maps.js";
import { syncFields } from "./features/overview.js";
import { cancelPhraseRenderQueue, renderPhraseLibrary } from "./features/phrases.js";
import { leaveDictionary, renderSpellingDictionary } from "./features/vocabulary.js";
import { renderWorldbuilding } from "./features/worldbuilding.js";
import { reportCloudError } from "./ui/auth.js";
import { $ } from "./ui/dom.js";
import { setSaveStatus } from "./ui/feedback.js";
import { refreshAllCustomSelects } from "./ui/selects.js";
import "./ui/textarea.js";

const characters = lazyView(
  () => import("./features/characters.js"),
  (feature, page) => feature.openCharacterPage(page),
  feature => feature.leaveCharacterPage()
);
const story = lazyView(
  () => import("./features/story.js"),
  (feature, page) => page === "timeline" ? feature.renderTimeline() : feature.renderTreatment(),
  feature => {
    feature.leaveTreatment();
    feature.leaveTimeline();
  }
);

configureSaveFeedback(setSaveStatus, reportCloudError);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) savePendingDraft();
});
window.addEventListener("pagehide", savePendingDraft);

initRouter({
  library: { render: renderLibrary },
  overview: { render: syncFields },
  characters,
  "character-info": characters,
  worldbuilding: { render: renderWorldbuilding },
  maps: { render: openCartographer },
  treatment: story,
  timeline: story,
  chapters: chapterView,
  vocabulary: { render: renderSpellingDictionary, leave: leaveDictionary },
  phrases: { render: renderPhraseLibrary, leave: cancelPhraseRenderQueue },
  assistant: { render: openAdvisorPage }
}, page => {
  syncMapSession();
  syncAdvisorNavigation(page);
});

setupProjectToolReordering();
refreshAllCustomSelects();
$("#auth-retry").addEventListener("click", () => { void retryCloudSync(); });
void initializeCloudSync();
