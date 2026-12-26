// Independent UI checks. Use real DOM controls and real browser IndexedDB on an isolated loopback origin.
window.posts = 0;
const failures = [];
window.recordFailure = reason => {
  failures.push(reason);
  document.querySelector("#failure").textContent = "FAIL\n" + failures.slice(0, 6).join("\n");
};
const results = document.querySelector("#results");
const log = msg => (results.textContent += msg + "\n");
if (location.hostname !== "127.0.0.1") throw new Error("Run the local browser test server first");
const frame = document.createElement("iframe");
frame.setAttribute("aria-hidden", "true");
if (new URLSearchParams(location.search).has("mobile")) {
  frame.style.width = "390px";
  frame.style.height = "844px";
}
frame.src = "/current/";
document.body.append(frame);
const w = frame.contentWindow;
const $ = s => w.document.querySelector(s);
const count = s => w.document.querySelectorAll(s).length;
const check = (ok, name) => {
  if (!ok) throw Error("Assertion failed: " + name);
};
const click = s => {
  const item = $(s);
  check(item && !item.disabled, "enabled " + s);
  item.click();
};
const input = (s, value) => {
  $(s).value = value;
  $(s).dispatchEvent(new w.Event("input", { bubbles: true }));
};
const submit = s => $(s).requestSubmit();
const delay = ms => new Promise(r => setTimeout(r, ms));
async function until(name, fn, timeout = 8000) {
  const start = Date.now();
  while (!fn()) {
    if (failures.length) throw Error("Runtime failure at " + name);
    if (Date.now() - start > timeout)
      throw Error(
        "Timeout " +
          name +
          "; auth=" +
          $("#auth-message")?.textContent +
          "; page=" +
          $(".page.active")?.id +
          "; status=" +
          $("#chapter-word-archive-status")?.textContent
      );
    await delay(40);
  }
}
const rainMode = mode => `#rain-modes button[data-rain-mode="${mode}"]`;
const selectedRain = mode => count('#rain-modes [aria-pressed="true"]') === 1 &&
  $(rainMode(mode))?.getAttribute("aria-pressed") === "true";
async function checkCanvasEffect(name) {
  const rain = name === "original";
  const canvas = rain ? "canvas.rain-field" : "canvas.star-field";
  const animated = rain ? canvas : "canvas.star-light";
  const field = ".theme-sky > " + canvas;
  const preview = ".theme-sample > " + canvas;
  const particles = selector => Number($(selector)?.dataset.count);
  const matched = total => total > 0 && particles(field) === total && particles(preview) === total &&
    $("#motion-count").value === (rain ? "ฝน " + total + " เม็ด" : "ดาว " + total + " ดวง");
  const painted = canvas => {
    const pixels = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i]) return true;
    return false;
  };
  await until(name + " count and preview", () => matched(particles(field)) && painted($(preview)));
  const total = particles(field);
  check(painted($(field)), name + " paints workspace");
  const moving = $(".theme-sky > " + animated);
  const snapshot = () => $(".theme-sample > " + animated)?.toDataURL();
  const initial = snapshot();
  await until(name + " moving preview", () => {
    const current = snapshot();
    return initial && current && current !== initial;
  });
  const original = $(field);
  input("#motion-speed", 75);
  input("#motion-size", 125);
  check($(field) === original && moving?.isConnected, name + " live adjustments preserve the sky");
  click("#motion-preview");
  await until(name + " release hidden preview", () => !count(".theme-sample canvas"));
  if (rain) check($("#rain-modes").clientWidth > 0, "rain controls in workspace view");
  input("#motion-frequency", 200);
  await until(name + " double particle count", () => particles(field) === total * 2);
  click("#motion-preview");
  await until(name + " restore preview", () => matched(total * 2) && painted($(preview)));
  click("#motion-reset");
  await until(name + " reset", () => matched(total));
  if (rain) {
    check(selectedRain("steady"), "steady rain by default");
    for (const mode of ["drizzle", "heavy"]) {
      click(rainMode(mode));
      await until(mode + " density in both views", () => {
        const n = particles(field);
        return selectedRain(mode) && matched(n) && (mode === "drizzle" ? n < total : n > total);
      });
      check($("#motion-frequency").value === "100", "rain mode preserves the amount slider");
    }
    click("#motion-reset");
    await until("restore steady rain and density", () => selectedRain("steady") && matched(total));
  }
  click("#appearance-motion");
  check(!count(".theme-fx canvas"), name + " release canvases when motion stops");
  if (rain) check(count("#rain-modes button:disabled") === 4, "disable all rain modes with motion off");
  click("#appearance-motion");
  await until(name + " restart", () => matched(total));
}
function once(button, items) {
  const before = count(items);
  click(button);
  check(count(items) === before + 1, "one increment for " + button);
}
async function active(id) {
  await until("page " + id, () => $(".page.active")?.id === id && !$("#" + id)?.hasAttribute("aria-busy"));
  check(count(".page.active") === 1, "one active page");
  check(!$(".page.active .project-data-load-error"), "no load error");
}
async function page(id) {
  click('#project-nav [data-page="' + id + '"]');
  await active(id);
  const nav = $("#project-nav");
  if (nav.scrollWidth > nav.clientWidth) {
    await until("show active tool " + id, () => {
      const tab = nav.querySelector("button.active").getBoundingClientRect();
      const strip = nav.getBoundingClientRect();
      return tab.left >= strip.left - 1 && tab.right <= strip.right + 1;
    });
  }
  if (id === "assistant") await until("history ready", () => !$("#assistant-page-form button").disabled);
}
const castRow = "#cast-rows [data-pick-character]";
const profileField = key => `#character-record-list [data-character-field="${key}"]`;
const profileData = {
  name: "วายุ",
  role: "นักเดินทาง",
  sex: "ชาย",
  details: "เดินตามแผนที่เก่า\nมองหาทางเข้าถ้ำ",
  "custom-value": "เข็มทิศ\nสมุดปกสีน้ำเงิน",
};
function checkSavedProfile() {
  for (const [key, value] of Object.entries(profileData)) {
    check($(profileField(key))?.value === value, "saved character " + key);
  }
}
async function checkCharacterEditor() {
  for (const key of ["role", "sex", "details"]) {
    const field = $(profileField(key));
    field.focus();
    input(profileField(key), profileData[key]);
    check(w.document.activeElement === field, "editing character keeps focus in " + key);
  }
  click("#cast-new-field");
  input("#new-character-field-name", "ของติดตัว");
  submit("#character-field-form");
  input(profileField("custom-value"), profileData["custom-value"]);
  checkSavedProfile();

  click("#add-character-record");
  input("#character-name", "ธารา");
  input("#character-role", "ผู้นำทาง");
  input("#character-group", "ชาวบ้าน");
  check(count(castRow) === 1, "new character is a draft until submitted");
  submit("#character-form");
  check(!$("#character-dialog").open && count(castRow) === 2, "one added character");
  check(count("#character-record-list [data-character-record]") === 1, "one active character profile");
  check($(profileField("name")).value === "ธารา" && !$(profileField("details")).value, "new profile selected");

  const mobile = w.innerWidth <= 900;
  if (mobile && $("#cast-browse").getAttribute("aria-expanded") !== "true") click("#cast-browse");
  check($("#cast-search").getClientRects().length, "visible character search");
  const visible = () => [...w.document.querySelectorAll(castRow)].filter(row => row.getClientRects().length);
  for (const query of ["วายุ", "นักเดินทาง", "แผนที่เก่า"]) {
    input("#cast-search", query);
    await until("filter characters by " + query, () =>
      visible().length === 1 && visible()[0].textContent.includes(profileData.name)
    );
    input("#cast-search", "");
    await until("restore character list", () => visible().length === 2);
  }
  if (mobile) click("#cast-browse");
  click("#cast-gallery-toggle");
  const cards = [...w.document.querySelectorAll("#cast-gallery [data-pick-character]")];
  check(cards.length === 2 && cards.every(card => card.getClientRects().length), "two visible character cards");
  cards.find(card => card.textContent.includes(profileData.name)).click();
  check($(profileField("name")).getClientRects().length, "gallery returns to character editor");
  checkSavedProfile();
  check($("#character-info").scrollWidth <= $("#character-info").clientWidth + 1, "character profile fits viewport");
  log("OK character edits, multiline field, explicit creation, search and gallery selection");
}
const graphNode = "#character-board [data-character]";
const graphEdge = "#graph-lines [data-edge-group]";
const relation = { label: "ร่วมเดินทาง", details: "ธาราพาวายุไปตามเส้นทางในแผนที่จนถึงปากถ้ำ" };
function beginRelationship() {
  click("#connect-characters");
  $(graphNode).click();
  w.document.querySelectorAll(graphNode)[1].click();
  check($("#edge-dialog").open && /วายุ\s*→\s*ธารา/.test($("#edge-direction").value), "source and target in order");
}
async function checkSavedRelationship() {
  await until("one directed relationship", () => count(graphEdge) === 1 && $("#edge-arrow"));
  click("#diagram-list-toggle");
  const row = "#diagram-list [data-edit-edge]";
  check(count(row) === 1 && $(row).getClientRects().length, "one visible relationship in list");
  for (const value of Object.values(relation)) {
    check($("#diagram-list").textContent.includes(value), "list shows " + value);
  }
  click(row);
  check($("#edge-dialog").open, "open relationship from list");
  check($("#edge-label").value === relation.label && $("#edge-details").value === relation.details, "saved relationship");
  click("#cancel-edge-dialog");
  click("#diagram-graph-toggle");
}
async function checkCharacterGraph() {
  await page("characters");
  check(count(graphNode) === 2 && !count(graphEdge), "both characters available before linking");
  click("#add-character");
  await until("existing group option", () => $("#character-group-options-custom-options [data-option-index='1']"));
  click("#character-group-options-custom-trigger");
  check($("#character-group-options-custom-trigger .ui-arrow-icon"), "standard group arrow");
  click("#character-group-options-custom-options [data-option-index='1']");
  check($("#character-group").value === "ชาวบ้าน", "reuse group name");
  input("#character-group", "กลุ่มใหม่");
  check($("#character-group").value === "กลุ่มใหม่", "manual group name");
  click("#close-dialog");
  beginRelationship();
  input("#edge-label", "ฉบับร่าง");
  click("#cancel-edge-dialog");
  check(!$("#edge-dialog").open && !count(graphEdge), "cancelling a new link leaves no relationship");
  beginRelationship();
  check(!$("#edge-label").value, "cancelled label cleared");
  input("#edge-label", relation.label);
  input("#edge-details", relation.details);
  submit("#edge-form");
  check(!$("#edge-dialog").open, "relationship submitted");
  check($("#graph-lines .graph-edge-flow")?.getAttribute("d") === $("#graph-lines .graph-edge").getAttribute("d"), "flow follows path");
  await until("group options", () => $("#group-filter-custom-options [data-option-index='1']"));
  click("#group-filter-custom-trigger");
  click("#group-filter-custom-options [data-option-index='1']");
  check(count(graphNode) === 2 && count(graphNode + ".outside-group") === 1, "other groups fade in place");
  check(count(graphEdge + ".outside-group") === 1, "cross-group link stays on the board");
  click("#group-legend [aria-pressed=true]");
  check(!count("#graph-world .outside-group"), "restore all groups");
  await checkSavedRelationship();
  check($("#characters").scrollWidth <= $("#characters").clientWidth + 1, "character graph fits viewport");
  click(graphNode);
  click("#diagram-person [data-view-profile]");
  await active("character-info");
  checkSavedProfile();
  log("OK character graph draft, directed relationship, list and profile navigation");
}
const episodeField = key => `#treatment-list [data-treatment-episode-key="${key}"]`;
const episodeRow = "#treatment-outline .treatment-episode";
function openOutline() {
  if (w.innerWidth <= 900 && $("#treatment-browse").getAttribute("aria-expanded") !== "true") {
    click("#treatment-browse");
  }
  check($("#treatment-search").getClientRects().length, "episode search is visible");
}
async function checkTreatmentEditor() {
  openOutline();
  input("#treatment-search", "ตอนหนึ่ง");
  once("#add-treatment-episode", episodeRow);
  check(!$("#treatment-search").value, "adding an episode clears the filter");
  check(count(episodeRow) === 2, "no repeated listeners");
  for (const key of ["title", "details", "notes"]) check(count(episodeField(key)) === 1, "one active " + key);
  check($(episodeField("details")).getClientRects().length, "episode editor is visible");
  const title = $(episodeField("title"));
  title.focus();
  input(episodeField("title"), "ตอนสอง");
  check(w.document.activeElement === title, "typing keeps focus in the title");
  for (const direction of [-1, 1]) {
    click("#treatment-more");
    click(`[data-move-treatment-episode][data-direction="${direction}"]`);
    const rows = w.document.querySelectorAll(episodeRow);
    check(rows[direction === -1 ? 0 : 1].getAttribute("aria-current") === "true", "outline selection moved");
    check($(episodeField("title")).value === "ตอนสอง", "selected episode follows reorder");
  }
  openOutline();
  const visibleRows = () => [...w.document.querySelectorAll(episodeRow)].filter(row => row.getClientRects().length);
  for (const query of ["ตอนหนึ่ง", "ประตูหิน", "เบาะแส"]) {
    input("#treatment-search", query);
    await until("search by " + query, () => {
      const rows = visibleRows();
      return rows.length === 1 && rows[0].textContent.includes("ตอนหนึ่ง");
    });
    input("#treatment-search", "");
    await until("all episodes", () => visibleRows().length === 2);
  }
  click(episodeRow);
  if (w.innerWidth <= 900) check(!$("#treatment-search").getClientRects().length, "mobile outline closes");
  check($(episodeField("details")).value === "เปิดประตูหิน", "switch back to the first episode");
  click("#treatment-read");
  check(count(".treatment-reading-entry") === 2, "read both episodes");
  check($(".treatment-reading-entry").textContent.includes("เปิดประตูหิน"), "read the first episode");
  click("#treatment-write");
  check($(episodeField("title")).value === "ตอนหนึ่ง", "return to the selected episode");
  check($("#treatment").scrollWidth <= $("#treatment").clientWidth + 1, "treatment fits the viewport");
  log("OK episode outline, search, reorder, single editor and continuous reading");
}
const timelinePoint = "#timeline-rail [data-pick-event]";
const eventField = key => `#timeline-list .timeline-item [data-event-key="${key}"]`;
const firstEvent = {
  title: "เดินทางผ่านป่า",
  date: "วันที่สอง",
  era: "ฤดูฝน",
  when: "ตอนเช้า",
  cast: "วายุ",
  details: "วายุพบรอยเท้าประหลาดที่ลำธารด้านหน้าประตูหิน\nเมื่อฝนหยุดตก รอยเท้าเหล่านั้นก็หายไปจนหมด",
  notes: "เฉลยเรื่องรอยเท้าในตอนถัดไป",
};
async function checkTimelineEditor() {
  once("#add-event", timelinePoint);
  check(count(timelinePoint) === 2 && count("#timeline-list .timeline-item") === 1, "two events, one editor");
  input(eventField("title"), "ข้ามสะพาน");
  for (const direction of [-1, 1]) {
    click("#timeline-event-more");
    click(`[data-move-event][data-direction="${direction}"]`);
    const points = w.document.querySelectorAll(timelinePoint);
    check(points[direction === -1 ? 0 : 1].textContent.includes("ข้ามสะพาน"), "rail follows event order");
    check($(eventField("title")).value === "ข้ามสะพาน", "reordering keeps the same event selected");
  }
  await until("era options after reordering", () => $("#timeline-eras-custom-options button"));
  click("#timeline-eras-custom-trigger");
  click("#timeline-eras-custom-options button");
  check($(eventField("era")).value === firstEvent.era, "era menu updates the active event");
  input(eventField("era"), "");
  if (w.innerWidth <= 900 && $("#timeline-browse").getAttribute("aria-expanded") !== "true") {
    click("#timeline-browse");
  }
  check($("#timeline-search").getClientRects().length, "timeline search is visible");
  const visible = () => [...w.document.querySelectorAll(timelinePoint)].filter(row => row.getClientRects().length);
  input("#timeline-search", "เดินทาง");
  await until("filter timeline", () => visible().length === 1 && visible()[0].textContent.includes(firstEvent.title));
  input("#timeline-search", "");
  await until("clear timeline search", () => visible().length === 2);
  if (w.innerWidth <= 900) click("#timeline-browse");
  click("#timeline-overview-toggle");
  check(count("#timeline-summary [data-summary-event-index]") === 2, "overview shows both events");
  click('#timeline-summary [data-summary-event-index="0"]');
  for (const [key, value] of Object.entries(firstEvent)) {
    check($(eventField(key)).value === value, "overview returns to the first event with its " + key);
  }
  check($("#timeline").scrollWidth <= $("#timeline").clientWidth + 1, "timeline fits the viewport");
  log("OK timeline search, reorder, overview and selected event");
}
function fixtureDocx(body = "<w:p><w:r><w:t>บททดสอบ</w:t></w:r></w:p>") {
  const enc = new TextEncoder();
  const path = enc.encode("word/document.xml");
  const data = enc.encode(
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' + body + '</w:body></w:document>'
  );
  let crc = -1;
  for (const byte of data) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  crc = (crc ^ -1) >>> 0;
  const local = 30 + path.length + data.length,
    central = 46 + path.length;
  const bytes = new Uint8Array(local + central + 22),
    v = new DataView(bytes.buffer);
  const word = (at, x) => v.setUint16(at, x, true),
    dword = (at, x) => v.setUint32(at, x, true);
  dword(0, 0x04034b50);
  word(4, 20);
  dword(14, crc);
  dword(18, data.length);
  dword(22, data.length);
  word(26, path.length);
  bytes.set(path, 30);
  bytes.set(data, 30 + path.length);
  dword(local, 0x02014b50);
  word(local + 4, 20);
  word(local + 6, 20);
  dword(local + 16, crc);
  dword(local + 20, data.length);
  dword(local + 24, data.length);
  word(local + 28, path.length);
  bytes.set(path, local + 46);
  dword(local + central, 0x06054b50);
  word(local + central + 8, 1);
  word(local + central + 10, 1);
  dword(local + central + 12, central);
  dword(local + central + 16, local);
  return new w.File([bytes], "fixture.docx", {
    type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
}
async function run() {
  log(`Checking ${frame.offsetWidth}px with synthetic Firebase, Drive, chat, Word and local IndexedDB`);
  await until(
    "login",
    () =>
      $("#auth-gate")?.hidden &&
      $("#novel-grid")?.getAttribute("aria-busy") === "false" &&
      $("#account-name")?.textContent === "demo@example.invalid"
  );
  await active("library");
  check(count(".calendar-day") === 42, "calendar size");
  check($("#resume-novel").hidden && $("#shelf-search").disabled, "empty bookshelf");
  check(!$("#library .desk-hero").inert && !$("#library .shelf-tools").inert, "library ready");
  check(count(".backup-tools button") === 1, "one transfer button on the shelf");
  click("#ai-open");
  check($("#ai-dialog").open && !$("#ai-menu").hidden, "choose scope before picking a book");
  check(count("#ai-menu button") === 3 && $("#ai-menu #import-workspace") && $("#ai-menu #export-workspace"),
    "backup and restore available on an empty shelf");
  click("#ai-single");
  check($("#ai-menu").hidden && !$("#ai-body").hidden && $("#ai-export").hidden, "empty individual view");
  click("#ai-back");
  check(!$("#ai-menu").hidden && $("#ai-body").hidden && !$("#ai-status").textContent, "return to transfer menu");
  const wrongFile = new w.DataTransfer();
  wrongFile.items.add(new w.File([JSON.stringify({ format: "fable-novel-exchange", version: 1 })], "novel.json"));
  $("#import-workspace-file").files = wrongFile.files;
  $("#import-workspace-file").dispatchEvent(new w.Event("change"));
  await until("wrong backup type", () => $("#ai-status.is-error")?.textContent.includes("เฉพาะเรื่อง"));
  check(count(".novel-card") === 0, "wrong file cannot change shelf");
  click("#ai-close");
  log("OK single transfer menu and file type guard");
  const month = $("#calendar-month-label").textContent;
  click("#calendar-next");
  check($("#calendar-month-label").textContent !== month, "calendar next");
  click("#calendar-prev");
  check($("#calendar-month-label").textContent === month, "calendar prev");
  const adjacent = $(".calendar-day.outside").dataset.calendarDate;
  click(".calendar-day.outside span");
  check($(".calendar-day.selected:not(.outside)")?.dataset.calendarDate === adjacent, "select adjacent month");
  click("#calendar-today");
  check($(".calendar-day.selected[aria-current=date]"), "current journal date");
  click("#appearance-open");
  check($("#appearance-dialog").open, "appearance dialog");
  check(!count('[name="appearance-mode"]') && $('#appearance-dark[role="switch"]'), "single dark mode switch");
  if ($("#appearance-dark").checked) click("#appearance-dark");
  const nativeTone = name => ["original","midnight","ink"].includes(name) ? "dark" : "light";
  click("#music-section");
  check($("#theme-settings").hidden && !$("#music-settings").hidden, "music section replaces theme controls");
  check($("#music-title").textContent === "แดดอุ่นในลมหนาว" && $("#music-quick").hidden,
    "bamboo soundtrack without autoplay");
  click("#music-mute");
  check($("#music-volume").value === "0", "mute the soundtrack");
  click("#music-mute");
  check($("#music-volume").value === "30", "restore the volume");
  click("#theme-section");
  check($("#music-settings").hidden && !$("#theme-settings").hidden, "return to themes");
  const themeEffects = {
    original: [], midnight: [], amber: ["sea-breeze", "sea-glint"],
    paper: [], ink: ["firefly"], sakura: [],
    bamboo: ["sun-dust"],
  };
  const motion = !w.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const root = w.document.documentElement;
  const matchesScheme = (node, tone) => {
    const tokens = w.getComputedStyle(node).colorScheme.split(" ");
    return tokens.includes("only") && tokens.includes(tone);
  };
  const rows = [...w.document.querySelectorAll(".theme-option")];
  check(rows.length === 7 && rows.every((row, i) => {
    const rect = row.getBoundingClientRect();
    return rect.width > 2 * rect.height && (!i || rect.top >= rows[i - 1].getBoundingClientRect().bottom);
  }), "seven horizontal rows");
  check(count("#project-nav button .nav-icon svg") === count("#project-nav button[data-page]"), "illustrated tool navigation");
  const themedPens = new Set();
  for (const [name, animations] of Object.entries(themeEffects)) {
    click(`.theme-option input[value="${name}"]`);
    check((w.document.documentElement.dataset.theme || "original") === name, "apply " + name);
    await until("theme illustration " + name, () => $("#theme-scene")?.getAttribute("href") === "#scene-" + name);
    check($(".music-sleeve use").getAttribute("href") === "#scene-bamboo" &&
      $("#music-settings").dataset.state === "idle", "keep bamboo soundtrack without playback");
    check(["face", "mark"].every(id => $("#theme-" + id)?.getAttribute("href") === "#" + id + "-" + name),
      name + " updates tool headings and icons");
    check(!$(".theme-option svg, .theme-option .theme-fx, .weather-sketch"), "no cartoon or decorative backgrounds");
    check(count(".theme-colors") === rows.length, "palette for each theme");
    themedPens.add($("#desk-pen").getAttribute("d"));
    const desk = $("#library .desk-hero");
    check(!desk.querySelector(".theme-weather,.desk-art"), name + " keeps the library header still");
    check(w.getComputedStyle(desk).backgroundImage === "none" &&
      w.getComputedStyle(desk, "::before").backgroundImage === "none", name + " plain library header");
    check(w.getComputedStyle($(".desk-bookmark"), "::before").maskImage.includes(
      name === "bamboo" ? "reed.svg" : "marks.svg"), name + " library bookmark");
    const story = $("#overview .story-hero");
    check(!story.querySelector(".theme-weather") && w.getComputedStyle(story).backgroundImage === "none"
      && w.getComputedStyle(story, "::before").backgroundImage === "none", name + " minimal story header");
    const backgrounds = new Set();
    if (motion) {
      await until(name + " native effect before toggling dark mode", () =>
        $(".theme-sky")?.dataset.effect === name && $(".theme-sample")?.dataset.effect === name &&
        $(".theme-sky > :is(i,canvas)"));
      check(($("#rain-modes").clientWidth > 0) === (name === "original"), name + " scopes rain controls");
    }
    for (const dark of [false, true]) {
      if ($("#appearance-dark").checked !== dark) click("#appearance-dark");
      const mode = dark ? "dark" : nativeTone(name);
      check(matchesScheme(root, mode), name + " " + mode);
      check(root.hasAttribute("data-alternate") === dark, "dark override is opt-in");
      check(w.document.querySelector('meta[name="color-scheme"]').content ===
        (mode === "light" ? "only light" : "dark"), "explicit browser scheme");
      const background = w.getComputedStyle(root).getPropertyValue("--bg").trim();
      backgrounds.add(background);
      check(w.getComputedStyle($(".theme-option:has(:checked)")).getPropertyValue("--bg").trim() === background,
        "selected swatch matches workspace");
      check(w.document.querySelector('meta[name="theme-color"]').content === background, "theme toolbar");
      check(rows.every(row => matchesScheme(row, dark ? "dark" : nativeTone(row.dataset.skin))), "match preview colors");
      check((root.dataset.theme || "original") === name, "mode preserves theme");
      if (motion) {
        const sky = w.getComputedStyle($(".theme-sky"));
        const sample = w.getComputedStyle($(".theme-sample"));
        check(sky.opacity === sample.opacity && Number(sky.opacity) > 0,
          name + " preview and workspace use the same opacity");
        const stage = w.getComputedStyle($("#motion-sample"));
        if (name === "paper" || name === "midnight" || name === "original") {
          const main = w.getComputedStyle($(".app > .main"));
          const plain = style => style.backgroundImage.split(",").every(layer => layer.trim() === "none");
          check(stage.backgroundColor === main.backgroundColor && plain(stage) && plain(main),
            name + " uses the same plain color in both views");
        }
        if (name === "paper") {
          const flake = $(".theme-sky .fx-snow");
          const paint = w.getComputedStyle(flake);
          check(paint.filter === "none" && paint.color === w.getComputedStyle($(".theme-sample .fx-snow")).color,
            "snow uses the same light without outlines or shadows");
          if (!dark) {
            const rgb = color => color.match(/\d+/g).slice(0, 3).map(Number);
            const separation = rgb(paint.color).map((v, i) => v - rgb(stage.backgroundColor)[i]);
            check(Math.min(...separation) >= 35 && Number(sky.opacity) >= .9, "white snow is distinct in daylight");
          }
        }
      }
      const shade = () => w.getComputedStyle(root).backgroundColor;
      const normal = shade();
      input("#appearance-brightness", 0);
      const dim = shade();
      input("#appearance-brightness", 100);
      check(new Set([normal, dim, shade()]).size === 3, name + " tunable surfaces");
      click("#brightness-reset");
      check(shade() === normal && $("#appearance-brightness").value === "50", name + " reset brightness");
    }
    check(backgrounds.size === 2, name + " distinct native and dark backgrounds");
    click("#appearance-dark");
    check(matchesScheme(root, nativeTone(name)), "switch off restores native " + name);
    if (motion) {
      if (name === "midnight" || name === "original") {
        await checkCanvasEffect(name);
        continue;
      }
      await until(name + " background", () => $(`.theme-sky[data-effect="${name}"] i`));
      await until(name + " matching workspace preview", () =>
        $("#motion-sample .theme-fx")?.dataset.effect === name &&
        count("#motion-sample i") === count(".theme-sky i"));
      check($("#motion-count").value.match(/\d+/g).reduce((n, v) => n + Number(v), 0) === count(".theme-sky i"),
        name + " shows actual particle count");
      const running = new Set($(".theme-sky").getAnimations({ subtree: true }).map(animation => animation.animationName));
      for (const animation of animations) check(running.has(animation), name + " plays " + animation);
      if (name === "sakura") {
        for (const kind of ["petal", "cherry"]) {
          const blade = $(".theme-sky .fx-" + kind + " canvas");
          check(blade, "sakura includes " + kind);
          const initial = blade.parentElement.style.transform;
          await until(kind + " in flight", () => blade.parentElement.style.transform !== initial);
        }
      }
    }
  }
  check(themedPens.size === rows.length, "distinct shortcut icons for each theme");
  click('.theme-option input[value="original"]');
  if (motion) {
    await until("rain preview", () => $("#motion-sample .rain-field"));
    click('.theme-option input[value="bamboo"]');
    await until("workspace bamboo", () => $(".theme-sky .fx-leaf"));
    const leaf = $(".theme-sky .fx-leaf");
    const initial = leaf.style.transform;
    await until("bamboo in flight", () => leaf.style.transform && leaf.style.transform !== initial);
    check(leaf.querySelector("canvas") && leaf.style.transform !== leaf.nextElementSibling.style.transform, "independent bamboo blades");
    const firstSize = parseFloat(w.getComputedStyle(leaf).width);
    input("#motion-size", 150);
    check(parseFloat(w.getComputedStyle(leaf).width) > firstSize, "scale bamboo blades");
    input("#motion-speed", 65);
    check($(".theme-sky .fx-dust").getAnimations()[0].playbackRate === .65, "scale bamboo dust");
    const snow = ".theme-sky .fx-snow";
    click('.theme-option input[value="paper"]');
    await until("workspace snow", () => $(snow));
    check($("#motion-speed").value === "100", "snow speed independent of bamboo");
    check(!leaf.isConnected, "release bamboo layer on theme switch");
    click('.theme-option input[value="bamboo"]');
    await until("restore bamboo speed", () => $("#motion-speed").value === "65");
    click("#motion-reset");
    click('.theme-option input[value="paper"]');
    await until("return to snow", () => $(snow));
    const flakes = count(snow);
    const sample = "#motion-sample .fx-snow";
    await until("exact snow preview", () => count(sample) === flakes);
    const sampleCount = count(sample);
    const near = $(snow + '[data-form="soft"]');
    const daylight = w.getComputedStyle(near).color;
    click("#appearance-dark");
    check($(snow + '[data-form="soft"]') === near && w.getComputedStyle(near).color !== daylight,
      "night changes the light without restarting snowfall");
    click("#appearance-dark");
    check(w.getComputedStyle(near).color === daylight, "restore daylight on the same flake");
    const far = $(snow + '[data-form="fine"]');
    const focus = $(snow + '[data-form="crystal"]');
    const middle = $(snow + '[data-form="tuft"]');
    check(near && far && (focus || middle), "mixed snow covers three distances");
    check((!focus || w.getComputedStyle(focus, "::before").maskImage.includes("snow-crystal.svg")) &&
      [near, far].every(node => w.getComputedStyle(node).backgroundImage.includes("radial-gradient")),
      "soft foreground, fine background and detailed middle crystals");
    check(parseFloat(w.getComputedStyle(near).width) > 2 * parseFloat(w.getComputedStyle(far).width), "snow depth");
    const pose = near.style.transform;
    await until("project snow into both views", () => near.style.transform && near.style.transform !== pose &&
      near.style.transform === $(sample + '[data-form="soft"]').style.transform);
    const width = () => parseFloat(w.getComputedStyle($(snow)).width);
    const normalWidth = width();
    click("#motion-preview");
    check($("#appearance-dialog").classList.contains("preview-workspace"), "show real workspace");
    check(!$("#music-settings").getClientRects().length && !$("#motion-sample").getClientRects().length,
      "workspace tuning hides music and sample");
    input("#motion-size", 150);
    input("#motion-speed", 75);
    input("#motion-frequency", 200);
    await until("workspace frequency", () => count(snow) === flakes * 2);
    check(Math.abs(width() - normalWidth * 1.5) < .05, "workspace size");
    input("#motion-randomness", 60);
    const previousSnow = $(snow);
    await until("snow reseeded", () => $(snow) !== previousSnow && $(snow).style.transform);
    check($("#motion-speed").value === "75", "workspace speed after frequency change");
    click("#motion-preview");
    await until("restore preview after workspace tuning", () => count(sample) > sampleCount);
    check(count(sample) === count(snow) && $("#motion-count").value === "เกล็ดหิมะ " + flakes * 2, "preview matches at 200%");
    check(parseFloat(w.getComputedStyle($(sample)).width) < width(), "scale preview without shrinking the workspace");
    click('.theme-option input[value="original"]');
    await until("independent rain size", () => $("#motion-size").value === "100");
    click(rainMode("auto"));
    input("#motion-size", 120);
    const savedRain = JSON.parse(w.localStorage.getItem("fable.appearance.motion.original"));
    check(savedRain.rainMode === "auto" && savedRain.size === 120, "persist auto rain alongside sliders");
    click('.theme-option input[value="paper"]');
    await until("restore snow settings", () => $("#motion-size").value === "150");
    check($("#motion-randomness").value === "60", "restore randomness");
    click("#motion-reset");
    await until("reset snow", () => count(snow) === flakes && $("#motion-speed").value === "100");
    click('.theme-option input[value="original"]');
    await until("preserve other settings", () => $("#motion-size").value === "120");
    check(selectedRain("auto"), "keep auto rain after resetting snow");
    click("#motion-reset");
    check(selectedRain("steady"), "reset auto rain to steady");
    click("#appearance-motion");
    check(!count(".theme-fx > *") && !count(".theme-burst"), "stop theme effects");
    check($("#motion-size").disabled, "disable background controls when motion is off");
    click("#appearance-motion");
    await until("resume theme effects", () => $("#motion-sample .rain-field"));
  }
  $("#appearance-dialog").close();
  await until("release hidden preview", () => !count("#motion-sample .theme-fx > *"));
  log("OK login, library, calendar, appearance");
  click("#create-novel");
  input("#new-novel-title", "นิยายจำลอง");
  submit("#novel-form");
  await active("overview");
  check($("#title").value === "นิยายจำลอง", "new novel title");
  const target = Number(new URLSearchParams(location.search).get("word"));
  if (target) {
    const { benchmarkWord } = await import("/word-speed.js");
    await benchmarkWord({ w, $, target, check, log, page, fixtureDocx, click, until, delay });
    if (!failures.length) log("PASS · no runtime errors");
    return;
  }
  input("#tagline", "คำโปรยจำลอง");
  once("#add-checklist-item", "[data-checklist-row]");
  check($("#tagline-count").textContent === `${$("#tagline").value.length} / 300`, "tagline counter");
  check($("#progress-percent").textContent === "0%", "new checklist progress");
  check($("#current-progress").textContent.includes("รายการที่ยังไม่มีชื่อ"), "untitled task is pending");
  input("[data-checklist-title]", "จบองก์แรก");
  click("[data-checklist-done]");
  check($("#progress-percent").textContent === "100%" && !$(".checklist-row.is-current"), "finished checklist");
  click("[data-checklist-done]");
  check($("#current-progress").textContent.includes("จบองก์แรก"), "resume unfinished checklist");
  input("#genre", "แฟนตาซี · ดราม่า");
  check($("#story-genre").textContent === $("#genre").value, "live story genre");
  log("OK novel creation, overview, checklist");
  const loaded = path => w.performance.getEntriesByType("resource").some(entry => entry.name.endsWith(path));
  for (const name of ["characters", "story", "word/index", "legacy-chapters"]) {
    check(!loaded("/features/" + name + ".js"), "defer " + name);
  }
  log("OK character graph, story, Word and legacy editor absent at startup");
  await page("characters");
  click("#add-character");
  input("#character-name", "ตัวละครฉบับร่าง");
  click("#close-dialog");
  check(!count(graphNode), "closing the new character dialog discards the draft");
  click("#add-character");
  input("#character-name", "วายุ");
  submit("#character-form");
  check(!$("#character-dialog").open && count(graphNode) === 1, "one character saved from graph");
  await page("character-info");
  check(
    count("[data-character-record]") === 1 && $('[data-character-field="name"]').value === "วายุ",
    "character details"
  );
  log("OK character graph and record");
  await checkCharacterEditor();
  await checkCharacterGraph();
  await page("worldbuilding");
  click("#add-worldbuilding-section");
  input("[data-worldbuilding-section-title]", "แดนจำลอง");
  check($("#worldbuilding-entry-count").textContent.startsWith("1 "), "one section");
  log("OK worldbuilding");
  await page("treatment");
  check(!$("#treatment-empty").hidden, "start with a blank treatment");
  once("#treatment-start", ".treatment-episode");
  input(episodeField("title"), "ตอนหนึ่ง");
  input(episodeField("details"), "เปิดประตูหิน");
  if (!$("#treatment-notes").open) click("#treatment-notes summary");
  input(episodeField("notes"), "เก็บเบาะแสไว้เฉลย");
  await page("timeline");
  once("#add-event", timelinePoint);
  for (const [key, value] of Object.entries(firstEvent)) input(eventField(key), value);
  await page("treatment");
  click("#episode-links-toggle");
  input("#event-query", "เดินทาง");
  click("#event-options button");
  const linkedDetails = $("#treatment-list .episode-linked-summary[open] .episode-linked-details");
  check(linkedDetails?.textContent.includes(firstEvent.details), "full timeline details appear without opening link controls");
  click("#episode-links-toggle");
  check($("[data-open-link]").textContent.includes("เดินทาง"), "linked event label");
  click("[data-open-link]");
  await active("timeline");
  check(count(timelinePoint) === 1 && $(eventField("details")).value === firstEvent.details, "open original event");
  await page("treatment");
  click("#episode-links-toggle");
  click("[data-unlink]");
  click("#cancel-delete-confirm");
  click("[data-unlink]");
  click("#accept-delete-confirm");
  check(!$("#treatment-list .episode-linked-summary") && $(episodeField("timeSpan")), "unlink restores manual time");
  log("OK treatment and timeline link, jump, cancel and unlink");
  await page("vocabulary");
  input("#spelling-correct-word", "อนุญาต");
  input("#spelling-meaning", "ยินยอม");
  submit("#spelling-dictionary-form");
  check($("#spelling-dictionary-list").textContent.includes("อนุญาต"), "vocabulary");
  click("[data-edit-spelling-entry]");
  check($("#spelling-meaning").value === "ยินยอม", "load meaning for editing");
  input("#spelling-meaning", "ยินยอมให้ทำได้\nใช้ในคำสั่งของสภา");
  submit("#spelling-dictionary-form");
  click("#add-words");
  input("#spelling-batch", "อนุญาต\nเมืองอรุณ | นครหลวง\nแสงจันทร์\nเมืองอรุณ");
  submit("#spelling-batch-form");
  check(count(".lex-word") === 3, "batch words omit duplicates");
  click('[data-initial="ม"]');
  check(count(".lex-word") === 1 && $(".lex-word strong").textContent === "เมืองอรุณ", "Thai headings");
  input("#spelling-search", "ไม่พบ");
  click("#vocabulary [data-clear]");
  check(count(".lex-word") === 3, "clear spelling filters");
  await page("phrases");
  click("#add-phrase-category");
  input("#phrase-category-name", "อารมณ์");
  submit("#phrase-category-form");
  click("#add-phrase-entry");
  input("#phrase-entry-text", "ใจเต้นแรง");
  input("#phrase-entry-tags", "หัวใจ, ตื่นเต้น, หัวใจ");
  submit("#phrase-entry-form");
  await until("phrase", () => $("[data-phrase-entry]")?.value === "ใจเต้นแรง");
  check(count(".lex-tag") === 2, "unique tags");
  click("#add-phrase-entry");
  input("#phrase-entry-tags", "เสียใจ เศร้าใจ ไม่มีความสุข หัว");
  click("#phrase-tag-options button");
  check($("#phrase-entry-tags").value.trim() === "เสียใจ เศร้าใจ ไม่มีความสุข หัวใจ", "complete only the last tag");
  input("#phrase-entry-tags", "หัวใจ ตื่น");
  for (const key of ["ArrowDown", "Enter"]) {
    $("#phrase-entry-tags").dispatchEvent(new w.KeyboardEvent("keydown", { key, cancelable: true }));
  }
  check($("#phrase-entry-tags").value.trim() === "หัวใจ ตื่นเต้น", "keyboard tag selection");
  click("#cancel-phrase-entry-dialog");
  click('[data-tag="หัวใจ"]');
  check($("#phrase-search").value === "#หัวใจ" && count(".lex-phrase") === 1, "exact tag");
  click("#clear-phrase-search");
  input("[data-phrase-entry]", "ใจเต้นแรงขึ้น");
  click("#add-phrase-category");
  input("#phrase-category-name", "ความรู้สึก");
  submit("#phrase-category-form");
  input("#phrase-search", "แรงขึ้น");
  await until("cross-category phrase search", () => count(".lex-phrase") === 1);
  click(".lex-phrase [data-edit-phrase]");
  check($("#phrase-entry-text").value === "ใจเต้นแรงขึ้น", "inline edits in dialog");
  $("#phrase-destination").selectedIndex = 1;
  submit("#phrase-entry-form");
  check($("#phrase-results-title").textContent === "ความรู้สึก" && count(".lex-phrase") === 1, "move phrase");
  log("OK vocabulary search, batch additions, phrase tags, inline edits and category moves");
  await page("assistant");
  input("#assistant-page-input", "สวัสดี");
  submit("#assistant-page-form");
  await until("chat response", () => $("#assistant-page-messages").textContent.includes("คำตอบจำลอง"));
  check(window.posts === 1, "one POST per chat submission");
  if (w.innerWidth <= 900) click("#advisor-history-toggle");
  click("#assistant-chat-history [data-assistant-chat-menu]");
  click("#advisor-actions button:nth-child(2)");
  check($('#assistant-chat-history svg[aria-label="ปักหมุดแล้ว"]'), "pin from history");
  if (w.innerWidth <= 900) click("#advisor-back");
  log("OK chat, one request");
  for (const id of ["chapters", "chapters", "overview", "chapters", "overview"]) {
    click('#project-nav [data-page="' + id + '"]');
  }
  await active("overview");
  await until("background editor import", () => loaded("/features/word/index.js"));
  // Join the same module load in the iframe, even if it has already finished.
  await new Promise((resolve, reject) => {
    const script = w.document.createElement("script");
    script.type = "module";
    script.src = "scripts/features/word/index.js";
    script.onload = resolve;
    script.onerror = () => reject(new Error("Word module failed to load"));
    w.document.head.append(script);
  });
  check($(".page.active").id === "overview" && !$("#chapters").hasAttribute("aria-busy"), "navigation completed");
  check(!$("#chapter-word-archive-list").textContent.includes("ยังไม่มีไฟล์"), "stale Word render skipped");
  log("OK rapid chapter and overview switches without stale rendering");
  await page("chapters");
  await until("empty Word archive", () => $("#chapter-word-archive-list").textContent.includes("ยังไม่มีไฟล์"));
  const transfer = new w.DataTransfer();
  transfer.items.add(fixtureDocx());
  $("#chapter-word-file").files = transfer.files;
  $("#chapter-word-file").dispatchEvent(new w.Event("change", { bubbles: true }));
  await until("local Word archive", () => $("[data-open-chapter-word-file]"));
  check(count("[data-open-chapter-word-file]") === 1, "one Word archive item");
  click("[data-open-chapter-word-file]");
  await until("Word preview", () => $(".chapter-word-preview-pages")?.textContent.includes("บททดสอบ"));
  click("#chapter-word-preview-edit");
  check($(".chapter-word-preview-pages").isContentEditable, "Word edit mode");
  click("#chapter-word-preview-cancel");
  log("OK Word upload to temporary IndexedDB, preview, edit and cancel");
  await until("cancel Word preview", () => !$(".chapter-word-preview-pages")?.isContentEditable);
  click("#chapter-word-preview-edit");
  const editWord = text => {
    const run = $(".chapter-word-edit-run");
    const options = { bubbles: true, inputType: "insertText", data: text };
    run.dispatchEvent(new w.InputEvent("beforeinput", options));
    run.textContent = text;
    run.dispatchEvent(new w.InputEvent("input", options));
  };
  editWord("บททดสอบ A");
  click("#chapter-word-preview-save");
  // Type again before the DOCX and IndexedDB promises settle.
  editWord("บททดสอบ AB");
  check($("#chapter-word-preview-save").disabled, "no duplicate Word save");
  await until("second Word edit ready to save", () => !$("#chapter-word-preview-save").disabled);
  check($(".chapter-word-edit-run").textContent === "บททดสอบ AB", "later typing retained");
  const shortcut = key => $(".chapter-word-edit-run").dispatchEvent(
    new w.KeyboardEvent("keydown", { bubbles: true, cancelable: true, ctrlKey: true, key })
  );
  shortcut("z");
  check($(".chapter-word-edit-run").textContent === "บททดสอบ A", "undo only the text typed after save");
  shortcut("y");
  check($(".chapter-word-edit-run").textContent === "บททดสอบ AB", "redo latest edits");
  click("#chapter-word-preview-save");
  await until("latest Word save", () => !$(".chapter-word-preview-pages").isContentEditable);
  check($(".chapter-word-preview-pages").textContent.includes("บททดสอบ AB"), "second Word save");
  await until("rename available", () => $("[data-rename-chapter-word-file]"));
  click("[data-rename-chapter-word-file]");
  await until("rename Word", () => $("#chapter-word-rename-dialog").open);
  input("#chapter-word-rename-input", "ต้นฉบับ");
  submit("#chapter-word-rename-form");
  await until("renamed local Word file", () => $("[data-open-chapter-word-file]")?.textContent === "ต้นฉบับ.docx");
  check($(".chapter-word-file-meta").textContent.includes("อยู่ในเครื่องนี้"), "file still pending");
  log("OK typing during Word save, undo, redo, save again and rename while offline");
  await page("maps");
  await until(
    "map editor",
    () => $("#cartographer-frame").contentDocument?.querySelector("canvas") && $("#map-opening").hidden,
    18000
  );
  const atlas = $("#cartographer-frame").contentDocument;
  click("#appearance-open");
  if (!$("#appearance-dark").checked) click("#appearance-dark");
  click('[name="appearance-theme"][value="bamboo"]');
  await until("map receives theme and dark mode", () =>
    atlas.getElementById("theme-face")?.getAttribute("href") === "#face-bamboo" &&
    atlas.documentElement.dataset.theme === "bamboo" && matchesScheme(atlas.documentElement, "dark"));
  input("#appearance-brightness", 15);
  await until("map receives dimmer setting", () => atlas.documentElement.dataset.brightness === "15");
  click("#appearance-dark");
  await until("map receives light mode", () => matchesScheme(atlas.documentElement, "light"));
  check($("#appearance-brightness").value === "50", "light has separate brightness");
  if (!$("#appearance-dark").checked) click("#appearance-dark");
  check($("#appearance-brightness").value === "15", "restore dark brightness");
  click("#brightness-reset");
  click('[name="appearance-theme"][value="original"]');
  $("#appearance-dialog").close();
  const title = atlas.getElementById("title");
  title.value = "ดินแดนทดสอบ";
  title.dispatchEvent(new w.Event("change"));
  atlas.getElementById("undo").click();
  check(title.value !== "ดินแดนทดสอบ", "map undo");
  atlas.getElementById("redo").click();
  check(title.value === "ดินแดนทดสอบ", "map redo");
  const mapControl = id => atlas.getElementById(id);
  await until("map switcher follows redo", () => mapControl("worlds-custom-trigger").textContent.includes(title.value));
  mapControl("add-pin").click();
  check(!mapControl("drawing").hidden && atlas.querySelectorAll("#palette button").length === 12, "map pin palette");
  atlas.querySelector('[data-mode="biome"]').click();
  check(atlas.querySelector("#controls input[type=range]") && atlas.querySelector(".brush-grid canvas"), "map brush choices");
  mapControl("done").click();
  check(!mapControl("directory").hidden, "map place list");
  mapControl("labels").click();
  check(mapControl("labels").getAttribute("aria-pressed") === "false", "map labels toggle");
  mapControl("labels").click();
  mapControl("toggle-panel").click();
  check(mapControl("panel").hidden, "map panel collapse");
  mapControl("toggle-panel").click();
  log("OK map iframe, edit, undo, redo, place list, labels, drawing tools and panel");
  await page("overview");
  click('#overview [data-goto="treatment"]');
  await active("treatment");
  await checkTreatmentEditor();
  await page("timeline");
  await checkTimelineEditor();
  click("#library-link");
  await active("library");
  check(count("[data-open-novel]") === 1, "one library item");
  check(!$("#cartographer-frame").hasAttribute("src"), "closed map released");
  await until("check-ins loaded", () => !$("#checkin-notes").disabled);
  check($("#resume-novel strong").textContent === $("#title").value, "recent book");
  input("#shelf-search", " ดราม่า ");
  check(!$(".novel-card").hidden, "find a book by genre");
  input("#shelf-search", "ไม่พบข้อมูล");
  check($(".novel-card").hidden && !$("#shelf-no-match").hidden, "empty search results");
  click("#clear-search");
  check(!$(".novel-card").hidden && $("#shelf-no-match").hidden, "clear the filter");
  click(".novel-options summary");
  click("[data-edit-cover]");
  check($("#cover-dialog").open && count("#cover-presets input") === 6, "shelf cover picker");
  click('#cover-presets input[value="sprig"]');
  click("#apply-cover");
  check($(".novel-card .book-jacket").style.getPropertyValue("--jacket") === "4", "apply preset to shelf");
  click("#resume-novel");
  await active("overview");
  check($("#story-cover").style.getPropertyValue("--jacket") === "4", "matching story preset");
  click("#edit-story-cover");
  click('#cover-presets input[value="moon"]');
  click("#cancel-cover");
  check($("#story-cover").style.getPropertyValue("--jacket") === "4", "cancel cover change");
  click("#edit-story-cover");
  const sample = w.document.createElement("canvas");
  sample.width = 160;
  sample.height = 90;
  const context = sample.getContext("2d");
  context.fillStyle = "#228866";
  context.fillRect(0, 0, 80, 90);
  const image = await new Promise(resolve => sample.toBlob(resolve));
  const photos = new w.DataTransfer();
  photos.items.add(new w.File([image], "cover.png", { type: "image/png" }));
  $("#cover-file").files = photos.files;
  $("#cover-file").dispatchEvent(new w.Event("change", { bubbles: true }));
  await until("cover ready", () => !$("#cover-crop").hidden && !$("#apply-cover").disabled);
  input("#cover-zoom", "1.5");
  click('#cover-presets input[value="tide"]');
  check($("#cover-crop").hidden && !$("#restore-crop").hidden, "compare with preset");
  click("#restore-crop");
  check(!$("#cover-crop").hidden && $("#cover-zoom").value === "1.5", "previous crop retained");
  click("#apply-cover");
  await until("uploaded cover", () => $("#story-cover img")?.naturalWidth === 600);
  const savedPhoto = $("#story-cover img").src;
  check($("#story-cover img").naturalHeight === 840 && savedPhoto.startsWith("data:image/jpeg"), "portrait crop");
  log("OK cover picker, presets, cancel, upload and crop");
  check($("#tagline").value === "คำโปรยจำลอง", "rehydrated overview");
  click("#library-link");
  await active("library");
  await until("check-ins loaded again", () => !$("#checkin-notes").disabled);
  click("#journal-link");
  check($(".calendar-day.today.selected"), "open today's writing log");
  check($("#clear-checkin").hidden, "no delete action for empty day");
  input("#checkin-words", "123");
  check(!$("#clear-checkin").hidden && $(".calendar-day.selected.has-entry"), "entry marker and delete action");
  check($("#journal-total").textContent.includes("123 คำ"), "live count for selected month");
  click("#calendar-prev");
  check($("#journal-total").textContent.includes("0 คำ"), "separate months");
  click("#calendar-today");
  input("#checkin-notes", "ตรวจร่างหลังกลับคลัง");
  const notesSaved = () => $("#checkin-save-status").textContent === "บันทึกในเครื่องแล้ว";
  await until("local check-in", notesSaved);
  log("OK repeated navigation, one change per action, return to library and reopen");
  click("#signout-button");
  await until("sign out", () => !$("#auth-gate").hidden && !$("#google-signin").disabled);
  check($("#resume-novel").hidden && $("#resume-novel strong").textContent === "", "recent book cleared on sign out");
  const savedTags = w.seedCombinedTags();
  click("#google-signin");
  await until(
    "mock sign in",
    () =>
      $("#auth-gate").hidden &&
      count("[data-open-novel]") === 1 &&
      $("#novel-grid").getAttribute("aria-busy") === "false"
  );
  click("[data-open-novel]");
  await active("overview");
  check($("#tagline").value === "คำโปรยจำลอง", "cloud overview");
  await until("cover read from simulated cloud", () => $("#story-cover img")?.src === savedPhoto);
  await page("phrases");
  check(count(".lex-tag") === 3, "split saved V3 tags before rendering");
  click('[data-tag="เศร้าใจ"]');
  check($("#phrase-search").value === "#เศร้าใจ" && count(".lex-phrase") === 1, "repaired tag filters exactly");
  click("#clear-phrase-search");
  click("#add-phrase-entry");
  input("#phrase-entry-tags", "ไม่มี");
  check($("#phrase-tag-options button")?.textContent === "ไม่มีความสุข", "repaired tag in suggestions");
  click("#cancel-phrase-entry-dialog");
  await page("vocabulary");
  input("#spelling-search", "คำสั่งของสภา");
  check(count(".lex-word") === 1 && $(".lex-word strong").textContent === "อนุญาต", "search meaning after sync");
  check($(".lex-meaning").textContent === "ยินยอมให้ทำได้\nใช้ในคำสั่งของสภา", "multiline meaning restored");
  input("#spelling-search", "นครหลวง");
  check($(".lex-word strong")?.textContent === "เมืองอรุณ", "imported meaning restored");
  log("OK vocabulary definitions persisted after simulated sign-in");
  await page("maps");
  await until("map restored", () => $("#cartographer-frame").contentDocument?.getElementById("title")?.value === "ดินแดนทดสอบ", 18000);
  log("OK restored map title after sync");
  click("#library-link");
  await active("library");
  await until("restored check-in", () => $("#checkin-notes").value === "ตรวจร่างหลังกลับคลัง" && !$("#checkin-notes").disabled);
  click("#clear-checkin");
  click("#accept-delete-confirm");
  await until("local check-in deletion", notesSaved);
  click("[data-open-novel]");
  await active("overview");
  await page("treatment");
  check(count(".treatment-episode") === 2, "cloud treatment");
  openOutline();
  click(episodeRow);
  check($(episodeField("title")).value === "ตอนหนึ่ง", "cloud episode order");
  check($(episodeField("notes")).value === "เก็บเบาะแสไว้เฉลย", "cloud episode notes");
  await page("character-info");
  check($('[data-character-field="name"]').value === "วายุ", "cloud character");
  check(count(castRow) === 2, "character list restored after sign-in");
  checkSavedProfile();
  await page("characters");
  await checkSavedRelationship();
  log("OK character relationship restored after sign-in");
  await page("chapters");
  await until("Word local cache", () => $("[data-open-chapter-word-file]"));
  check($("[data-open-chapter-word-file]").textContent === "ต้นฉบับ.docx", "local name persisted");
  click("[data-open-chapter-word-file]");
  await until("reopen edited DOCX", () => $(".chapter-word-preview-pages")?.textContent.includes("บททดสอบ AB"));
  log("OK sign out, commit to simulated database, return and read persisted data");
  await page("assistant");
  const latest = () =>
    [...w.document.querySelectorAll("#assistant-page-messages .assistant-message.assistant")].at(-1);
  const idle = () => $("#assistant [data-assistant-stop]").hidden;
  const sendMessage = text => {
    input("#assistant-page-input", text);
    submit("#assistant-page-form");
  };
  const before = window.posts;
  sendMessage("ทดสอบตอบต่อ");
  await until("automatic continuation", () => idle() && latest()?.textContent === "ตัวเอกออกเดินทางเพื่อตามหาน้องสาว");
  check(window.posts === before + 2, "one continuation request");
  log("OK token limit automatically continues in a single bubble without duplicate text");
  sendMessage("ทดสอบหยุด");
  await until("partial response", () => latest()?.textContent === "ตัวเอกออกเดินทาง");
  click("#assistant [data-assistant-stop]");
  await until("resume available", () => idle() && $("#assistant-page-messages .advisor-resume"));
  check(window.posts === before + 3, "stop does not auto-retry");
  click("#signout-button");
  await until("sign out with paused answer", () => !$("#auth-gate").hidden && !$("#google-signin").disabled);
  check(savedTags().join("|") === "เสียใจ|เศร้าใจ|ไม่มีความสุข", "repaired tags persisted without editing");
  log("OK combined V3 tags repaired, filtered, suggested and synced");
  click("#google-signin");
  await until(
    "restore conversation",
    () =>
      $("#auth-gate").hidden &&
      count("[data-open-novel]") === 1 &&
      $("#novel-grid").getAttribute("aria-busy") === "false"
  );
  await until("restored calendar", () => !$("#checkin-notes").disabled);
  check($("#checkin-notes").value === "", "check-in deletion persisted");
  log("OK check-ins survive release, rehydrate, sign-out, reopen and deletion");
  click("[data-open-novel]");
  await active("overview");
  click("#assistant-launcher");
  await until("load widget history", () => $("#assistant-widget-history-list [data-assistant-chat-open]"));
  click("#assistant-widget-history-list [data-assistant-chat-open]");
  await until("widget resume control", () => $("#assistant-widget-messages .advisor-resume"));
  click("#assistant-widget-messages .advisor-resume");
  const widgetLatest = () => [...w.document.querySelectorAll("#assistant-widget-messages .assistant-message.assistant")].at(-1);
  await until("widget resume", () => idle() && widgetLatest()?.textContent === "ตัวเอกออกเดินทางเพื่อตามหาน้องสาว");
  check(!$(".advisor-resume") && window.posts === before + 4, "manual continuation completed once");
  click("#assistant-close");
  log("OK stop, sign out, restore paused answer, resume from widget and clear incomplete status");
  await page("timeline");
  input(eventField("details"), "เหตุการณ์สำคัญ ".repeat(5200));
  await page("assistant");
  sendMessage("ทดสอบสรุปยาว");
  await until("summary synthesis", () => idle() && latest()?.textContent === "สรุปจากทุกส่วนแล้ว");
  check(window.posts >= before + 7, "summary includes multiple requests");
  check(!$("#assistant-page-messages").textContent.includes("หมายเหตุส่วน"), "no intermediate notes in transcript");
  log("OK large timeline split into parts with a single synthesized reply");
  await page("timeline");
  input(eventField("details"), firstEvent.details);
  await page("assistant");
  const switchAccount = async email => {
    const db = w.switchTestAccount(email);
    await until("new account", () =>
      $("#account-name").textContent === email && $("#novel-grid").getAttribute("aria-busy") === "false"
    );
    for (const selector of ["#assistant-page-input", "#assistant-widget-input", "#assistant-chat-search"]) {
      check(!$(selector).value, "cleared " + selector);
    }
    check(!$(".assistant-message") && !$("#chapter-editor").textContent, "old conversation and editor cleared");
    click("[data-open-novel]");
    await active("overview");
    await page("chapters");
    await until("account-specific Word archive", () => $("#chapter-word-archive-list").textContent.includes("ยังไม่มีไฟล์"));
    check(!count("[data-open-chapter-word-file]"), "same novel ID does not expose previous owner's Word file");
    await page("assistant");
    check(idle() && !$(".assistant-message"), "new account can chat without old history");
    return db;
  };
  sendMessage("late A");
  await until("pending answer A", () => w.heldReplies?.["late A"]);
  input("#assistant-widget-input", "unsent A");
  input("#assistant-chat-search", "query A");
  const accountB = await switchAccount("b@example.invalid");
  sendMessage("hold B");
  await until("pending answer B", () => w.heldReplies?.["hold B"]);
  w.heldReplies["late A"]();
  await delay(75);
  check(!idle() && !$("#assistant").textContent.includes("late A"), "late A cannot unlock or write B");
  w.heldReplies["hold B"]();
  await until("new answer B", () => idle() && latest()?.textContent === "answer hold B");
  const savedB = await w.captureLocalSave();
  for (const text of [savedB.draft, savedB.pending]) {
    check(text.includes("answer hold B") && !text.includes("late A"), "only B in local draft and upload queue");
  }
  sendMessage("ทดสอบหยุด");
  await until("account B streaming", () => latest()?.textContent === "ตัวเอกออกเดินทาง");
  const accountC = await switchAccount("c@example.invalid");
  sendMessage("hello C");
  await until("new answer C", () => idle() && latest()?.textContent === "คำตอบจำลอง");
  const savedC = await w.captureLocalSave();
  for (const text of [savedC.draft, savedC.pending]) {
    check(text.includes("hello C") && !/late A|hold B|ทดสอบหยุด|ตัวเอกออกเดินทาง/.test(text), "only C in draft and queue");
  }
  click("#signout-button");
  await until("flush C", () => !$("#auth-gate").hidden && !$("#google-signin").disabled);
  check(!JSON.stringify(accountB).includes("late A"), "no old reply in B");
  const written = JSON.stringify(accountC);
  check(written.includes("hello C") && !/late A|hold B|ทดสอบหยุด|ตัวเอกออกเดินทาง/.test(written), "only C persisted");
  log("OK account switches before and during a stream isolate replies, drafts, controls and cloud writes");
  await delay(300);
  if (!failures.length) log("PASS · no runtime errors");
}
run().catch(e => recordFailure(e.stack || String(e)));
