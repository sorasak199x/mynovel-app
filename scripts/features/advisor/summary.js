// Keep room for history, continuation, and JSON escaping under the API's byte limit.
// The original source is reconstructed on resume, never copied into chat storage.
const PART_SIZE = 60_000;
const encoder = new TextEncoder();

export function splitSource(source) {
  const limit = PART_SIZE;
  const parts = [];
  let start = 0;
  while (source.length - start > limit) {
    let end = start + limit;
    const preferred = start + Math.floor(limit * 0.7);
    const region = source.slice(preferred, end);
    // Keep the title and body of a chapter, episode or article together where possible.
    const records = region.matchAll(
      /\n(?=ตอนทรีตเมนต์ |เหตุการณ์ \d+|ตอนที่ \d+|บทความสารานุกรม |หมวดสารานุกรม |บทความเชื่อมโยง |ไทม์ไลน์: |ตัวละคร: )/gu
    );
    let boundary = -1;
    for (const record of records) boundary = record.index;
    if (boundary < 0) boundary = region.lastIndexOf("\n\n");
    if (boundary < 0) boundary = region.lastIndexOf("\n");
    if (boundary < 0) boundary = region.lastIndexOf(" ");
    if (boundary >= 0) end = preferred + boundary + 1;
    // A single very long paragraph may have no break opportunities.
    if (/[\uDC00-\uDFFF]/.test(source[end])) end--;
    while (end > start + 2 && /\p{Mark}/u.test(source[end])) end--;
    parts.push(source.slice(start, end));
    start = end;
  }
  if (start < source.length) parts.push(source.slice(start));
  return parts;
}

function needsSummary(memories) {
  const length = memories.longTermMemory.length + memories.storyMemory.length;
  if (length > 200_000) return true;
  if (length <= PART_SIZE) return false;
  if (/สรุป|รวบยอด|ประมวล|ย่อเรื่อง|summari[sz]|summary|recap|synopsis/i.test(memories.conversationMemory.currentTask))
    return true;
  return encoder.encode(JSON.stringify(memories)).length > 780_000;
}

async function fingerprint(source) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(source));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

function combineNotes(notes) {
  return notes.map((text, index) => `[ส่วนที่ ${index + 1} จาก ${notes.length}]\n${text}`).join("\n\n");
}

// A checkpoint contains only generated notes and the partly written current step.
// Steps are sequential, so the number of complete notes is the next source index.
export async function runSummary({ memories, reply, generate, checkpoint, guard }) {
  const job = reply.pending;
  const source = [memories.longTermMemory, memories.storyMemory].join("\n\n");
  const key = await fingerprint(source);
  guard();
  if (job.sourceKey && job.sourceKey !== key && reply.content) {
    throw Object.assign(new Error("ข้อมูลนิยายเปลี่ยนไป กรุณาเริ่มสรุปใหม่เพื่อใช้ข้อมูลล่าสุด"), { changed: true });
  }
  if (job.sourceKey !== key) {
    Object.assign(job, {
      sourceKey: key,
      kind: needsSummary(memories) ? "extract" : "answer",
      notes: [],
      partial: "",
      input: "",
    });
  }

  const withSource = text => ({
    longTermMemory: "",
    storyMemory: text,
    conversationMemory: memories.conversationMemory,
  });

  while (job.kind === "extract" || job.kind === "reduce") {
    const input = job.kind === "extract" ? source : job.input;
    const parts = splitSource(input);
    for (let i = job.notes.length; i < parts.length; i++) {
      guard();
      await generate({ kind: job.kind, part: i + 1, parts: parts.length }, withSource(parts[i]), job, "partial");
      guard();
      job.notes.push(job.partial.trim());
      job.partial = "";
      checkpoint();
    }
    const notes = combineNotes(job.notes);
    if (notes.length > PART_SIZE && notes.length >= 0.95 * input.length) {
      // Do not spin forever if a model echoes entire inputs instead of condensing them.
      job.notes = [];
      throw new Error("AI ยังย่อข้อมูลรอบนี้ไม่ได้ กดทำต่อเพื่อลองสรุปรอบนี้อีกครั้ง");
    }
    job.kind = notes.length > PART_SIZE ? "reduce" : "synthesize";
    job.input = notes;
    job.notes = [];
    checkpoint();
  }

  guard();
  const finalInput = job.kind === "synthesize" ? withSource(job.input) : memories;
  await generate({ kind: job.kind, part: 1, parts: 1 }, finalInput, reply, "content");
  guard();
}
