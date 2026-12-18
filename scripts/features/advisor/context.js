function assistantHistoryForRequest(messages) {
  return messages
    .slice(-11, -1)
    .filter(
      message => message && ["user", "assistant"].includes(message.role) && typeof message.content === "string"
    )
    .map(({ role, content }) => ({
      role,
      content: content.length > 4_000 ? `${content.slice(0, 3_970)}\n[ตัดข้อความส่วนที่เหลือ]` : content,
    }));
}

export function makeAssistantMemories(data, question, chatMessages) {
  if (!data)
    return { longTermMemory: "", storyMemory: "", conversationMemory: { history: [], currentTask: question } };
  const clean = value => (typeof value === "string" ? value.trim() : "");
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
    const worldSections = (data.worldbuilding?.customSections || [])
      .map((section, index) => {
        const entries = [
          `หมวดสารานุกรม ${index + 1}: ${clean(section.title) || "ยังไม่มีชื่อ"}`,
          clean(section.content) ? `ภาพรวมหมวด:\n${clean(section.content)}` : "",
        ];
        (section.details || []).forEach((detail, detailIndex) => {
          const title = clean(detail.title);
          const content = clean(detail.content);
          if (title || content)
            entries.push(
              `บทความสารานุกรม: ${title || `บทความย่อย ${detailIndex + 1}`}${content ? `\nเนื้อหา:\n${content}` : ""}`
            );
        });
        return entries.filter(Boolean).join("\n");
      })
      .filter(Boolean);
    addSection("สารานุกรมโลก — ข้อมูลล่าสุดจากทุกหมวดและทุกบทความ", worldSections);
    const characters = (data.characters || []).map(person => {
      const fields = (person.customFields || [])
        .map(field => {
          const label =
            data.characterFieldDefinitions?.find(item => item.id === field.fieldId)?.label || "รายละเอียด";
          return `${label}: ${clean(field.value)}`;
        })
        .filter(value => !value.endsWith(": "));
      return [
        `ตัวละคร: ${clean(person.name) || "ไม่มีชื่อ"}`,
        `บทบาท: ${clean(person.role)}`,
        `กลุ่ม: ${clean(person.group)}`,
        `เพศ: ${clean(person.sex)}`,
        `รายละเอียด: ${clean(person.details)}`,
        `ปรากฏตัวครั้งแรก: ${clean(person.firstAppearance)}`,
        `หมายเหตุ: ${clean(person.notes)}`,
        `หมายเหตุและข้อมูลเพิ่มเติม: ${fields.join(" · ")}`,
      ]
        .filter(value => !value.endsWith(": "))
        .join("\n");
    });
    addSection("ตัวละครทั้งหมด", characters);
    const characterMaps = (data.characterMaps || []).map(map => {
      const edges = (map.edges || []).map(edge => {
        const from = data.characters.find(person => person.id === edge.from)?.name || "ไม่ทราบตัวละคร";
        const to = data.characters.find(person => person.id === edge.to)?.name || "ไม่ทราบตัวละคร";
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
  });
  const storyMemory = formatSections(addSection => {
    const treatment = data.treatment || {};
    addSection("ทรีตเมนต์และโครงเรื่อง", [
      `Premise: ${clean(treatment.premise)}`,
      `ธีม: ${clean(treatment.theme)}`,
      `เดิมพัน: ${clean(treatment.stakes)}`,
      `ตอนจบ: ${clean(treatment.ending)}`,
      `ฉากเปิด: ${clean(treatment.opening)}`,
      `ช่วงกลาง: ${clean(treatment.middle)}`,
      `จุดไคลแมกซ์: ${clean(treatment.climax)}`,
      `เส้นเรื่องย่อย: ${clean(treatment.subplots)}`,
      ...(treatment.episodes || []).map((episode, index) =>
        [
          `ตอนทรีตเมนต์ ${index + 1}: ${clean(episode.title)}`,
          `ช่วงเวลา: ${clean(episode.timeSpan)}`,
          `รายละเอียด: ${clean(episode.details)}`,
          `หมายเหตุ: ${clean(episode.notes)}`,
        ].join("\n")
      ),
    ]);
    const timelines = (treatment.timelines || []).map(timeline =>
      [
        `ไทม์ไลน์: ${clean(timeline.name)}`,
        ...(timeline.events || []).map((item, index) =>
          [
            `เหตุการณ์ ${index + 1}: วันที่ ${clean(item.date)} · ช่วงเวลา ${clean(item.era)}`,
            `เวลา: ${clean(item.when)}`,
            `ชื่อเหตุการณ์: ${clean(item.title)}`,
            `ตัวละครที่เกี่ยวข้อง: ${clean(item.cast)}`,
            `รายละเอียด: ${clean(item.details)}`,
            `หมายเหตุ: ${clean(item.notes)}`,
            `ตอนทรีตเมนต์ที่เชื่อมโยง: ${(item.treatmentEpisodeIds || [])
              .map(id => {
                const episode = (treatment.episodes || []).find(candidate => candidate.id === id);
                return episode?.title || id;
              })
              .join(", ")}`,
          ].join("\n")
        ),
      ].join("\n")
    );
    addSection("ไทม์ไลน์ทุกชุด", timelines);
    const chapters = (data.chapters || []).map((chapter, index) =>
      [`ตอนที่ ${index + 1}: ${clean(chapter.title) || `ตอนที่ ${index + 1}`}`, clean(chapter.content)].join("\n")
    );
    addSection("ต้นฉบับทุกบท (ครบทุกบทที่บันทึก)", chapters);
    const checklist = (data.checklist?.items || []).map(
      (item, index) => `${index + 1}. ${clean(item.title)}${item.done ? " (เสร็จแล้ว)" : ""}`
    );
    addSection("เช็กลิสต์ความคืบหน้า", checklist);
    const checkins = Object.entries(data.checkins || {}).map(([date, entry]) =>
      [
        `${date}: ตอน ${data.chapters.find(chapter => chapter.id === entry.chapterId)?.title || "ไม่ระบุ"}`,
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
