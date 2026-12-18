import assert from "node:assert/strict";
import test from "node:test";
import { onRequestPost } from "../functions/api/chat.js";
import { normalizeAssistantChatState } from "../scripts/data/chat-models.js";
import { continuationText, runAdvisorResponse } from "../scripts/features/advisor/response.js";
import { splitSource } from "../scripts/features/advisor/summary.js";

const model = "gemini-3.8-flash";
function stream(text, finishReason) {
  const data = { candidates: [{ content: { parts: [{ text }] }, finishReason }] };
  return new Response("data: " + JSON.stringify(data) + "\n\n", {
    headers: { "Content-Type": "text/event-stream" },
  });
}

function job(source = "เรื่องทดสอบ") {
  const controller = new AbortController();
  const visible = [],
    progress = [];
  const options = {
    signal: controller.signal,
    memories: {
      longTermMemory: "โลก",
      storyMemory: source,
      conversationMemory: { currentTask: "สรุปทั้งหมด", history: [] },
    },
    reply: { role: "assistant", content: "", pending: { model } },
    checkpoint() {},
    isCurrent: () => true,
    onStatus: text => progress.push(text),
    onText: text => visible.push(text),
    pause: async () => {},
  };
  return { controller, visible, progress, options, run: request => runAdvisorResponse({ ...options, request }) };
}

test("many token limits produce one continuous answer, preserving the original question and last words", async () => {
  const { visible, progress, options, run } = job();
  let calls = 0;
  const start = "แรก" + "ก".repeat(40_000);
  let expected = "";
  await run(body => {
    assert.equal(body.message, options.memories.conversationMemory.currentTask);
    assert.equal(body.stage.kind, "answer");
    const i = ++calls;
    assert(i <= 13);
    const overlap = i === 1 ? "" : " [ส่วน " + (i - 1) + "]";
    if (i !== 1) {
      assert(body.continuation.length <= 32_000);
      assert(body.continuation.startsWith("แรก"));
      assert(body.continuation.endsWith(overlap));
    }
    const fresh = (i === 1 ? start : "") + " [ส่วน " + i + "]";
    expected += fresh;
    return stream(overlap + fresh, i === 13 ? "STOP" : "MAX_TOKENS");
  });
  assert.equal(visible.join(""), expected);
  assert.equal(options.reply.content, expected);
  assert.equal(options.reply.pending, undefined);
  assert.equal(calls, 13);
  assert(progress.at(-1).includes("ต่ออัตโนมัติ"));
  assert.equal(continuationText("🌿".repeat(25_000)).isWellFormed(), true);
});

test("large sources go through the real API validator; no raw chunk or final note is silently dropped", async t => {
  const source = Array.from({ length: 720 }, (_, i) => "ไทย".repeat(600) + "ท้าย" + i + "\n").join("");
  const { options, visible, run } = job(source);
  const received = [],
    reduced = [];
  let final = "";
  const url = "https://fixture.invalid";
  let next;
  t.mock.method(globalThis, "fetch", async (target, init) => {
    const prompt = JSON.parse(init.body).system_instruction.parts[0].text;
    assert(prompt.includes(next.memories.storyMemory));
    const { kind, part } = next.stage;
    if (kind === "extract") {
      received.push(next.memories.storyMemory);
      return stream("บันทึก-" + part + " " + "จ".repeat(4300), "STOP");
    }
    if (kind === "reduce") {
      reduced.push(next.memories.storyMemory);
      return stream("รวมกลุ่ม-" + part + " ", "STOP");
    }
    assert.equal(kind, "synthesize");
    final = next.memories.storyMemory;
    return stream("คำตอบสุดท้าย", "STOP");
  });
  await run(async body => {
    next = body;
    const r = await onRequestPost({
      env: { GEMINI_API_KEY: "fake" },
      request: new Request(url + "/api/chat", {
        method: "POST",
        headers: { Origin: url, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    });
    assert.equal(r.status, 200);
    return r;
  });
  assert.equal(received.join(""), "โลก\n\n" + source);
  assert(received.length > 20);
  assert(reduced.length >= 2);
  for (let i = 1; i <= received.length; i++) assert(reduced.join("").includes("บันทึก-" + i + " "));
  for (let i = 1; i <= reduced.length; i++) assert(final.includes("รวมกลุ่ม-" + i));
  assert.deepEqual(visible, ["คำตอบสุดท้าย"]);
  assert.equal(options.reply.pending, undefined);
  const tricky = "ก".repeat(59_999) + "🌊" + "นิยาย".repeat(35_000);
  assert(splitSource(tricky).every(x => x.isWellFormed() && x.length <= 60_000));
  assert.equal(splitSource(tricky).join(""), tricky);
});

test("interrupted summary resumes the unfinished part after serialization without repeating completed work", async () => {
  const source = "ข".repeat(130_000);
  const first = job(source);
  await assert.rejects(
    first.run(({ stage, continuation }) => {
      if (stage.part === 1) return stream("สรุปแรก", "STOP");
      if (!continuation) return stream("สรุปที่สอง");
      throw Object.assign(new Error("offline"), { retryable: true });
    }),
    /offline/
  );
  assert.equal(first.options.reply.content, "");
  const state = normalizeAssistantChatState(JSON.parse(JSON.stringify([first.options.reply])));
  const second = job(source);
  second.options.reply = state.chats[0].messages[0];
  const stages = [];
  await second.run(({ stage, continuation, memories }) => {
    stages.push([stage.kind, stage.part]);
    if (stage.kind === "synthesize") {
      assert.match(memories.storyMemory, /สรุปแรก[\s\S]*สรุปที่สองจบ[\s\S]*สรุปที่สาม/);
      return stream("สรุปครบ", "STOP");
    }
    if (stage.part === 2) assert.equal(continuation, "สรุปที่สอง");
    return stream(stage.part === 2 ? "จบ" : "สรุปที่สาม", "STOP");
  });
  assert.deepEqual(stages, [
    ["extract", 2],
    ["extract", 3],
    ["synthesize", 1],
  ]);
  assert.deepEqual(second.visible, ["สรุปครบ"]);
});

test("an incomplete transport is retried from the last text and a repeated-only stream pauses", async () => {
  const { options, run } = job();
  let calls = 0;
  await assert.rejects(
    run(body => {
      if (calls++) assert.equal(body.continuation, "ตัวละคร");
      return stream("ตัวละคร", calls === 1 ? undefined : "MAX_TOKENS");
    }),
    /ข้อความใหม่/
  );
  assert.equal(calls, 3);
  assert.equal(options.reply.content, "ตัวละคร");
  await run(body => {
    assert.equal(body.continuation, "ตัวละคร");
    return stream("ตัวละครเดินทาง", "STOP");
  });
  assert.equal(options.reply.content, "ตัวละครเดินทาง");
});

test("user cancellation, a lost account, changed sources, and provider blocks never auto-continue", async () => {
  const a = job();
  a.options.onText = () => a.controller.abort();
  await assert.rejects(
    a.run(() => stream("จบแค่ตรงนี้", "MAX_TOKENS")),
    { name: "AbortError" }
  );
  assert.equal(a.options.reply.content, "จบแค่ตรงนี้");
  const b = job("แก้ไขแล้ว");
  b.options.reply = a.options.reply;
  await assert.rejects(
    b.run(() => assert.fail("unexpected request")),
    { changed: true }
  );
  const c = job();
  let loggedIn = true;
  c.options.isCurrent = () => loggedIn;
  await assert.rejects(
    c.run(() => {
      loggedIn = false;
      return stream("account A", "STOP");
    }),
    { name: "AbortError" }
  );
  assert.deepEqual(c.visible, []);
  const d = job();
  let count = 0;
  await assert.rejects(
    d.run(() => {
      count++;
      return stream("", "SAFETY");
    }),
    { blocked: true }
  );
  assert.equal(count, 1);
});

test("notes and synthesis can both hit token limits, and EOF reconnects at the final tail", async () => {
  const { run, visible } = job("ต้นเรื่อง".repeat(9000));
  const calls = [];
  await run(({ stage, continuation, memories }) => {
    assert(calls.length < 7, "unexpected further continuation");
    calls.push(stage.kind);
    if (stage.kind === "extract" && stage.part === 1) {
      if (!continuation) return stream("บันทึกส่วนแรก", "MAX_TOKENS");
      assert.equal(continuation, "บันทึกส่วนแรก");
      return stream("ส่วนแรกเสร็จ", "STOP");
    }
    if (stage.kind === "extract") return stream("ส่วนสุดท้าย", "STOP");
    assert.match(memories.storyMemory, /บันทึกส่วนแรกเสร็จ[\s\S]*ส่วนสุดท้าย/);
    if (!continuation) return stream("คำตอบแรก", "MAX_TOKENS");
    if (continuation === "คำตอบแรก") return stream("คำตอบแรกและตอนกลาง");
    assert.equal(continuation, "คำตอบแรกและตอนกลาง");
    return stream("ตอนกลางจนจบ", "STOP");
  });
  assert.deepEqual(calls, ["extract", "extract", "extract", "synthesize", "synthesize", "synthesize"]);
  assert.equal(visible.join(""), "คำตอบแรกและตอนกลางจนจบ");
});

test("a provider stuck in a repeating MAX_TOKENS cycle pauses instead of looping", async () => {
  const { run, options } = job();
  let calls = 0;
  await assert.rejects(
    run(() => {
      if (++calls > 5) assert.fail("unbounded continuation");
      return stream(calls % 2 === 1 ? "วนรอบแรก" : "วนรอบสอง", "MAX_TOKENS");
    }),
    /เนื้อหาเดิมซ้ำ/
  );
  assert.equal(calls, 5);
  assert(options.reply.pending);
});
