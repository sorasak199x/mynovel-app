const HISTORY_MAX_COUNT = 20;
const HISTORY_MAX_LENGTH = 48_000;
const MESSAGE_MAX_LENGTH = 16_000;
const OMISSION = "\n[ละข้อความช่วงกลาง]\n";
const graphemes =
  typeof Intl.Segmenter === "function" ? new Intl.Segmenter("th", { granularity: "grapheme" }) : null;

function historyExcerpt(text, limit) {
  if (text.length <= limit) return text;
  if (limit <= OMISSION.length + 2) return "";

  // Give the tail more room so follow-ups can pick up at the last sentence.
  const available = limit - OMISSION.length;
  let end = Math.floor(available / 3);
  let start = text.length - (available - end);
  if (graphemes) {
    const segments = graphemes.segment(text);
    end = segments.containing(end).index;
    const lastOmitted = segments.containing(start - 1);
    start = lastOmitted.index + lastOmitted.segment.length;
  } else {
    // Never split a UTF-16 surrogate pair on older browsers.
    if (/[\uDC00-\uDFFF]/.test(text[end])) end--;
    if (/[\uDC00-\uDFFF]/.test(text[start])) start++;
  }
  return text.slice(0, end) + OMISSION + text.slice(start);
}

// The final entry is already sent as currentTask. Budget backwards, then send
// in chronological order. Never shorten the messages stored in the chat.
export function assistantHistoryForRequest(messages = []) {
  const history = [];
  let remaining = HISTORY_MAX_LENGTH;
  for (let i = messages.length - 2; i >= 0 && history.length < HISTORY_MAX_COUNT && remaining > 0; i--) {
    const message = messages[i];
    if (!["user", "assistant"].includes(message?.role) || typeof message.content !== "string") continue;
    if (!message.content.trim()) continue;
    const content = historyExcerpt(message.content, Math.min(remaining, MESSAGE_MAX_LENGTH));
    if (!content) break;
    history.push({ role: message.role, content });
    remaining -= content.length;
  }
  return history.reverse();
}

export function makeAssistantMemories(data, question, chatMessages) {
  if (!data)
    return { longTermMemory: "", storyMemory: "", conversationMemory: { history: [], currentTask: question } };
  const clean = value => (typeof value === "string" ? value.trim() : "");
  const chapterTitles = new Map();
  for (const list of [data.chapterIndex, data.chapters]) {
    list?.forEach((chapter, index) => {
      if (chapter.id) chapterTitles.set(chapter.id, clean(chapter.title) || `ตอนที่ ${index + 1}`);
    });
  }
  const formatSections = sections => {
    const parts = [];
    const addSection = (label, lines) => {
      const content = lines.map(clean).filter(Boolean).join("\n");
      if (content) parts.push(`${label}:\n${content}`);
    };
    sections(addSection);
    return parts.join("\n\n");
  };
  const longTermMemory = formatSections(addSection => {
    addSection("ข้อมูลนิยาย", [
      `ชื่อเรื่อง: ${clean(data.title) || "ยังไม่ได้ตั้งชื่อ"}`,
      `แนวเรื่อง: ${clean(data.genre) || "ยังไม่ได้ระบุ"}`,
      `สถานะ: ${clean(data.status) || "ยังไม่ได้ระบุ"}`,
      `คำโปรย: ${clean(data.tagline) || "ไม่มีข้อมูล"}`,
      `เรื่องย่อ/แก่นเรื่อง: ${clean(data.synopsis)}`,
      `โลก: ${clean(data.world)}`,
      `ยุคสมัย: ${clean(data.era)}`,
      `สถานที่: ${clean(data.place)}`,
    ]);
    const world = data.worldbuilding || {};
    const sections = world.customSections || [];
    const sectionTitles = new Map(sections.map(section => [section.id, clean(section.title)]));
    const article = (page, label) => {
      const aliases = (page.aliases || []).map(clean).filter(Boolean);
      const parent = page.parentSectionId && sectionTitles.get(page.parentSectionId);
      const content = clean(page.content);
      return [
        `${label}: ${clean(page.title) || "ยังไม่มีชื่อ"}`,
        parent && `หมวด: ${parent}`,
        aliases.length && `ชื่ออื่น: ${aliases.join(" · ")}`,
        content && `เนื้อหา:\n${content}`,
      ]
        .filter(Boolean)
        .join("\n");
    };
    const worldSections = sections
      .map((section, index) => {
        const entries = [
          `หมวดสารานุกรม ${index + 1}: ${clean(section.title) || "ยังไม่มีชื่อ"}`,
          clean(section.content) ? `ภาพรวมหมวด:\n${clean(section.content)}` : "",
        ];
        (section.details || []).forEach((detail, detailIndex) => {
          if (clean(detail.title) || clean(detail.content) || detail.aliases?.length)
            entries.push(article(detail, `บทความสารานุกรม ${detailIndex + 1}`));
        });
        return entries.filter(Boolean).join("\n");
      })
      .filter(Boolean);
    addSection("สารานุกรมโลก — ข้อมูลล่าสุดจากทุกหมวดและทุกบทความ", worldSections);
    addSection(
      "บทความเชื่อมโยงในสารานุกรม",
      (world.linkedPages || []).map((page, index) => article(page, `บทความเชื่อมโยง ${index + 1}`))
    );
    const fieldLabels = new Map((data.characterFieldDefinitions || []).map(field => [field.id, field.label]));
    const characterNames = new Map((data.characters || []).map(person => [person.id, person.name]));
    const characters = (data.characters || []).map(person => {
      const fields = (person.customFields || [])
        .map(field => {
          const label = fieldLabels.get(field.fieldId) || clean(field.label) || "รายละเอียด";
          return `${label}: ${clean(field.value)}`;
        })
        .filter(value => !value.endsWith(": "));
      return [
        `ตัวละคร: ${clean(person.name) || "ไม่มีชื่อ"}`,
        `บทบาท: ${clean(person.role)}`,
        `กลุ่ม: ${clean(person.group)}`,
        `เพศ: ${clean(person.sex)}`,
        `รายละเอียด: ${clean(person.details)}`,
        `ปรากฏตัวครั้งแรก: ${chapterTitles.get(person.firstAppearanceChapterId) || clean(person.firstAppearance)}`,
        `หมายเหตุ: ${clean(person.notes)}`,
        `หมายเหตุและข้อมูลเพิ่มเติม: ${fields.join(" · ")}`,
      ]
        .filter(value => !value.endsWith(": "))
        .join("\n");
    });
    addSection("ตัวละครทั้งหมด", characters);
    const characterMaps = (data.characterMaps || []).map(map => {
      const edges = (map.edges || []).map(edge => {
        const from = characterNames.get(edge.from) || "ไม่ทราบตัวละคร";
        const to = characterNames.get(edge.to) || "ไม่ทราบตัวละคร";
        return `${from} → ${to}${clean(edge.label) ? ` (${clean(edge.label)})` : ""}${clean(edge.details) ? `: ${clean(edge.details)}` : ""}`;
      });
      return [
        `แผนผัง: ${clean(map.name)}`,
        `รายละเอียด: ${clean(map.description)}`,
        `ความสัมพันธ์:\n${edges.join("\n")}`,
      ]
        .filter(value => !value.endsWith(":\n"))
        .join("\n");
    });
    addSection("แผนผังและความสัมพันธ์ตัวละคร", characterMaps);
    const maps = (data.maps?.items || []).map(map =>
      [
        `แผนที่: ${clean(map.name)}`,
        `รายละเอียดแผนที่: ${clean(map.description)}`,
        ...(map.objects || [])
          .filter(item =>
            [
              item.name,
              item.subtitle,
              item.description,
              item.history,
              item.significance,
              item.routes,
              item.secrets,
              item.region,
              item.population,
              item.climate,
              item.governance,
              item.levels,
              item.quest,
              item.encounter,
            ].some(value => clean(value))
          )
          .map(item =>
            [
              `${clean(item.name) || "สถานที่ไม่มีชื่อ"} (${clean(item.type) || clean(item.kind)})`,
              `คำบรรยายสั้น: ${clean(item.subtitle)}`,
              `ภูมิภาค: ${clean(item.region)}`,
              `ประชากร: ${clean(item.population)}`,
              `ภูมิอากาศ: ${clean(item.climate)}`,
              `ผู้ปกครอง: ${clean(item.governance)}`,
              `ระดับ: ${clean(item.levels)}`,
              `ภารกิจ: ${clean(item.quest)}`,
              `สิ่งที่พบ: ${clean(item.encounter)}`,
              `ประวัติ: ${clean(item.history)}`,
              `ความสำคัญ: ${clean(item.significance)}`,
              `เส้นทาง: ${clean(item.routes)}`,
              `รายละเอียด: ${clean(item.description)}`,
              `ความลับ: ${clean(item.secrets)}`,
            ]
              .filter(value => !value.endsWith(": "))
              .join("\n")
          ),
      ].join("\n")
    );
    addSection("สถานที่และข้อมูลแผนที่", maps);
    // Some worlds have only a catalog reference. Only include available text,
    // never the record keys, drawing commands, or terrain data.
    const atlas = (data.cartographer?.worlds || []).map(world =>
      [
        `โลก: ${clean(world.title) || "ยังไม่มีชื่อ"}`,
        ...(world.pins || []).map(pin =>
          [
            `สถานที่: ${clean(pin.name) || "ยังไม่มีชื่อ"}`,
            `ฝ่าย: ${clean(pin.faction)}`,
            `ระดับ: ${clean(pin.level)}`,
            `หมายเหตุ: ${clean(pin.notes)}`,
          ]
            .filter(value => !value.endsWith(": "))
            .join("\n")
        ),
      ].join("\n")
    );
    addSection("โลกและหมุดแผนที่ที่โหลดแล้ว", atlas);
  });
  const storyMemory = formatSections(addSection => {
    const treatment = data.treatment || {};
    const episodes = treatment.episodes || [];
    const episodeTitles = new Map(
      episodes.map((episode, index) => [episode.id, `ตอนทรีตเมนต์ ${index + 1}: ${clean(episode.title)}`.trim()])
    );
    addSection("ทรีตเมนต์และโครงเรื่อง", [
      `Premise: ${clean(treatment.premise)}`,
      `ธีม: ${clean(treatment.theme)}`,
      `เดิมพัน: ${clean(treatment.stakes)}`,
      `ตอนจบ: ${clean(treatment.ending)}`,
      `ฉากเปิด: ${clean(treatment.opening)}`,
      `ช่วงกลาง: ${clean(treatment.middle)}`,
      `จุดไคลแมกซ์: ${clean(treatment.climax)}`,
      `เส้นเรื่องย่อย: ${clean(treatment.subplots)}`,
      ...episodes.map((episode, index) =>
        [
          `ตอนทรีตเมนต์ ${index + 1}: ${clean(episode.title)}`,
          `ช่วงเวลา: ${clean(episode.timeSpan)}`,
          `รายละเอียด: ${clean(episode.details)}`,
          `หมายเหตุ: ${clean(episode.notes)}`,
        ].join("\n")
      ),
    ]);
    const sources = treatment.timelines?.length
      ? treatment.timelines
      : treatment.timeline?.length
        ? [{ name: "ไทม์ไลน์หลัก", events: treatment.timeline }]
        : [];
    const timelines = sources.map(timeline =>
      [
        `ไทม์ไลน์: ${clean(timeline.name)}`,
        ...(timeline.events || []).map((item, index) =>
          [
            `เหตุการณ์ ${index + 1}: วันที่ ${clean(item.date)} · ช่วงเวลา ${clean(item.era) || clean(timeline.era?.name)}`,
            `เวลา: ${clean(item.when)}`,
            `ชื่อเหตุการณ์: ${clean(item.title)}`,
            `ตัวละครที่เกี่ยวข้อง: ${clean(item.cast)}`,
            `รายละเอียด: ${clean(item.details)}`,
            `หมายเหตุ: ${clean(item.notes)}`,
            `ตอนทรีตเมนต์ที่เชื่อมโยง: ${(
              item.treatmentEpisodeIds || (item.treatmentEpisodeId ? [item.treatmentEpisodeId] : [])
            )
              .map(id => episodeTitles.get(id) || id)
              .join(", ")}`,
          ].join("\n")
        ),
      ].join("\n")
    );
    addSection("ไทม์ไลน์ทุกชุด", timelines);
    const chapters = (data.chapters || []).map((chapter, index) =>
      [`ตอนที่ ${index + 1}: ${clean(chapter.title) || `ตอนที่ ${index + 1}`}`, clean(chapter.content)].join("\n")
    );
    addSection("ต้นฉบับจากข้อมูลบทที่แนบมา", chapters);
    const checklist = (data.checklist?.items || []).map(
      (item, index) => `${index + 1}. ${clean(item.title)}${item.done ? " (เสร็จแล้ว)" : ""}`
    );
    addSection("เช็กลิสต์ความคืบหน้า", checklist);
    const checkins = Object.entries(data.checkins || {}).map(([date, entry]) =>
      [
        `${date}: ตอน ${chapterTitles.get(entry.chapterId) || "ไม่ระบุ"}`,
        `จำนวนคำ: ${clean(String(entry.words || ""))}`,
        `สถานะ: ${clean(entry.mood)}`,
        `บันทึก: ${clean(entry.notes)}`,
      ].join("\n")
    );
    addSection("บันทึกความคืบหน้ารายวัน", checkins);
  });
  return {
    longTermMemory,
    storyMemory,
    conversationMemory: {
      history: assistantHistoryForRequest(chatMessages),
      currentTask: question,
    },
  };
}
