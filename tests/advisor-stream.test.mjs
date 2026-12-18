import assert from "node:assert/strict";
import test from "node:test";
import { createReplyAppender, readAssistantStream } from "../scripts/features/advisor/stream.js";

const headers = { "Content-Type": "text/event-stream; charset=utf-8" };
const encoder = new TextEncoder();
const event = payload => "data: " + JSON.stringify(payload) + "\n\n";
const candidate = (text, finishReason) => ({
  candidates: [{ content: { parts: [{ text }] }, finishReason }],
});

test("public Thai text survives byte boundaries and a terminal reason-only event", async () => {
  const content = {
    parts: [{ text: "ซ่อน", thought: true }, { text: "ต้น" }, { text: "ไม้ 🌳" }, { inlineData: {} }],
  };
  const wire = [
    ": ping\r\n\r\n",
    'data: {"candidates":\r\ndata: ' + JSON.stringify([{ content }]) + "}\r\n\r\n",
    event(candidate("ในป่า")).replaceAll("\n", "\r"),
    event({ candidates: [{ finishReason: "max_tokens" }] }).trimEnd(),
  ].join("");
  const body = new ReadableStream({
    start(controller) {
      for (const byte of encoder.encode(wire)) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    },
  });
  const chunks = [];
  const result = await readAssistantStream(new Response(body, { headers }), text => chunks.push(text));
  assert.deepEqual(chunks, ["ต้นไม้ 🌳", "ในป่า"]);
  assert.deepEqual(result, { text: chunks.join(""), finishReason: "MAX_TOKENS" });
});

test("a long answer, EOF, [DONE], provider blocks and fallback JSON remain distinct", async () => {
  const text = "ก".repeat(12_000);
  const read = response => readAssistantStream(response, () => {});
  const sse = wire => read(new Response(wire, { headers }));
  assert.deepEqual(await sse(event(candidate(text, "STOP"))), { text, finishReason: "STOP" });
  for (const suffix of ["", "data: [DONE]\n\n"]) {
    assert.deepEqual(await sse(event(candidate(text)) + suffix), { text, finishReason: "INCOMPLETE" });
  }
  assert.equal((await sse(event(candidate("บางส่วน", "SAFETY")))).finishReason, "SAFETY");
  assert.equal((await sse(event({ promptFeedback: { blockReason: "BLOCKLIST" } }))).finishReason, "BLOCKLIST");
  assert.deepEqual(await read(Response.json({ reply: text })), { text, finishReason: "STOP" });
  assert.deepEqual(await read(Response.json(candidate(text, "MAX_TOKENS"))), { text, finishReason: "MAX_TOKENS" });
  assert.deepEqual(await read(Response.json(candidate(text))), { text, finishReason: "INCOMPLETE" });
});

test("HTTP and provider errors propagate retry policy, including after partial output", async () => {
  for (const [status, payload, retryable] of [
    [403, { error: "denied" }, false],
    [502, { error: "permanent", retryable: false }, false],
    [503, { error: "busy" }, true],
    [429, { error: { code: 429, message: "quota" } }, true],
  ]) {
    await assert.rejects(readAssistantStream(Response.json(payload, { status }), assert.fail), { retryable });
  }
  for (const tail of [
    event({ error: { code: 503, message: "busy" } }),
    "event: error\n" + event({ code: 503, message: "busy" }),
    'data: {"candidates":',
  ]) {
    let seen = "";
    const response = new Response(event(candidate("ครึ่งแรก")) + tail, { headers });
    await assert.rejects(
      readAssistantStream(response, text => {
        seen += text;
      }),
      { retryable: true }
    );
    assert.equal(seen, "ครึ่งแรก");
  }
});

test("a stalled connection and cancellation both release the reader without claiming success", async () => {
  for (const abort of [true, false]) {
    const controller = new AbortController();
    let cancelled = false;
    const body = new ReadableStream({
      start(stream) {
        stream.enqueue(encoder.encode(event(candidate("บทแรก"))));
      },
      cancel() {
        cancelled = true;
      },
    });
    const result = readAssistantStream(
      new Response(body, { headers }),
      () => {
        if (abort) controller.abort();
      },
      { signal: controller.signal, idleMs: 20 }
    );
    await assert.rejects(result, abort ? { name: "AbortError" } : { retryable: true });
    assert.equal(cancelled, true);
    assert.equal(body.locked, false);
  }
});

test("a terminal reason ends the stream even if the transport stays open", async () => {
  let cancelled = false;
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(event(candidate("จบ", "STOP"))));
    },
    cancel() {
      cancelled = true;
    },
  });
  const result = await readAssistantStream(new Response(body, { headers }), () => {}, { idleMs: 50 });
  assert.deepEqual(result, { text: "จบ", finishReason: "STOP" });
  assert.equal(cancelled, true);
});

function append(previous, ...packets) {
  let content = previous;
  const { push, flush } = createReplyAppender(previous, fresh => {
    content += fresh;
  });
  packets.forEach(push);
  flush();
  flush();
  return content;
}

test("continuation suppresses repeated suffixes across chunks while keeping fresh whitespace", () => {
  assert.equal(append("", "เปิด", "เรื่อง"), "เปิดเรื่อง");
  assert.equal(append("บทแรก จบบท", "\n", "จบ", "บท", "ที่", "หนึ่ง"), "บทแรก จบบทที่หนึ่ง");
  assert.equal(append("ฉากแรก\n", "ฉาก", "แรก\n", "ฉากสอง"), "ฉากแรก\nฉากสอง");
  assert.equal(append("บทที่หนึ่ง", "\n\n", "บทที่สอง"), "บทที่หนึ่ง\n\nบทที่สอง");
  assert.equal(append("เขาออก", "ก", "ลางคืน"), "เขาออกกลางคืน");
  assert.equal(append("ก", "ก", "ลาง"), "กกลาง");
  assert.equal(append("123456789", "123", "456", "789", " ต่อ"), "123456789 ต่อ");
  assert.equal(append("ดวงจันทร์", "ดวงจันทร์"), "ดวงจันทร์");
  assert.equal(append("หาเงาจันทร์", "เงา", "จัน", "ทร์", "พบแล้ว"), "หาเงาจันทร์พบแล้ว");
});

test("continuation handles long periodic answers without emitting a duplicate", () => {
  const previous = "ต้นเรื่อง" + "เดิม".repeat(10_000);
  assert.equal(append(previous, ...Array(9_999).fill("เดิม"), "จบ"), previous + "จบ");
});
