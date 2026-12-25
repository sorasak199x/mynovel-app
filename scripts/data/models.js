import { data } from "../app/session.js";
import { sanitizeAssistantChats } from "./chat-models.js";
import { loadedSectionsFor } from "./indexed-db.js";
import { PROJECT_SECTIONS } from "./schema.js";

export function hasLegacyProjectContent(project) {
  return Object.values(PROJECT_SECTIONS).some(fields =>
    fields.some(field => Object.prototype.hasOwnProperty.call(project || {}, field))
  );
}

export const palette = [
  "#f09a91",
  "#f0ad72",
  "#e7c96f",
  "#b8d779",
  "#83c995",
  "#71c9c5",
  "#78bfe3",
  "#9aa7f0",
  "#c19ae8",
  "#e99bc4",
];
export const genreCategories = [
  "แฟนตาซี",
  "โรแมนซ์",
  "วิทยาศาสตร์",
  "สืบสวน",
  "ระทึกขวัญ",
  "สยองขวัญ",
  "ผจญภัย",
  "แอ็กชัน",
  "ดราม่า",
  "คอมเมดี้",
  "ชีวิตประจำวัน",
  "ประวัติศาสตร์",
  "เหนือธรรมชาติ",
  "วรรณกรรม",
  "เยาวชน",
  "นิทาน",
  "ไซไฟ",
  "เกมออนไลน์",
];

const emptyChecklist = () => ({ items: [], currentId: null });
const emptyTreatment = () => ({
  premise: "",
  theme: "",
  stakes: "",
  ending: "",
  opening: "",
  middle: "",
  climax: "",
  subplots: "",
  episodes: [],
  timeline: [],
  timelines: [],
  activeTimelineId: null,
});
const emptyWorldbuilding = () => ({ customSections: [], linkedPages: [] });
const emptyPhraseLibrary = () => ({ categories: [] });
const makeWorldMap = (name = "แผนที่หลัก") => ({
  id: `world-map-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  name,
  description: "",
  baseTerrainId: "ocean",
  objects: [],
});

const emptyMaps = () => {
  const map = makeWorldMap();
  return { items: [map], activeMapId: map.id };
};

function normalizeMaps(savedMaps, projectId) {
  const raw = Array.isArray(savedMaps?.items) ? savedMaps.items : [];
  const baseTerrainIds = ["ocean", "land", "plains", "forest", "mountain", "desert", "snow", "swamp"];
  const items = raw
    .filter(map => map && typeof map === "object")
    .map((map, index) => {
      const oldPlaces = Array.isArray(map.places) ? map.places : [];
      const rawObjects = Array.isArray(map.objects)
        ? map.objects
        : oldPlaces.map(place => ({
            ...place,
            kind: place.type === "สถานที่สำคัญ" ? "place" : "city",
            x: (Number.isFinite(place.x) ? place.x : 50) * 10,
            y: (Number.isFinite(place.y) ? place.y : 50) * 6.2,
            color: place.type === "สถานที่สำคัญ" ? "#d19e73" : "#d4c591",
          }));
      const objects = rawObjects
        .filter(item => item && typeof item === "object")
        .map((item, itemIndex) => {
          const points = Array.isArray(item.points)
            ? item.points
                .filter(point => point && Number.isFinite(point.x) && Number.isFinite(point.y))
                .map(point => ({
                  x: Math.min(1000, Math.max(0, point.x)),
                  y: Math.min(620, Math.max(0, point.y)),
                }))
            : [];
          return {
            id: typeof item.id === "string" && item.id ? item.id : `map-object-legacy-${index}-${itemIndex}`,
            kind: ["land", "terrain", "river", "road", "city", "place", "label", "symbol"].includes(item.kind)
              ? item.kind
              : "city",
            terrainId:
              item.kind === "land"
                ? ["ocean", "land"].includes(item.terrainId)
                  ? item.terrainId
                  : "land"
                : item.kind === "terrain" && item.terrainId === "sea"
                  ? "custom"
                  : ["plains", "forest", "mountain", "desert", "snow", "swamp", "custom"].includes(item.terrainId)
                    ? item.terrainId
                    : "plains",
            strokeWidth: Number.isFinite(item.strokeWidth)
              ? Math.min(24, Math.max(1, item.strokeWidth))
              : item.kind === "road"
                ? 5
                : item.kind === "river"
                  ? 6
                  : 6,
            symbolId: [
              "city",
              "mountain",
              "forest",
              "volcano",
              "castle",
              "tower",
              "bridge",
              "harbor",
              "ruins",
              "cave",
              "waterfall",
              "camp",
              "dungeon",
              "temple",
              "portal",
              "mine",
              "shrine",
              "guild",
              "treasure",
              "graveyard",
              "outpost",
              "dragonLair",
              "shipwreck",
              "magicTower",
            ].includes(item.symbolId)
              ? item.symbolId
              : "mountain",
            type: typeof item.type === "string" ? item.type : "เมือง",
            name: typeof item.name === "string" ? item.name : "",
            x: Number.isFinite(item.x) ? Math.min(1000, Math.max(0, item.x)) : 500,
            y: Number.isFinite(item.y) ? Math.min(620, Math.max(0, item.y)) : 310,
            points,
            erasures: Array.isArray(item.erasures)
              ? item.erasures
                  .filter(
                    erase =>
                      erase && Array.isArray(erase.points) && erase.points.length && Number.isFinite(erase.size)
                  )
                  .map(erase => ({
                    points: erase.points
                      .filter(point => point && Number.isFinite(point.x) && Number.isFinite(point.y))
                      .map(point => ({
                        x: Math.min(1000, Math.max(0, point.x)),
                        y: Math.min(620, Math.max(0, point.y)),
                      })),
                    size: Math.min(160, Math.max(8, erase.size)),
                  }))
                  .filter(erase => erase.points.length)
              : [],
            replacements: Array.isArray(item.replacements)
              ? item.replacements
                  .filter(points => Array.isArray(points) && points.length >= 3)
                  .map(points =>
                    points
                      .filter(point => point && Number.isFinite(point.x) && Number.isFinite(point.y))
                      .map(point => ({
                        x: Math.min(1000, Math.max(0, point.x)),
                        y: Math.min(620, Math.max(0, point.y)),
                      }))
                  )
                  .filter(points => points.length >= 3)
              : [],
            color:
              item.kind === "terrain" && item.terrainId === "sea"
                ? "#315e68"
                : typeof item.color === "string" && /^#[0-9a-f]{6}$/i.test(item.color)
                  ? item.color
                  : item.kind === "river"
                    ? "#78b9c3"
                    : item.kind === "land"
                      ? "#718366"
                      : "#d4c591",
            visible: item.visible !== false,
            region: typeof item.region === "string" ? item.region : "",
            population: typeof item.population === "string" ? item.population : "",
            climate: typeof item.climate === "string" ? item.climate : "",
            governance: typeof item.governance === "string" ? item.governance : "",
            levels: typeof item.levels === "string" ? item.levels : "",
            quest: typeof item.quest === "string" ? item.quest : "",
            encounter: typeof item.encounter === "string" ? item.encounter : "",
            description: typeof item.description === "string" ? item.description : "",
            history: typeof item.history === "string" ? item.history : "",
            significance: typeof item.significance === "string" ? item.significance : "",
            routes: typeof item.routes === "string" ? item.routes : "",
            secrets: typeof item.secrets === "string" ? item.secrets : "",
            subtitle: typeof item.subtitle === "string" ? item.subtitle : "",
          };
        });
      return {
        id: typeof map.id === "string" && map.id ? map.id : `world-map-legacy-${index}`,
        name: typeof map.name === "string" && map.name ? map.name : `แผนที่ ${index + 1}`,
        description: typeof map.description === "string" ? map.description : "",
        illustrated: map.illustrated === true,
        baseTerrainId: baseTerrainIds.includes(map.baseTerrainId) ? map.baseTerrainId : "ocean",
        objects,
      };
    });
  if (!items.length)
    items.push({
      id: `world-map-${projectId}-main`,
      name: "แผนที่หลัก",
      description: "",
      illustrated: false,
      baseTerrainId: "ocean",
      objects: [],
    });
  const activeMapId = items.some(map => map.id === savedMaps?.activeMapId) ? savedMaps.activeMapId : items[0].id;
  return { items, activeMapId };
}

function normalizeWorldbuilding(novel) {
  const saved = novel.worldbuilding && typeof novel.worldbuilding === "object" ? novel.worldbuilding : {};
  const savedFields = saved.fields && typeof saved.fields === "object" ? saved.fields : {};
  const savedSections = Array.isArray(saved.customSections)
    ? saved.customSections
        .filter(section => section && typeof section === "object")
        .map((section, index) => ({
          id: typeof section.id === "string" && section.id ? section.id : `worldbuilding-section-legacy-${index}`,
          title: typeof section.title === "string" ? section.title : "",
          content: typeof section.content === "string" ? section.content : "",
          details: Array.isArray(section.details)
            ? section.details
                .filter(detail => detail && typeof detail === "object")
                .map((detail, detailIndex) => ({
                  id:
                    typeof detail.id === "string" && detail.id
                      ? detail.id
                      : `worldbuilding-detail-legacy-${index}-${detailIndex}`,
                  title: typeof detail.title === "string" ? detail.title : "",
                  content: typeof detail.content === "string" ? detail.content : "",
                  aliases: Array.isArray(detail.aliases)
                    ? [
                        ...new Set(
                          detail.aliases
                            .filter(alias => typeof alias === "string" && alias.trim())
                            .map(alias => alias.trim())
                        ),
                      ]
                    : [],
                }))
            : [],
        }))
    : [];
  const savedLinkedPages = Array.isArray(saved.linkedPages)
    ? saved.linkedPages
        .filter(page => page && typeof page === "object")
        .map((page, index) => ({
          id: typeof page.id === "string" && page.id ? page.id : `worldbuilding-page-legacy-${index}`,
          title: typeof page.title === "string" ? page.title : "",
          content: typeof page.content === "string" ? page.content : "",
          aliases: Array.isArray(page.aliases)
            ? [
                ...new Set(
                  page.aliases
                    .filter(alias => typeof alias === "string" && alias.trim())
                    .map(alias => alias.trim())
                ),
              ]
            : [],
          parentSectionId: typeof page.parentSectionId === "string" ? page.parentSectionId : "",
        }))
    : [];
  const legacyFields = [
    ["worldConcept", "แนวคิดหลักของโลก"],
    ["origins", "กำเนิดโลกและตำนานสร้างโลก"],
    ["cosmology", "จักรวาลและสิ่งเหนือธรรมชาติ"],
    ["worldRules", "กฎสำคัญของโลก"],
    ["geography", "ภูมิประเทศและแผนที่"],
    ["regions", "ภูมิภาคและดินแดน"],
    ["climate", "ภูมิอากาศและฤดูกาล"],
    ["nature", "พืช สัตว์ และทรัพยากรธรรมชาติ"],
    ["peoples", "เผ่าพันธุ์และกลุ่มผู้คน"],
    ["cultures", "วัฒนธรรมและวิถีชีวิต"],
    ["languages", "ภาษาและการสื่อสาร"],
    ["socialStructure", "ชนชั้นและโครงสร้างสังคม"],
    ["dailyLife", "ชีวิตประจำวันและการศึกษา"],
    ["government", "การปกครองและการเมือง"],
    ["factions", "องค์กรและกลุ่มอิทธิพล"],
    ["laws", "กฎหมายและระบบยุติธรรม"],
    ["conflicts", "ความขัดแย้งและประเด็นสังคม"],
    ["magic", "ระบบเวทมนตร์และพลังพิเศษ"],
    ["magicLimits", "ข้อจำกัดและราคาที่ต้องจ่าย"],
    ["religion", "ศาสนาและความเชื่อ"],
    ["technology", "เทคโนโลยีและสิ่งประดิษฐ์"],
    ["history", "ยุคสมัยและเหตุการณ์สำคัญ"],
    ["calendar", "ปฏิทินและการนับเวลา"],
    ["economy", "เศรษฐกิจ การค้า และเงินตรา"],
    ["mysteries", "ความลับและสิ่งที่ยังไม่มีคำตอบ"],
  ];
  legacyFields.forEach(([key, title]) => {
    const content = savedFields[key];
    if (typeof content === "string" && content.trim())
      savedSections.push({
        id: `worldbuilding-section-legacy-field-${key}`,
        title,
        content,
        details: [],
      });
  });
  [
    ["world", "โลกและแนวคิดหลัก"],
    ["era", "ยุคสมัย"],
    ["place", "สถานที่และภูมิศาสตร์"],
  ].forEach(([key, title]) => {
    const content = novel[key];
    if (typeof content === "string" && content.trim())
      savedSections.push({
        id: `worldbuilding-section-legacy-novel-${key}`,
        title,
        content,
        details: [],
      });
  });
  return {
    ...emptyWorldbuilding(),
    customSections: savedSections,
    linkedPages: savedLinkedPages,
  };
}

export function normalizeMonolithicWorkspace(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("ข้อมูลบนคลาวด์มีรูปแบบไม่ถูกต้อง");
  }
  const projects = normalizeProjectRecords(value.projects).map(project => normalizeNovel(project));
  return {
    projects,
    activeProjectId: projects.some(project => project.id === value.activeProjectId) ? value.activeProjectId : null,
    assistantChats: sanitizeAssistantChats(value.assistantChats),
  };
}

function normalizePhraseLibrary(savedLibrary) {
  const categories = Array.isArray(savedLibrary?.categories)
    ? savedLibrary.categories
        .filter(category => category && typeof category === "object")
        .map((category, index) => ({
          id: typeof category.id === "string" && category.id ? category.id : `phrase-category-legacy-${index}`,
          name: typeof category.name === "string" ? category.name : "",
          entries: Array.isArray(category.entries)
            ? category.entries
                .filter(entry => entry && typeof entry === "object")
                .map((entry, entryIndex) => ({
                  id:
                    typeof entry.id === "string" && entry.id
                      ? entry.id
                      : `phrase-entry-legacy-${index}-${entryIndex}`,
                  text: typeof entry.text === "string" ? entry.text : "",
                  tags: parsePhraseTags(entry.tags),
                }))
            : [],
        }))
    : [];
  return { categories };
}

const emptySpellingDictionary = () => ({ entries: [] });

function normalizeSpellingDictionary(savedDictionary) {
  const seen = new Set();
  const entries = Array.isArray(savedDictionary?.entries)
    ? savedDictionary.entries
        .filter(entry => entry && typeof entry === "object")
        .map((entry, index) => {
          const correct =
            typeof entry.correct === "string" ? entry.correct.trim().normalize("NFC").slice(0, 80) : "";
          return {
            id: typeof entry.id === "string" && entry.id ? entry.id : `spelling-legacy-${index}`,
            correct,
            meaning: typeof entry.meaning === "string" ? entry.meaning : "",
          };
        })
        .filter(entry => {
          const key = entry.correct.normalize("NFC").toLocaleLowerCase("th");
          if (!entry.correct || seen.has(key)) return false;
          seen.add(key);
          return true;
        })
    : [];
  return { entries };
}

export const makeCharacterMap = (name = "แผนผังหลัก", description = "", edges = []) => ({
  id: `map-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  name,
  description,
  positions: {},
  edges,
});

export const makeNovel = (title, genre = "") => {
  const id = `novel-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const timeline = { id: `timeline-${id}-main`, name: "ไทม์ไลน์หลัก", events: [] };
  return {
    id,
    title,
    genre,
    status: "กำลังวางโครงเรื่อง",
    tagline: "",
    synopsis: "",
    world: "",
    era: "",
    place: "",
    characters: [],
    characterFieldDefinitions: [],
    characterMaps: [makeCharacterMap("แผนผังหลัก", "แผนผังความสัมพันธ์ของตัวละคร")],
    worldbuilding: emptyWorldbuilding(),
    phraseLibrary: emptyPhraseLibrary(),
    spellingDictionary: emptySpellingDictionary(),
    maps: emptyMaps(),
    cartographer: null,
    treatment: { ...emptyTreatment(), timelines: [timeline], activeTimelineId: timeline.id },
    checklist: emptyChecklist(),
    chapters: [],
    checkins: {},
  };
};

export function projectChecklistStatus(project) {
  const overviewLoaded =
    project.storageSchema === 2 && project.id && loadedSectionsFor(project.id).has("overview");
  if (typeof project.checklistStatus === "string" && !overviewLoaded) return project.checklistStatus;
  if (project.status === "เขียนจบแล้ว") return "เขียนจบแล้ว";
  const items = project.checklist?.items || [];
  const current =
    items.find(item => item.id === project.checklist?.currentId && !item.done) ||
    items.find(item => !item.done) ||
    null;
  if (current) return current.title?.trim() || "รายการที่ยังไม่มีชื่อ";
  return items.length ? "เช็กลิสต์เสร็จแล้ว" : "ยังไม่ได้กำหนดความคืบหน้า";
}

export function summarizeProject(project) {
  const chapters = Array.isArray(project.chapters) ? project.chapters : [];
  const loaded = project.id ? loadedSectionsFor(project.id) : new Set();
  const legacyFullProject =
    project.storageSchema === 2 && !project.sectionVersions && hasLegacyProjectContent(project);
  const hasLoadedCharacters = project.storageSchema !== 2 || legacyFullProject || loaded.has("characters");
  const hasLoadedChapters = project.storageSchema !== 2 || legacyFullProject || loaded.has("chapters");
  return {
    storageSchema: 2,
    id: project.id,
    ...(project.cover ? { cover: project.cover } : {}),
    title: project.title || "นิยายไม่มีชื่อ",
    genre: project.genre || "",
    status: project.status || "กำลังวางโครงเรื่อง",
    tagline: project.tagline || "",
    synopsis: project.synopsis || "",
    world: project.world || "",
    era: project.era || "",
    place: project.place || "",
    characterCount:
      hasLoadedCharacters && Array.isArray(project.characters)
        ? project.characters.length
        : Number(project.characterCount) || 0,
    checklistStatus: projectChecklistStatus(project),
    chapterIndex: hasLoadedChapters
      ? chapters.map(chapter => ({ id: chapter.id, title: chapter.title || "" }))
      : project.chapterIndex || [],
    sectionVersions:
      project.sectionVersions && typeof project.sectionVersions === "object" ? project.sectionVersions : {},
  };
}

export function projectChapterOptions(project = data) {
  if (Array.isArray(project?.chapterIndex)) return project.chapterIndex;
  return Array.isArray(project?.chapters)
    ? project.chapters.map(chapter => ({ id: chapter.id, title: chapter.title || "" }))
    : [];
}

export const tagSeparator = /[\s,，\u200b]/;

export function parsePhraseTags(value) {
  const raw = Array.isArray(value) ? value.filter(tag => typeof tag === "string").join(",") : value;
  const tags = (typeof raw === "string" ? raw : "")
    .split(tagSeparator)
    .map(tag => tag.trim())
    .filter(Boolean);
  const seen = new Set();
  return tags.filter(tag => {
    const key = tag.normalize("NFC").toLocaleLowerCase("th");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// V3 records may already contain an array, with several tags inside a single
// element. Keep the rest of the saved section (including unknown fields) intact.
export function splitStoredPhraseTags(library) {
  let changed = 0;
  if (!Array.isArray(library?.categories)) return changed;
  for (const category of library.categories) {
    if (!Array.isArray(category?.entries)) continue;
    for (const entry of category.entries) {
      const tags = entry?.tags;
      if (typeof tags !== "string" &&
          !(Array.isArray(tags) && tags.some(tag => typeof tag === "string" && tagSeparator.test(tag)))) continue;
      entry.tags = parsePhraseTags(tags);
      changed++;
    }
  }
  return changed;
}

export const colorFor = index => palette[index % palette.length];
const safeColor = (value, fallback) => (/^#[0-9a-f]{6}$/i.test(value || "") ? value : fallback);

export function normalizeNovel(novel) {
  const projectId = novel.id || "legacy";
  const characterFieldDefinitions = [];
  const fieldDefinitionByLabel = new Map();
  const addFieldDefinition = (label, id) => {
    const cleanLabel = typeof label === "string" ? label.trim() : "";
    if (!cleanLabel) return null;
    const key = cleanLabel.toLocaleLowerCase();
    if (fieldDefinitionByLabel.has(key)) return fieldDefinitionByLabel.get(key);
    const fieldId = typeof id === "string" && id ? id : `character-field-legacy-${encodeURIComponent(key)}`;
    const definition = { id: fieldId, label: cleanLabel };
    characterFieldDefinitions.push(definition);
    fieldDefinitionByLabel.set(key, definition);
    return definition;
  };
  if (Array.isArray(novel.characterFieldDefinitions)) {
    novel.characterFieldDefinitions.forEach(field => addFieldDefinition(field?.label, field?.id));
  }
  if (Array.isArray(novel.characters)) {
    novel.characters.forEach(person => {
      if (Array.isArray(person.customFields)) {
        person.customFields.forEach(field => {
          if (
            typeof field?.fieldId === "string" &&
            characterFieldDefinitions.some(definition => definition.id === field.fieldId)
          )
            return;
          addFieldDefinition(field?.label);
        });
      }
      if (typeof person.notes === "string" && person.notes.trim()) addFieldDefinition("หมายเหตุ");
    });
  }
  const characters = Array.isArray(novel.characters)
    ? novel.characters.map((person, index) => ({
        ...person,
        sex: typeof person.sex === "string" ? person.sex : "",
        firstAppearance: typeof person.firstAppearance === "string" ? person.firstAppearance : "",
        firstAppearanceChapterId:
          typeof person.firstAppearanceChapterId === "string" ? person.firstAppearanceChapterId : "",
        notes: "",
        customFields: [
          ...(Array.isArray(person.customFields)
            ? person.customFields
                .map(field => {
                  const existingDefinition = characterFieldDefinitions.find(
                    definition => definition.id === field?.fieldId
                  );
                  const definition = existingDefinition || addFieldDefinition(field?.label, field?.fieldId);
                  return definition
                    ? { fieldId: definition.id, value: typeof field?.value === "string" ? field.value : "" }
                    : null;
                })
                .filter(Boolean)
            : []),
          ...(typeof person.notes === "string" && person.notes.trim()
            ? [{ fieldId: addFieldDefinition("หมายเหตุ").id, value: person.notes }]
            : []),
        ],
        group: person.group || "",
        color: safeColor(person.color, colorFor(index)),
        position:
          person.position && Number.isFinite(person.position.x) && Number.isFinite(person.position.y)
            ? person.position
            : null,
      }))
    : [];
  const rawMaps = Array.isArray(novel.characterMaps) ? novel.characterMaps : null;
  const characterMaps = rawMaps?.length
    ? rawMaps.map((map, index) => ({
        id: map.id || `map-legacy-${index}`,
        name: map.name || `แผนผัง ${index + 1}`,
        description: map.description || "",
        positions: map.positions && typeof map.positions === "object" ? map.positions : {},
        edges: Array.isArray(map.edges)
          ? map.edges
              .filter(edge => edge && edge.from && edge.to && edge.from !== edge.to)
              .map((edge, edgeIndex) => ({
                id: edge.id || `edge-legacy-${index}-${edgeIndex}`,
                from: edge.from,
                to: edge.to,
                label: edge.label || "",
                details: edge.details || "",
                curve:
                  edge.curve && Number.isFinite(edge.curve.x) && Number.isFinite(edge.curve.y)
                    ? { x: edge.curve.x, y: edge.curve.y }
                    : null,
              }))
          : [],
      }))
    : [
        {
          id: `map-${projectId}-main`,
          name: "แผนผังหลัก",
          description: "แผนผังความสัมพันธ์ของตัวละคร",
          positions: {},
          edges: characters
            .filter(person => person.parent)
            .map(person => ({
              id: `edge-${person.id}`,
              from: person.parent,
              to: person.id,
              label: person.relation || "",
              details: "",
            })),
        },
      ];
  if (!rawMaps?.length)
    characters.forEach(person => {
      if (person.position) characterMaps[0].positions[person.id] = { ...person.position };
    });
  return {
    ...makeNovel(novel.title || "นิยายไม่มีชื่อ"),
    ...novel,
    id: projectId,
    tagline: typeof novel.tagline === "string" ? novel.tagline : "",
    world: "",
    era: "",
    place: "",
    worldbuilding: normalizeWorldbuilding(novel),
    phraseLibrary: normalizePhraseLibrary(novel.phraseLibrary),
    spellingDictionary: normalizeSpellingDictionary(novel.spellingDictionary),
    characters,
    characterFieldDefinitions,
    characterMaps,
    treatment: {
      ...emptyTreatment(),
      ...(novel.treatment || {}),
      episodes: Array.isArray(novel.treatment?.episodes)
        ? novel.treatment.episodes.map((episode, index) => ({
            id: episode.id || `treatment-legacy-${index}`,
            title: episode.title || "",
            timeSpan: episode.timeSpan || "",
            details: episode.details || "",
            notes: episode.notes || "",
          }))
        : [],
      timelines:
        Array.isArray(novel.treatment?.timelines) && novel.treatment.timelines.length
          ? novel.treatment.timelines.map((timeline, index) => ({
              id: timeline.id || `timeline-legacy-${index}`,
              name: timeline.name || `ไทม์ไลน์ ${index + 1}`,
              events: Array.isArray(timeline.events)
                ? timeline.events.map((item, eventIndex) => ({
                    ...item,
                    id: item.id || `event-${timeline.id || `timeline-legacy-${index}`}-${eventIndex}`,
                    date: item.date || "",
                    era:
                      typeof item.era === "string" && item.era
                        ? item.era
                        : typeof timeline.era?.name === "string"
                          ? timeline.era.name
                          : "",
                    when: item.when || "",
                    title: item.title || "",
                    cast: item.cast || "",
                    details: item.details || "",
                    notes: item.notes || "",
                    treatmentEpisodeIds: Array.isArray(item.treatmentEpisodeIds)
                      ? [...new Set(item.treatmentEpisodeIds.filter(id => typeof id === "string"))]
                      : item.treatmentEpisodeId
                        ? [item.treatmentEpisodeId]
                        : [],
                  }))
                : [],
            }))
          : [
              {
                id: `timeline-${projectId}-main`,
                name: "ไทม์ไลน์หลัก",
                events: Array.isArray(novel.treatment?.timeline)
                  ? novel.treatment.timeline.map((item, eventIndex) => ({
                      ...item,
                      id: item.id || `event-${novel.id || "main"}-${eventIndex}`,
                      date: item.date || "",
                      era: typeof item.era === "string" ? item.era : "",
                      when: item.when || "",
                      title: item.title || "",
                      cast: item.cast || "",
                      details: item.details || "",
                      notes: item.notes || "",
                      treatmentEpisodeIds: Array.isArray(item.treatmentEpisodeIds)
                        ? [...new Set(item.treatmentEpisodeIds.filter(id => typeof id === "string"))]
                        : item.treatmentEpisodeId
                          ? [item.treatmentEpisodeId]
                          : [],
                    }))
                  : [],
              },
            ],
      activeTimelineId:
        novel.treatment?.activeTimelineId &&
        novel.treatment?.timelines?.some(
          (timeline, index) => (timeline.id || `timeline-legacy-${index}`) === novel.treatment.activeTimelineId
        )
          ? novel.treatment.activeTimelineId
          : novel.treatment?.timelines?.[0]?.id ||
            (novel.treatment?.timelines?.length ? "timeline-legacy-0" : `timeline-${projectId}-main`),
    },
    maps: normalizeMaps(novel.maps, projectId),
    cartographer: novel.cartographer?.version === 1 ? novel.cartographer : null,
    checklist: novel.checklist && Array.isArray(novel.checklist.items) ? novel.checklist : emptyChecklist(),
    chapters: Array.isArray(novel.chapters) ? novel.chapters : [],
    checkins: novel.checkins && typeof novel.checkins === "object" ? novel.checkins : {},
  };
}

export function projectSectionPayload(project, section) {
  return Object.fromEntries((PROJECT_SECTIONS[section] || []).map(key => [key, project[key]]));
}

export function normalizeProjectSection(project, section, value) {
  const base = makeNovel(project.title || "นิยายไม่มีชื่อ", project.genre || "");
  Object.assign(base, project, value && typeof value === "object" ? value : {});
  const normalized = normalizeNovel(base);
  return projectSectionPayload(normalized, section);
}

export function normalizeProjectRecords(projects) {
  if (projects === null || projects === undefined) return [];
  let records;
  if (Array.isArray(projects)) {
    records = Array.from(projects);
  } else if (projects && typeof projects === "object") {
    records = Object.entries(projects).map(([key, project]) => {
      if (!project || typeof project !== "object" || Array.isArray(project)) return project;
      if (typeof project.id === "string") return project;
      return /^\d+$/.test(key) ? project : { ...project, id: key };
    });
  } else {
    throw new Error("รายการนิยายบนคลาวด์มีรูปแบบไม่ถูกต้อง");
  }
  if (records.some(project => !project || typeof project !== "object" || typeof project.id !== "string")) {
    throw new Error("รายการนิยายบนคลาวด์มีรหัสเรื่องไม่ถูกต้อง");
  }
  return records;
}
