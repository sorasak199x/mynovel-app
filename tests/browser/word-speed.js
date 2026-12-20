// Browser-only benchmark. Measure synchronous input work, not time to next paint.
export async function benchmarkWord({ w, $, target, check, log, page, fixtureDocx, click, until, delay }) {
  check([32, 100, 500].includes(target), "word should be 32, 100 or 500");
  await page("chapters");
  await until("archive ready", () => $("#chapter-word-archive-list").textContent.includes("ยังไม่มีไฟล์"));
  const sentence = "เมื่อดวงอาทิตย์ลับขอบฟ้า แสงสีทองบนสันเขาค่อย ๆ จางไป เด็กหญิงยืนอยู่หน้าประตูไม้เก่า เธอเห็นแสงไฟส่องลอดผ่านช่องหน้าต่าง จึงตัดสินใจเคาะประตูเบา ๆ สามครั้ง";
  // Increase paragraph spacing for the highest page-count case to bound memory on small devices.
  const spacing = target === 500 ? '<w:pPr><w:spacing w:after="3600"/></w:pPr>' : "";
  const paragraphs = target === 32 ? 500 : target === 100 ? 1600 : 2000;
  const lines = Array.from({ length: paragraphs }, (_, i) => target === 100 ? i + " " + sentence : sentence);
  const body = lines.map(line => "<w:p>" + spacing + "<w:r><w:t>" + line + "</w:t></w:r></w:p>").join("");
  const original = lines.join("");
  const transfer = new w.DataTransfer();
  transfer.items.add(fixtureDocx(body));
  $("#chapter-word-file").files = transfer.files;
  $("#chapter-word-file").dispatchEvent(new w.Event("change", { bubbles: true }));
  await until("local document", () => $("[data-open-chapter-word-file]"));
  log("Opening " + paragraphs + " paragraphs, " + original.length + " UTF-16 units");
  const begin = performance.now();
  click("[data-open-chapter-word-file]");
  await until("document rendered", () => $(".chapter-word-preview-pages"), 120000);
  const root = $(".chapter-word-preview-pages");
  const pages = root.childElementCount;
  log(pages + " pages, open to preview " + Math.round(performance.now() - begin) + " ms");
  check(pages > 1 && root.textContent === original, "all paragraphs rendered in order");
  click("#chapter-word-preview-edit");
  const selection = w.getSelection();
  const undo = span => span.dispatchEvent(new w.KeyboardEvent("keydown", {
    key: "z", ctrlKey: true, bubbles: true, cancelable: true
  }));
  function edit(tail) {
    const page = tail ? root.lastElementChild : root.firstElementChild;
    const spans = [...page.querySelectorAll(".chapter-word-edit-run")];
    const span = (tail ? spans.reverse() : spans).find(s => s.firstChild?.nodeType === 3 && s.firstChild.length > 4);
    check(span, "editable Thai text");
    const node = span.firstChild;
    selection.collapse(node, 2);
    const opts = { bubbles: true, inputType: "deleteContentBackward", data: null };
    const start = performance.now();
    root.dispatchEvent(new w.InputEvent("beforeinput", { ...opts, cancelable: true }));
    node.deleteData(1, 1);
    selection.collapse(node, 1);
    root.dispatchEvent(new w.InputEvent("input", opts));
    const ms = performance.now() - start;
    check(selection.isCollapsed && span.contains(selection.anchorNode), "caret in changed run");
    check(root.textContent.length === original.length - 1, "exactly one unit deleted");
    undo(span);
    check(root.textContent === original, "undo retained Thai text and order");
    return ms;
  }
  await delay(60);
  const front = [], back = [];
  for (let i = 0; i < 5; i++) {
    front.push(edit(false));
    await delay(40);
    back.push(edit(true));
    await delay(40);
  }
  const median = list => list.sort((a,b) => a-b)[2].toFixed(1);
  log("5 samples each, median deletion ms first " + median(front) + " last " + median(back));
  check(root.childElementCount === pages && root.textContent === original, "pages stable after undo");
  if (target !== 32 || !w.waitForWordLayout || w.innerWidth < 601) return;
  const runs = () => [...root.querySelectorAll("[data-docx-run-id]")].map(el => el.dataset.docxRunId).join(",");
  const before = runs();
  const span = root.querySelector(".chapter-word-edit-run");
  selection.collapse(span.firstChild, 2);
  const opts = { bubbles: true, inputType: "insertText" };
  span.dispatchEvent(new w.InputEvent("beforeinput", opts));
  for (let i = 0; i < 12; i++) {
    const br = w.document.createElement("br");
    br.dataset.docxLineBreak = "";
    span.append(br);
  }
  span.dispatchEvent(new w.InputEvent("input", opts));
  await w.waitForWordLayout();
  check(runs() === before, "all runs still in order");
  for (const sheet of root.children) {
    const style = w.getComputedStyle(sheet);
    const bottom = sheet.getBoundingClientRect().bottom - parseFloat(style.paddingBottom) - parseFloat(style.borderBottomWidth);
    check(sheet.lastElementChild.getBoundingClientRect().bottom <= bottom + 1, "no page overflow after expanding");
  }
  undo(span);
  await w.waitForWordLayout();
  check(root.textContent === original && runs() === before && root.childElementCount === pages, "undo cascade");
  log("OK multi-page reflow, boundaries, run order and undo");
}
