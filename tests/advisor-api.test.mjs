import test from "node:test";
import assert from "node:assert/strict";
import { onRequestPost } from "../functions/api/chat.js";

const origin = "https://fiction.invalid";
const question = "เล่าตามลำดับเหตุการณ์ตั้งแต่ต้นจนจบ";
const prompt = {
  message: question,
  memories: {
    longTermMemory: "ทวีปน้ำแข็ง",
    storyMemory: "บทจบเรื่องราวของนางเอก",
    conversationMemory: { currentTask: question, history: [] },
  },
};
const sse = 'data: {"candidates":[{"content":{"parts":[{"text":"ระหว่างที่"}]},"finishReason":"MAX_TOKENS"}]}\n\n';

function post(body, { requestOrigin = origin, key = "fixture" } = {}) {
  const request = new Request(origin + "/api/chat", {
    method: "POST",
    headers: { Origin: requestOrigin, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return onRequestPost({ request, env: { GEMINI_API_KEY: key } });
}

function withHistory(history) {
  const conversationMemory = { currentTask: question, history };
  return { ...prompt, memories: { ...prompt.memories, conversationMemory } };
}

function mockGemini(t, respond = () => new Response(sse, { headers: { "Content-Type": "text/event-stream" } })) {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    requests.push({ url, body: JSON.parse(init.body) });
    return respond();
  });
  return requests;
}

test("legacy questions and each summary stage retain their task and return raw Gemini events", async t => {
  const requests = mockGemini(t);
  const stages = [
    [undefined, /พัฒนาพล็อต/],
    ["answer", /พัฒนาพล็อต/],
    ["extract", /ส่วนที่ 2 จาก 3/],
    ["reduce", /ชุดที่ 2 จาก 3/],
    ["synthesize", /คำตอบฉบับสมบูรณ์/],
  ];
  for (const [kind, instruction] of stages) {
    const stage = kind ? { kind, part: 2, parts: 3 } : undefined;
    const response = await post({ ...prompt, stage });
    assert.equal(response.status, 200);
    assert.match(response.headers.get("Content-Type"), /text\/event-stream/);
    assert.equal(await response.text(), sse);
    const { url, body } = requests.at(-1);
    assert.match(url, /gemini-3\.8-flash:streamGenerateContent\?alt=sse$/);
    const system = body.system_instruction.parts[0].text;
    assert.match(system, instruction);
    assert.ok(!system.includes(question));
    assert.ok(system.includes(prompt.memories.longTermMemory));
    assert.ok(system.includes(prompt.memories.storyMemory));
    assert.deepEqual(body.contents, [{ role: "user", parts: [{ text: question }] }]);
    assert.equal(body.generationConfig?.maxOutputTokens, undefined);
  }
});

test("continuation keeps exact partial text, the original question and eligible history", async t => {
  const requests = mockGemini(t);
  const history = [
    { role: "user", content: "ก่อนหน้านี้" },
    { role: "assistant", content: "ก".repeat(15_996) + "ท้าย" },
  ];
  const continuation = "ข".repeat(31_984) + "\n[...]\nกำลังไป  ";
  assert.equal(continuation.length, 32_000);
  const response = await post({
    ...withHistory(history),
    model: "gemini-3.1-flash-lite",
    stage: { kind: "extract", part: 3, parts: 4 },
    continuation,
  });
  assert.equal(response.status, 200);
  const [{ url, body }] = requests;
  assert.match(url, /gemini-3\.1-flash-lite:/);
  assert.match(body.system_instruction.parts[0].text, /ส่วนที่ 3 จาก 4/);
  assert.deepEqual(body.contents.slice(0, -1), [
    { role: "user", parts: [{ text: history[0].content }] },
    { role: "model", parts: [{ text: history[1].content }] },
    { role: "user", parts: [{ text: question }] },
    { role: "model", parts: [{ text: continuation }] },
  ]);
  assert.equal(body.contents.at(-1).role, "user");
  assert.match(body.contents.at(-1).parts[0].text, /อักขระถัดไป/);
});

test("chat budgets reject an invalid request before any upstream calls", async t => {
  const requests = mockGemini(t);
  const history = Array.from({ length: 20 }, (_, i) => ({
    role: i % 2 ? "assistant" : "user",
    content: "ก".repeat(2400),
  }));
  const stage = { kind: "extract", part: 1, parts: 2 };
  for (const invalid of [
    null,
    "answer",
    [],
    {},
    { ...stage, kind: "unknown" },
    { ...stage, part: 0 },
    { ...stage, parts: 0 },
    { ...stage, part: 1.5 },
    { ...stage, parts: "2" },
    { ...stage, parts: Number.MAX_SAFE_INTEGER + 1 },
  ]) {
    assert.equal((await post({ ...prompt, stage: invalid })).status, 400);
  }
  for (const continuation of [null, 42, {}, "ก".repeat(32_001)]) {
    assert.equal((await post({ ...prompt, continuation })).status, 400);
  }
  assert.equal((await post(withHistory([...history, history[0]]))).status, 400);
  assert.equal((await post(withHistory([{ role: "assistant", content: "ก".repeat(16_001) }]))).status, 400);
  assert.equal((await post(withHistory([{ role: "model", content: "test" }]))).status, 400);
  const tooLong = [{ role: "user", content: history[0].content + "ก" }, ...history.slice(1)];
  assert.equal((await post(withHistory(tooLong))).status, 413);
  assert.equal((await post({ ...prompt, model: "invalid" })).status, 400);
  assert.equal((await post({ ...prompt, message: "mismatched" })).status, 400);
  assert.equal((await post(prompt, { requestOrigin: "https://other.invalid" })).status, 403);
  assert.equal((await post({ ...prompt, other: "ก".repeat(340_000) })).status, 413);
  const large = withHistory(history);
  large.memories.storyMemory = "ห".repeat(200_000 - large.memories.longTermMemory.length);
  const over = { ...large, memories: { ...large.memories, longTermMemory: large.memories.longTermMemory + "ก" } };
  assert.equal((await post(over)).status, 413);
  assert.equal(requests.length, 0);
  assert.equal((await post(large)).status, 200);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].body.contents.length, 21);
});

test("credential and quota failures do not start a client retry loop", async t => {
  const requests = mockGemini(t, () => Response.json({ error: { message: "quota" } }, { status: 429 }));
  const missingKey = await post(prompt, { key: "" });
  assert.equal(missingKey.status, 503);
  assert.equal((await missingKey.json()).retryable, false);
  assert.equal(requests.length, 0);
  const quota = await post(prompt);
  assert.equal(quota.status, 502);
  assert.equal((await quota.json()).retryable, false);
  assert.equal(requests.length, 1);
});
