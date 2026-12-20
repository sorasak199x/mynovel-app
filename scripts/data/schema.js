export const STORAGE_KEY = "fable-novel-projects-v2";
export const LEGACY_STORAGE_KEY = "fable-novel-workspace-v1";
export const PROJECT_INDEX_KEY = `${STORAGE_KEY}:index-v2`;
export const PROJECT_DATA_DB_NAME = "fable-project-content-v1";
export const PROJECT_DATA_DB_VERSION = 1;
export const PROJECT_DATA_STORE = "sections";
export const PROJECT_SECTIONS = {
  overview: ["checklist"],
  characters: ["characters", "characterFieldDefinitions", "characterMaps"],
  worldbuilding: ["worldbuilding"],
  maps: ["maps", "cartographer"],
  treatment: ["treatment"],
  chapters: ["chapters"],
  vocabulary: ["spellingDictionary"],
  phrases: ["phraseLibrary"],
  checkins: ["checkins"],
};

export const legacyChapterWriterEnabled = false;
export const PAGE_PROJECT_SECTIONS = {
  overview: ["overview"],
  characters: ["characters"],
  "character-info": ["characters"],
  worldbuilding: ["worldbuilding"],
  maps: ["maps"],
  treatment: ["treatment"],
  timeline: ["treatment"],
  chapters: legacyChapterWriterEnabled ? ["chapters", "vocabulary"] : ["vocabulary"],
  vocabulary: ["vocabulary"],
  phrases: ["phrases"],
  // Reading history only needs the chat record. Sending hydrates the novel.
  assistant: [],
};

export const ACCOUNT_CACHE_PREFIX = `${STORAGE_KEY}:user:`;
export const LEGACY_CACHE_OWNER_KEY = "fable-novel-cache-owner-v1";
export const ASSISTANT_CHAT_KEY_PREFIX = "fable-assistant-chat-v1:";
