import { showPage } from "../app/router.js";
import { data } from "../app/session.js";
import { sectionSaver } from "../data/save.js";
import { requestDeleteConfirmation } from "../ui/dialogs.js";
import { $, arrowIcon, escapeHTML } from "../ui/dom.js";

const save = sectionSaver("worldbuilding");

let activeWorldbuildingEntry = null;
const collapsedWorldbuildingSections = new Set();
let worldbuildingSectionDrag = null;
let worldbuildingReadMode = false;
let worldbuildingSearchIndex = [];
let worldbuildingIndexTimer = null;
let worldbuildingSearchTimer = null;

function renderWorldbuildingIndex() {
  if (!data) return;
  const sections = data.worldbuilding.customSections;
  const articleCount = sections.reduce((count, section) => count + section.details.length, 0);
  worldbuildingSearchIndex = [
    ...sections.flatMap(section => [
      {
        type: "section",
        id: section.id,
        sectionId: section.id,
        title: section.title || "หมวดที่ยังไม่มีชื่อ",
        sectionTitle: section.title || "หมวดที่ยังไม่มีชื่อ",
        content: section.content || "",
      },
      ...section.details.map(detail => ({
        type: "detail",
        id: detail.id,
        sectionId: section.id,
        title: detail.title || "บทความที่ยังไม่มีชื่อ",
        sectionTitle: section.title || "หมวดที่ยังไม่มีชื่อ",
        content: detail.content || "",
      })),
    ]),
    ...(data.worldbuilding.linkedPages || []).map(page => ({
      type: "linked",
      id: page.id,
      title: page.title || "บทความเชื่อมโยงที่ยังไม่มีชื่อ",
      sectionTitle: "บทความเชื่อมโยง",
      content: page.content || "",
    })),
  ].map(entry => ({
    ...entry,
    searchable: `${entry.title} ${entry.sectionTitle} ${entry.content}`.toLocaleLowerCase(),
  }));
  $("#worldbuilding-entry-count").textContent = `${sections.length} หมวด · ${articleCount} บทความ`;
  $("#worldbuilding-toc").innerHTML = sections.length
    ? sections
        .map(section => {
          const collapsed = collapsedWorldbuildingSections.has(section.id);
          return `<div class="worldbuilding-toc-section" data-worldbuilding-section-item="${escapeHTML(section.id)}">
            <div class="worldbuilding-toc-section-row">
              <button type="button" class="worldbuilding-toc-link${activeWorldbuildingEntry?.type === "section" && activeWorldbuildingEntry.id === section.id ? " active" : ""}" data-worldbuilding-select-section="${escapeHTML(section.id)}" data-worldbuilding-drag-section="${escapeHTML(section.id)}" aria-label="กดค้างแล้วลากเพื่อจัดลำดับหมวด: ${escapeHTML(section.title || "หมวดที่ยังไม่มีชื่อ")}" title="กดค้างแล้วลากเพื่อจัดลำดับหมวด">${escapeHTML(section.title || "หมวดที่ยังไม่มีชื่อ")}</button>
              <button type="button" class="worldbuilding-toc-collapse" data-worldbuilding-collapse-section="${escapeHTML(section.id)}" aria-label="${collapsed ? "ขยาย" : "ย่อ"}บทความในหมวด ${escapeHTML(section.title || "หมวดที่ยังไม่มีชื่อ")}" aria-expanded="${!collapsed}" title="${collapsed ? "ขยายบทความ" : "ย่อบทความ"}">${arrowIcon()}</button>
            </div>
            <div class="worldbuilding-toc-details"${collapsed ? " hidden" : ""}>
              ${section.details.map(detail => `<button type="button" class="worldbuilding-toc-link detail${activeWorldbuildingEntry?.type === "detail" && activeWorldbuildingEntry.id === detail.id ? " active" : ""}" data-worldbuilding-select-detail="${escapeHTML(section.id)}" data-detail-id="${escapeHTML(detail.id)}">${escapeHTML(detail.title || "บทความที่ยังไม่มีชื่อ")}</button>`).join("")}
            </div>
          </div>`;
        })
        .join("")
    : `<div class="worldbuilding-index-empty">หมวดที่คุณสร้างจะแสดงที่นี่ พร้อมลิงก์ไปยังบทความแต่ละเรื่อง</div>`;
}

function findWorldbuildingEntryByTitle(title) {
  const normalized = title.trim().toLocaleLowerCase();
  if (!normalized) return null;
  for (const section of data?.worldbuilding.customSections || []) {
    if (section.title.trim().toLocaleLowerCase() === normalized)
      return { type: "section", id: section.id, sectionId: section.id, title: section.title };
    const detail = section.details.find(item => item.title.trim().toLocaleLowerCase() === normalized);
    if (detail) return { type: "detail", id: detail.id, sectionId: section.id, title: detail.title };
  }
  for (const section of data?.worldbuilding.customSections || []) {
    const detail = section.details.find(item =>
      item.aliases.some(alias => alias.toLocaleLowerCase() === normalized)
    );
    if (detail) return { type: "detail", id: detail.id, sectionId: section.id, title: detail.title };
  }
  const linkedPage = data?.worldbuilding.linkedPages?.find(
    page =>
      page.title.trim().toLocaleLowerCase() === normalized ||
      page.aliases.some(alias => alias.toLocaleLowerCase() === normalized)
  );
  if (linkedPage) return { type: "linked", id: linkedPage.id, title: linkedPage.title };
  return null;
}

function renderWorldbuildingReadPreview(content) {
  const paragraphs = (content || "").split(/\r?\n\r?\n/).filter(paragraph => paragraph.trim());
  if (!paragraphs.length) return `<p class="worldbuilding-preview-empty">ยังไม่มีเนื้อหาในบทความนี้</p>`;
  return paragraphs
    .map(paragraph => {
      const pattern = /\[\[([^\]]+)\]\]/g;
      let output = "",
        lastIndex = 0,
        match;
      while ((match = pattern.exec(paragraph))) {
        output += escapeHTML(paragraph.slice(lastIndex, match.index)).replace(/\r?\n/g, "<br>");
        const title = match[1].trim();
        if (!title) output += escapeHTML(match[0]);
        else {
          const entry = findWorldbuildingEntryByTitle(title);
          if (entry) {
            const route = { projectId: data.id, type: entry.type, id: entry.id, readMode: true };
            output += `<a class="worldbuilding-wiki-link" href="${escapeHTML(worldbuildingHistoryUrl(route))}" data-worldbuilding-link-type="${entry.type}" data-worldbuilding-link-id="${escapeHTML(entry.id)}">${escapeHTML(title)}</a>`;
          } else
            output += `<button type="button" class="worldbuilding-wiki-link unresolved" data-worldbuilding-create-link="${escapeHTML(title)}" title="คลิกเพื่อสร้างบทความนี้">${escapeHTML(title)} ＋</button>`;
        }
        lastIndex = pattern.lastIndex;
      }
      output += escapeHTML(paragraph.slice(lastIndex)).replace(/\r?\n/g, "<br>");
      return `<p>${output}</p>`;
    })
    .join("");
}

function queueWorldbuildingIndexRefresh(delay = 350) {
  clearTimeout(worldbuildingIndexTimer);
  worldbuildingIndexTimer = setTimeout(() => {
    worldbuildingIndexTimer = null;
    if (!data) return;
    renderWorldbuildingIndex();
    applyWorldbuildingSearch();
  }, delay);
}

function worldbuildingSearchSnippet(entry, query) {
  const content = entry.content || "";
  if (!content) return entry.type === "detail" ? `อยู่ในหมวด ${entry.sectionTitle}` : "หมวดสารานุกรม";
  const position = content.toLocaleLowerCase().indexOf(query);
  if (position < 0) return content.slice(0, 120);
  const start = Math.max(0, position - 45);
  const end = Math.min(content.length, position + query.length + 75);
  return `${start ? "…" : ""}${content.slice(start, end)}${end < content.length ? "…" : ""}`;
}

export function renderWorldbuilding() {
  if (!data) return;
  const sections = data.worldbuilding.customSections;
  const linkedPages = data.worldbuilding.linkedPages || [];
  const linkedPage =
    activeWorldbuildingEntry?.type === "linked"
      ? linkedPages.find(page => page.id === activeWorldbuildingEntry.id)
      : null;
  const selectedSection =
    sections.find(
      section => section.id === activeWorldbuildingEntry?.id && activeWorldbuildingEntry.type === "section"
    ) ||
    sections.find(
      section =>
        section.details.some(detail => detail.id === activeWorldbuildingEntry?.id) &&
        activeWorldbuildingEntry.type === "detail"
    ) ||
    sections[0];
  const activeEntryExists =
    sections.some(
      section =>
        (activeWorldbuildingEntry?.type === "section" && section.id === activeWorldbuildingEntry.id) ||
        (activeWorldbuildingEntry?.type === "detail" &&
          section.details.some(detail => detail.id === activeWorldbuildingEntry.id))
    ) || Boolean(linkedPage);
  if (!activeEntryExists)
    activeWorldbuildingEntry = selectedSection ? { type: "section", id: selectedSection.id } : null;
  if (
    activeWorldbuildingEntry?.type === "detail" &&
    !selectedSection?.details.some(detail => detail.id === activeWorldbuildingEntry.id)
  )
    activeWorldbuildingEntry = selectedSection ? { type: "section", id: selectedSection.id } : null;
  if (linkedPage) {
    const parentSection = sections.find(section => section.id === linkedPage.parentSectionId);
    const articleTitle = linkedPage.title || "บทความเชื่อมโยงที่ยังไม่มีชื่อ";
    const breadcrumb = parentSection
      ? `<div class="worldbuilding-article-breadcrumb"><button type="button" data-worldbuilding-select-section="${escapeHTML(parentSection.id)}">สารานุกรม</button>${arrowIcon("right")}<button type="button" data-worldbuilding-select-section="${escapeHTML(parentSection.id)}">${escapeHTML(parentSection.title || "หมวดที่ยังไม่มีชื่อ")}</button>${arrowIcon("right")}<span>${escapeHTML(articleTitle)}</span></div>`
      : `<div class="worldbuilding-article-breadcrumb"><span>สารานุกรม</span>${arrowIcon("right")}<span>${escapeHTML(articleTitle)}</span></div>`;
    const titleField = worldbuildingReadMode
      ? `<h1 class="worldbuilding-article-title">${escapeHTML(articleTitle)}</h1>`
      : `<input class="worldbuilding-article-title" type="text" data-worldbuilding-linked-title="${escapeHTML(linkedPage.id)}" data-original-title="${escapeHTML(linkedPage.title)}" maxlength="80" aria-label="ชื่อบทความ" value="${escapeHTML(linkedPage.title)}" placeholder="ตั้งชื่อบทความ">`;
    const bodyField = worldbuildingReadMode
      ? `<div class="worldbuilding-read-preview">${renderWorldbuildingReadPreview(linkedPage.content)}</div>`
      : `<textarea class="worldbuilding-article-content" data-worldbuilding-linked-content="${escapeHTML(linkedPage.id)}" placeholder="เขียนเนื้อหาของบทความนี้…">${escapeHTML(linkedPage.content)}</textarea><p class="worldbuilding-link-help">เชื่อมไปยังหมวดหรือบทความอื่นด้วยรูปแบบ [[ชื่อบทความ]]</p>`;
    const modeButton = `<button type="button" class="button worldbuilding-mode-button" data-worldbuilding-toggle-mode>${worldbuildingReadMode ? "✎ แก้ไข" : "◉ ดูหน้าอ่าน"}</button>`;
    const tools = `${modeButton}${worldbuildingReadMode ? "" : `<button type="button" class="icon-button delete-button" data-delete-worldbuilding-linked-page="${escapeHTML(linkedPage.id)}" aria-label="ลบบทความนี้" title="ลบบทความนี้">ลบบทความ</button>`}`;
    $("#worldbuilding-custom-list").innerHTML = `
          ${breadcrumb}
          <header class="worldbuilding-article-heading">${titleField}<div class="worldbuilding-article-tools">${tools}</div></header>
          <p class="worldbuilding-article-kicker">บทความเชื่อมโยง · ${worldbuildingReadMode ? "โหมดอ่าน" : "บันทึกอัตโนมัติ"}</p>
          ${bodyField}`;
    renderWorldbuildingIndex();
    resizeWorldbuildingEditor();
    applyWorldbuildingSearch();
    return;
  }
  const currentSection =
    sections.find(
      section => section.id === activeWorldbuildingEntry?.id && activeWorldbuildingEntry.type === "section"
    ) ||
    sections.find(
      section =>
        section.details.some(detail => detail.id === activeWorldbuildingEntry?.id) &&
        activeWorldbuildingEntry.type === "detail"
    ) ||
    selectedSection;
  const currentDetail = currentSection?.details.find(
    detail => detail.id === activeWorldbuildingEntry?.id && activeWorldbuildingEntry.type === "detail"
  );
  renderWorldbuildingIndex();
  if (!currentSection) {
    $("#worldbuilding-custom-list").innerHTML = `
          <div class="worldbuilding-article-empty">
            <svg class="tool-friend" viewBox="0 0 220 144" aria-hidden="true" focusable="false"><use href="#theme-scene"/></svg>
            <strong>เริ่มต้นสร้างสารานุกรมโลกของคุณ</strong>
            <p>สร้างหมวดแรกสำหรับรวบรวมความรู้ เช่น ภูมิศาสตร์ วัฒนธรรม เวทมนตร์ หรือประวัติศาสตร์ แล้วเพิ่มบทความภายในหมวดนั้น</p>
            <button type="button" class="button primary" id="worldbuilding-empty-add">＋ สร้างหมวดแรก</button>
          </div>`;
    applyWorldbuildingSearch();
    return;
  }
  const articleTitle =
    currentDetail?.title || (currentDetail ? "บทความที่ยังไม่มีชื่อ" : currentSection.title || "หมวดที่ยังไม่มีชื่อ");
  const breadcrumb = currentDetail
    ? `<div class="worldbuilding-article-breadcrumb"><button type="button" data-worldbuilding-select-section="${escapeHTML(currentSection.id)}">สารานุกรม</button>${arrowIcon("right")}<button type="button" data-worldbuilding-select-section="${escapeHTML(currentSection.id)}">${escapeHTML(currentSection.title || "หมวดที่ยังไม่มีชื่อ")}</button>${arrowIcon("right")}<span>${escapeHTML(articleTitle)}</span></div>`
    : `<div class="worldbuilding-article-breadcrumb"><span>สารานุกรม</span>${arrowIcon("right")}<span>${escapeHTML(currentSection.title || "หมวดที่ยังไม่มีชื่อ")}</span></div>`;
  const titleField = currentDetail
    ? worldbuildingReadMode
      ? `<h1 class="worldbuilding-article-title">${escapeHTML(currentDetail.title || "บทความที่ยังไม่มีชื่อ")}</h1>`
      : `<input class="worldbuilding-article-title" type="text" data-worldbuilding-detail-title="${escapeHTML(currentDetail.id)}" maxlength="80" aria-label="ชื่อบทความ" value="${escapeHTML(currentDetail.title)}" placeholder="ตั้งชื่อบทความ">`
    : worldbuildingReadMode
      ? `<h1 class="worldbuilding-article-title">${escapeHTML(currentSection.title || "หมวดที่ยังไม่มีชื่อ")}</h1>`
      : `<input class="worldbuilding-article-title" type="text" data-worldbuilding-section-title="${escapeHTML(currentSection.id)}" maxlength="80" aria-label="ชื่อหมวด" value="${escapeHTML(currentSection.title)}" placeholder="ตั้งชื่อหมวด">`;
  const bodyContent = currentDetail?.content || currentSection.content || "";
  const bodyField = worldbuildingReadMode
    ? `<div class="worldbuilding-read-preview">${renderWorldbuildingReadPreview(bodyContent)}</div><p class="worldbuilding-link-help">ลิงก์ภายในสารานุกรมใช้รูปแบบ [[ชื่อหมวดหรือบทความ]]</p>`
    : currentDetail
      ? `<label class="worldbuilding-aliases">ชื่อเรียกอื่นสำหรับเชื่อมลิงก์ (คั่นด้วยจุลภาคหรือขึ้นบรรทัดใหม่)<textarea data-worldbuilding-detail-aliases="${escapeHTML(currentDetail.id)}" aria-label="ชื่อเรียกอื่นของบทความ" placeholder="เพิ่มชื่อเรียกหรือคำอื่นที่ใช้กล่าวถึง">${escapeHTML((currentDetail.aliases || []).join("\n"))}</textarea></label><textarea class="worldbuilding-article-content" data-worldbuilding-detail-content="${escapeHTML(currentDetail.id)}" placeholder="เขียนเนื้อหาของบทความนี้…">${escapeHTML(currentDetail.content)}</textarea><p class="worldbuilding-link-help">เชื่อมไปยังหมวดหรือบทความอื่นด้วยรูปแบบ [[ชื่อบทความ]]</p>`
      : `<textarea class="worldbuilding-article-content" data-worldbuilding-section-content="${escapeHTML(currentSection.id)}" placeholder="เขียนบทนำหรือภาพรวมของหมวดนี้…">${escapeHTML(currentSection.content)}</textarea><p class="worldbuilding-link-help">เชื่อมไปยังหมวดหรือบทความอื่นด้วยรูปแบบ [[ชื่อบทความ]]</p>`;
  const modeButton = `<button type="button" class="button worldbuilding-mode-button" data-worldbuilding-toggle-mode>${worldbuildingReadMode ? "✎ แก้ไข" : "◉ ดูหน้าอ่าน"}</button>`;
  const articleTools = currentDetail
    ? `${modeButton}${worldbuildingReadMode ? "" : `<button type="button" class="icon-button delete-button" data-delete-worldbuilding-detail="${escapeHTML(currentSection.id)}" data-detail-id="${escapeHTML(currentDetail.id)}" aria-label="ลบบทความนี้" title="ลบบทความนี้">ลบบทความ</button>`}`
    : `${modeButton}${worldbuildingReadMode ? "" : `<button type="button" class="icon-button delete-button" data-delete-worldbuilding-section="${escapeHTML(currentSection.id)}" aria-label="ลบหมวดนี้" title="ลบหมวดนี้">ลบหมวด</button>`}`;
  const relatedArticles = currentSection.details.filter(detail => detail.id !== currentDetail?.id);
  const sectionContents = currentDetail
    ? ""
    : `
        <hr class="worldbuilding-article-rule">
        <div class="worldbuilding-subarticle-heading">
          <h2>บทความในหมวดนี้</h2><span class="worldbuilding-entry-count">${currentSection.details.length} บทความ</span>
        </div>
        ${
          currentSection.details.length
            ? `<div class="worldbuilding-subpage-list">${currentSection.details
                .map(
                  detail => `
            <button type="button" class="worldbuilding-subpage-link" data-worldbuilding-select-detail="${escapeHTML(currentSection.id)}" data-detail-id="${escapeHTML(detail.id)}">
              <span><strong>${escapeHTML(detail.title || "บทความที่ยังไม่มีชื่อ")}</strong><small>${escapeHTML(detail.content || "ยังไม่มีคำอธิบายของบทความนี้")}</small></span><span class="worldbuilding-subpage-arrow" aria-hidden="true">${arrowIcon("right")}</span>
            </button>`
                )
                .join("")}</div>`
            : `<div class="worldbuilding-article-notice">หมวดนี้ยังไม่มีบทความย่อย กด “เพิ่มบทความ” เพื่อเริ่มบันทึกข้อมูลอย่างละเอียด</div>`
        }
        <div class="worldbuilding-article-actions"><button type="button" class="button" data-add-worldbuilding-detail="${escapeHTML(currentSection.id)}">＋ เพิ่มบทความในหมวดนี้</button></div>`;
  const relatedNav =
    currentDetail && relatedArticles.length
      ? `<div class="worldbuilding-related"><span>บทความอื่นในหมวด:</span>${relatedArticles.map(detail => `<button type="button" data-worldbuilding-select-detail="${escapeHTML(currentSection.id)}" data-detail-id="${escapeHTML(detail.id)}">${escapeHTML(detail.title || "บทความที่ยังไม่มีชื่อ")}</button>`).join("")}</div>`
      : "";
  $("#worldbuilding-custom-list").innerHTML = `
        ${breadcrumb}
        <header class="worldbuilding-article-heading">
          ${titleField}<div class="worldbuilding-article-tools">${articleTools}</div>
        </header>
        <p class="worldbuilding-article-kicker">${currentDetail ? "บทความในหมวด" : "บทนำหมวดหมู่"} · ${worldbuildingReadMode ? "โหมดอ่าน" : "บันทึกอัตโนมัติ"}</p>
        ${bodyField}
        ${sectionContents}${relatedNav}`;
  resizeWorldbuildingEditor();
  applyWorldbuildingSearch();
}

function resizeWorldbuildingEditor(editor = $("#worldbuilding-custom-list .worldbuilding-article-content")) {
  if (!editor) return;
  editor.style.height = "auto";
  editor.style.height = `${Math.max(editor.scrollHeight, 320)}px`;
}

function worldbuildingHistoryUrl(entry) {
  return `#worldbuilding/${encodeURIComponent(entry.projectId)}/${entry.type}/${encodeURIComponent(entry.id)}`;
}

function navigateWorldbuildingEntry(type, id, readMode = worldbuildingReadMode) {
  if (!data || !id) return;
  const currentEntry = activeWorldbuildingEntry;
  const targetEntry = { projectId: data.id, type, id, readMode };
  const route = history.state?.fableWorldbuilding;
  const currentRouteIsCurrent =
    route?.projectId === data.id && route.type === currentEntry?.type && route.id === currentEntry?.id;
  if (currentEntry && !currentRouteIsCurrent) {
    const currentState = {
      projectId: data.id,
      type: currentEntry.type,
      id: currentEntry.id,
      readMode: worldbuildingReadMode,
    };
    history.replaceState(
      { ...history.state, fableWorldbuilding: currentState },
      "",
      worldbuildingHistoryUrl(currentState)
    );
  }
  if (currentEntry?.type !== type || currentEntry.id !== id) {
    history.pushState(
      { ...history.state, fableWorldbuilding: targetEntry },
      "",
      worldbuildingHistoryUrl(targetEntry)
    );
  }
  activeWorldbuildingEntry = { type, id };
  worldbuildingReadMode = readMode;
  renderWorldbuilding();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

window.addEventListener("popstate", event => {
  const route = event.state?.fableWorldbuilding;
  if (!route || route.projectId !== data?.id) return;
  const entryExists =
    route.type === "section"
      ? data.worldbuilding.customSections.some(section => section.id === route.id)
      : route.type === "detail"
        ? data.worldbuilding.customSections.some(section => section.details.some(detail => detail.id === route.id))
        : route.type === "linked" && (data.worldbuilding.linkedPages || []).some(page => page.id === route.id);
  if (!entryExists) return;
  activeWorldbuildingEntry = { type: route.type, id: route.id };
  worldbuildingReadMode = Boolean(route.readMode);
  if (!$("#worldbuilding").classList.contains("active")) showPage("worldbuilding");
  else renderWorldbuilding();
});

function applyWorldbuildingSearch() {
  const query = $("#worldbuilding-search").value.trim().toLocaleLowerCase();
  const status = $("#worldbuilding-search-status");
  const results = $("#worldbuilding-search-results");
  status.hidden = !query;
  results.hidden = !query;
  if (!query) {
    status.textContent = "";
    results.replaceChildren();
    return;
  }
  const matches = worldbuildingSearchIndex.filter(entry => entry.searchable.includes(query));
  status.textContent = matches.length
    ? `ผลการค้นหา ${matches.length} รายการ`
    : `ไม่พบข้อมูลที่ตรงกับ “${$("#worldbuilding-search").value.trim()}”`;
  results.innerHTML = matches.length
    ? matches
        .slice(0, 40)
        .map(
          entry => `
          <button type="button" class="worldbuilding-search-result" role="option" data-worldbuilding-search-type="${entry.type}" data-worldbuilding-search-id="${escapeHTML(entry.id)}">
          <strong>${escapeHTML(entry.title)}</strong><small>${escapeHTML(entry.type === "linked" ? "บทความเชื่อมโยง" : entry.type === "detail" ? `บทความ · ${entry.sectionTitle}` : "หมวดสารานุกรม")} · ${escapeHTML(worldbuildingSearchSnippet(entry, query))}</small>
          </button>`
        )
        .join("")
    : `<div class="worldbuilding-search-empty">ลองค้นด้วยชื่อหมวด ชื่อบทความ หรือคำที่อยู่ในเนื้อหา</div>`;
}

const worldbuildingToc = $("#worldbuilding-toc");
const clearWorldbuildingSectionDrag = () => {
  if (!worldbuildingSectionDrag) return;
  clearTimeout(worldbuildingSectionDrag.timer);
  worldbuildingSectionDrag.source?.classList.remove("is-dragging");
  worldbuildingSectionDrag.target?.classList.remove("is-drop-target");
  worldbuildingSectionDrag = null;
};

worldbuildingToc.addEventListener("pointerdown", event => {
  const handle = event.target.closest("[data-worldbuilding-drag-section]");
  if (!handle || event.button !== 0 || !data) return;
  clearWorldbuildingSectionDrag();
  const sectionId = handle.dataset.worldbuildingDragSection;
  const source = handle.closest("[data-worldbuilding-section-item]");
  const drag = {
    sectionId,
    source,
    startX: event.clientX,
    startY: event.clientY,
    pointerId: event.pointerId,
    active: false,
    timer: null,
    target: null,
  };
  drag.timer = setTimeout(() => {
    if (worldbuildingSectionDrag !== drag) return;
    drag.active = true;
    source.classList.add("is-dragging");
  }, 260);
  worldbuildingSectionDrag = drag;
});

document.addEventListener(
  "pointermove",
  event => {
    const drag = worldbuildingSectionDrag;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (!drag.active) {
      if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 9) {
        clearTimeout(drag.timer);
        drag.timer = null;
      }
      return;
    }
    event.preventDefault();
    const target = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest("[data-worldbuilding-section-item]");
    if (!target || target === drag.source) return;
    drag.target?.classList.remove("is-drop-target");
    drag.target = target;
    target.classList.add("is-drop-target");
    const bounds = target.getBoundingClientRect();
    worldbuildingToc.insertBefore(
      drag.source,
      event.clientY < bounds.top + bounds.height / 2 ? target : target.nextSibling
    );
  },
  { passive: false }
);

document.addEventListener("pointerup", event => {
  const drag = worldbuildingSectionDrag;
  if (!drag || drag.pointerId !== event.pointerId) return;
  if (drag.active && data) {
    const orderedIds = [...worldbuildingToc.querySelectorAll(":scope > [data-worldbuilding-section-item]")].map(
      item => item.dataset.worldbuildingSectionItem
    );
    const sectionsById = new Map(data.worldbuilding.customSections.map(section => [section.id, section]));
    data.worldbuilding.customSections = orderedIds.map(id => sectionsById.get(id)).filter(Boolean);
    renderWorldbuildingIndex();
    save();
  }
  clearWorldbuildingSectionDrag();
});

document.addEventListener("pointercancel", event => {
  if (worldbuildingSectionDrag?.pointerId === event.pointerId) clearWorldbuildingSectionDrag();
});

$("#worldbuilding").addEventListener("click", event => {
  if (!data) return;
  const collapseSection = event.target.closest("[data-worldbuilding-collapse-section]");
  if (collapseSection) {
    const sectionId = collapseSection.dataset.worldbuildingCollapseSection;
    if (collapsedWorldbuildingSections.has(sectionId)) collapsedWorldbuildingSections.delete(sectionId);
    else collapsedWorldbuildingSections.add(sectionId);
    renderWorldbuildingIndex();
    return;
  }
  const searchResult = event.target.closest("[data-worldbuilding-search-type]");
  if (searchResult) {
    $("#worldbuilding-search").value = "";
    navigateWorldbuildingEntry(
      searchResult.dataset.worldbuildingSearchType,
      searchResult.dataset.worldbuildingSearchId
    );
    return;
  }
  const modeToggle = event.target.closest("[data-worldbuilding-toggle-mode]");
  if (modeToggle) {
    worldbuildingReadMode = !worldbuildingReadMode;
    renderWorldbuilding();
    return;
  }
  const wikiLink = event.target.closest("[data-worldbuilding-link-id]");
  if (wikiLink) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigateWorldbuildingEntry(wikiLink.dataset.worldbuildingLinkType, wikiLink.dataset.worldbuildingLinkId);
    return;
  }
  const createLink = event.target.closest("[data-worldbuilding-create-link]");
  if (createLink) {
    const sourceId = activeWorldbuildingEntry?.id;
    const parentSection = data.worldbuilding.customSections.find(
      section => section.id === sourceId || section.details.some(detail => detail.id === sourceId)
    );
    const sourcePage = data.worldbuilding.linkedPages?.find(page => page.id === sourceId);
    const page = {
      id: `worldbuilding-page-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title: createLink.dataset.worldbuildingCreateLink,
      content: "",
      aliases: [],
      parentSectionId: parentSection?.id || sourcePage?.parentSectionId || "",
    };
    if (!Array.isArray(data.worldbuilding.linkedPages)) data.worldbuilding.linkedPages = [];
    data.worldbuilding.linkedPages.push(page);
    save(700);
    navigateWorldbuildingEntry("linked", page.id, false);
    $(`[data-worldbuilding-linked-title="${page.id}"]`)?.focus();
    return;
  }
  const sectionLink = event.target.closest("[data-worldbuilding-select-section]");
  if (sectionLink) {
    navigateWorldbuildingEntry("section", sectionLink.dataset.worldbuildingSelectSection);
    return;
  }
  const detailLink = event.target.closest("[data-worldbuilding-select-detail]");
  if (detailLink) {
    navigateWorldbuildingEntry("detail", detailLink.dataset.detailId);
  }
});

$("#worldbuilding").addEventListener("input", event => {
  if (!data) return;
  const title = event.target.closest("[data-worldbuilding-section-title]");
  const content = event.target.closest("[data-worldbuilding-section-content]");
  const detailTitle = event.target.closest("[data-worldbuilding-detail-title]");
  const detailContent = event.target.closest("[data-worldbuilding-detail-content]");
  const detailAliases = event.target.closest("[data-worldbuilding-detail-aliases]");
  const linkedTitle = event.target.closest("[data-worldbuilding-linked-title]");
  const linkedContent = event.target.closest("[data-worldbuilding-linked-content]");
  if (title || content) {
    const sectionId = title?.dataset.worldbuildingSectionTitle || content?.dataset.worldbuildingSectionContent;
    const section = data.worldbuilding.customSections.find(item => item.id === sectionId);
    if (!section) return;
    if (title) section.title = title.value;
    if (content) {
      section.content = content.value;
      resizeWorldbuildingEditor(content);
    }
    queueWorldbuildingIndexRefresh(500);
    save(700);
    return;
  }
  if (detailTitle || detailContent || detailAliases) {
    const detailId =
      detailTitle?.dataset.worldbuildingDetailTitle ||
      detailContent?.dataset.worldbuildingDetailContent ||
      detailAliases?.dataset.worldbuildingDetailAliases;
    const detail = data.worldbuilding.customSections
      .flatMap(section => section.details)
      .find(item => item.id === detailId);
    if (!detail) return;
    if (detailTitle) detail.title = detailTitle.value;
    if (detailAliases) {
      const title = detail.title.trim().toLocaleLowerCase();
      detail.aliases = [
        ...new Set(
          detailAliases.value
            .split(/[,\n]/)
            .map(alias => alias.trim())
            .filter(alias => alias && alias.toLocaleLowerCase() !== title)
        ),
      ];
    }
    if (detailContent) {
      detail.content = detailContent.value;
      resizeWorldbuildingEditor(detailContent);
    }
  } else if (linkedTitle || linkedContent) {
    const pageId =
      linkedTitle?.dataset.worldbuildingLinkedTitle || linkedContent?.dataset.worldbuildingLinkedContent;
    const page = data.worldbuilding.linkedPages?.find(item => item.id === pageId);
    if (!page) return;
    if (linkedTitle) {
      const previousTitle = linkedTitle.dataset.originalTitle.trim();
      if (previousTitle && previousTitle !== linkedTitle.value.trim() && !page.aliases.includes(previousTitle))
        page.aliases.push(previousTitle);
      page.title = linkedTitle.value;
    }
    if (linkedContent) {
      page.content = linkedContent.value;
      resizeWorldbuildingEditor(linkedContent);
    }
  } else return;
  queueWorldbuildingIndexRefresh(500);
  save(700);
});

$("#worldbuilding-search").addEventListener("input", () => {
  clearTimeout(worldbuildingSearchTimer);
  worldbuildingSearchTimer = setTimeout(() => {
    worldbuildingSearchTimer = null;
    if (worldbuildingIndexTimer) {
      clearTimeout(worldbuildingIndexTimer);
      worldbuildingIndexTimer = null;
      renderWorldbuildingIndex();
    }
    applyWorldbuildingSearch();
  }, 100);
});

$("#add-worldbuilding-section").addEventListener("click", () => {
  if (!data) return;
  const section = {
    id: `worldbuilding-section-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: "",
    content: "",
    details: [],
  };
  data.worldbuilding.customSections.push(section);
  activeWorldbuildingEntry = { type: "section", id: section.id };
  worldbuildingReadMode = false;
  save();
  renderWorldbuilding();
  $(`[data-worldbuilding-section-title="${section.id}"]`)?.focus();
});

$("#worldbuilding-custom-list").addEventListener("click", event => {
  if (!data) return;
  if (event.target.closest("#worldbuilding-empty-add")) {
    $("#add-worldbuilding-section").click();
    return;
  }
  const addDetail = event.target.closest("[data-add-worldbuilding-detail]");
  if (addDetail) {
    const section = data.worldbuilding.customSections.find(
      item => item.id === addDetail.dataset.addWorldbuildingDetail
    );
    if (!section) return;
    const detail = {
      id: `worldbuilding-detail-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title: "",
      content: "",
    };
    section.details.push(detail);
    activeWorldbuildingEntry = { type: "detail", id: detail.id };
    worldbuildingReadMode = false;
    save();
    renderWorldbuilding();
    $(`[data-worldbuilding-detail-title="${detail.id}"]`)?.focus();
    return;
  }
  const deleteLinkedPage = event.target.closest("[data-delete-worldbuilding-linked-page]");
  if (deleteLinkedPage) {
    const page = data.worldbuilding.linkedPages?.find(
      item => item.id === deleteLinkedPage.dataset.deleteWorldbuildingLinkedPage
    );
    if (!page) return;
    requestDeleteConfirmation(
      `ลบบทความเชื่อมโยง “${page.title || "บทความที่ยังไม่มีชื่อ"}” หรือไม่? ลิงก์ที่อ้างถึงบทความนี้จะกลายเป็นลิงก์ที่ยังไม่มีปลายทาง`,
      () => {
        data.worldbuilding.linkedPages = data.worldbuilding.linkedPages.filter(item => item.id !== page.id);
        if (activeWorldbuildingEntry?.type === "linked" && activeWorldbuildingEntry.id === page.id) {
          const fallback =
            data.worldbuilding.customSections.find(section => section.id === page.parentSectionId) ||
            data.worldbuilding.customSections[0];
          activeWorldbuildingEntry = fallback ? { type: "section", id: fallback.id } : null;
        }
        save();
        renderWorldbuilding();
      },
      "ลบบทความเชื่อมโยง?",
      "ลบบทความ"
    );
    return;
  }
  const deleteDetail = event.target.closest("[data-delete-worldbuilding-detail]");
  if (deleteDetail) {
    const section = data.worldbuilding.customSections.find(
      item => item.id === deleteDetail.dataset.deleteWorldbuildingDetail
    );
    const detail = section?.details.find(item => item.id === deleteDetail.dataset.detailId);
    if (!section || !detail) return;
    requestDeleteConfirmation(
      `ลบบทความ “${detail.title || "บทความที่ยังไม่มีชื่อ"}” หรือไม่?`,
      () => {
        section.details = section.details.filter(item => item.id !== detail.id);
        if (activeWorldbuildingEntry?.type === "detail" && activeWorldbuildingEntry.id === detail.id)
          activeWorldbuildingEntry = { type: "section", id: section.id };
        save();
        renderWorldbuilding();
      },
      "ลบบทความนี้?",
      "ลบบทความ"
    );
    return;
  }
  const deleteSection = event.target.closest("[data-delete-worldbuilding-section]");
  if (deleteSection) {
    const section = data.worldbuilding.customSections.find(
      item => item.id === deleteSection.dataset.deleteWorldbuildingSection
    );
    if (!section) return;
    requestDeleteConfirmation(
      `ลบหมวด “${section.title || "หมวดที่ยังไม่มีชื่อ"}” และบทความทั้งหมดภายในหรือไม่?`,
      () => {
        data.worldbuilding.customSections = data.worldbuilding.customSections.filter(
          item => item.id !== section.id
        );
        if (
          activeWorldbuildingEntry?.id === section.id ||
          section.details.some(detail => detail.id === activeWorldbuildingEntry?.id)
        ) {
          const fallback = data.worldbuilding.customSections[0];
          activeWorldbuildingEntry = fallback ? { type: "section", id: fallback.id } : null;
        }
        save();
        renderWorldbuilding();
      },
      "ลบหมวดนี้?",
      "ลบหมวด"
    );
  }
});
