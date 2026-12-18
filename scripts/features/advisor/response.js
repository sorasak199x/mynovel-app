import { createReplyAppender, readAssistantStream } from "./stream.js";
import { runSummary } from "./summary.js";

const MAX_RECONNECTS = 2;
const MAX_CONTINUATION = 32_000;

export function continuationText(text) {
  if (text.length <= MAX_CONTINUATION) return text;
  const separator = "\n[…ละส่วนกลางของคำตอบเดิม…]\n";
  let head = 3_000;
  let tail = text.length - (MAX_CONTINUATION - head - separator.length);
  if (/[\uDC00-\uDFFF]/.test(text[head])) head--;
  if (/[\uDC00-\uDFFF]/.test(text[tail])) tail++;
  return text.slice(0, head) + separator + text.slice(tail);
}

function wait(ms, signal) {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stop);
      resolve();
    }, ms);
    function stop() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener("abort", stop, { once: true });
  });
}

async function requestChat(body, signal) {
  const controller = new AbortController();
  const stop = () => controller.abort();
  const timer = setTimeout(stop, 100_000);
  signal.addEventListener("abort", stop, { once: true });
  try {
    return await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "text/event-stream, application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (error) {
    signal.throwIfAborted();
    throw Object.assign(new Error("การเชื่อมต่อกับผู้ช่วยขัดข้อง", { cause: error }), { retryable: true });
  } finally {
    signal.removeEventListener("abort", stop);
    clearTimeout(timer);
  }
}

function describeStage({ kind, part, parts }) {
  if (kind === "extract") return `กำลังสรุปส่วนที่ ${part} จาก ${parts}`;
  if (kind === "reduce") return `กำลังรวมสรุปกลุ่มที่ ${part} จาก ${parts}`;
  if (kind === "synthesize") return "กำลังเรียบเรียงคำตอบจากทุกส่วน";
  return "กำลังอ่านข้อมูลนิยายและเรียบเรียงคำตอบ";
}

// One visible turn can involve multiple requests. Only the final answer is
// streamed to the conversation. Intermediate notes are private to its checkpoint.
export async function runAdvisorResponse({
  memories,
  reply,
  signal,
  onText,
  onStatus,
  checkpoint,
  isCurrent,
  request = requestChat,
  pause = wait,
}) {
  const guard = () => {
    signal.throwIfAborted();
    if (!isCurrent()) throw new DOMException("Conversation changed", "AbortError");
  };
  const model = reply.pending.model;
  const message = memories.conversationMemory.currentTask;

  async function generate(stage, context, target, field) {
    let reconnects = 0;
    let continuationCount = 0;
    const recentParts = [];
    const status = describeStage(stage);
    while (true) {
      guard();
      const previous = target[field];
      const continuation = continuationText(previous);
      const body = { message, model, stage, memories: context };
      if (continuation) body.continuation = continuation;
      const appender = createReplyAppender(previous, text => {
        guard();
        target[field] += text;
        if (target === reply) onText(text);
      });
      onStatus(continuation ? `${status} · ตอบต่ออัตโนมัติครั้งที่ ${++continuationCount}` : status);
      let reason;
      let failure;
      try {
        const response = await request(body, signal);
        guard();
        const stream = await readAssistantStream(response, appender.push, { signal });
        reason = stream.finishReason;
        if (reason === "MAX_TOKENS" && stream.text.trim()) {
          const part = stream.text.trim();
          if (recentParts.filter(text => text === part).length >= 2)
            throw new Error("ผู้ช่วยส่งเนื้อหาเดิมซ้ำ ระบบจึงพักการตอบอัตโนมัติ");
          recentParts.push(part);
          if (recentParts.length > 6) recentParts.shift();
        }
      } catch (error) {
        guard();
        if (!error.retryable) throw error;
        failure = error;
      } finally {
        if (!signal.aborted && isCurrent()) appender.flush();
      }
      guard();
      const progressed = target[field].slice(previous.length).trim().length > 0;
      if (reason === "STOP" && progressed) return;
      if (reason && !["STOP", "MAX_TOKENS", "INCOMPLETE"].includes(reason)) {
        throw Object.assign(new Error(`Gemini หยุดสร้างคำตอบ (${reason}) กรุณาปรับคำถาม`), { blocked: true });
      }
      checkpoint();
      if (reason === "MAX_TOKENS" && progressed) {
        reconnects = 0;
        continue;
      }
      // A truncated transport, repeated output, or empty result is never success.
      // Bound retries for failed transfers separately from normal token continuations.
      if (reconnects >= MAX_RECONNECTS) {
        throw failure || new Error(progressed ? "การรับคำตอบสิ้นสุดก่อนกำหนด" : "ยังไม่ได้รับข้อความใหม่จากผู้ช่วย");
      }
      reconnects++;
      onStatus(`${status} · กำลังลองใหม่ ${reconnects}/${MAX_RECONNECTS}`);
      await pause(800 * reconnects, signal);
    }
  }

  await runSummary({ memories, reply, generate, checkpoint, guard });
  reply.content = reply.content.trim();
  delete reply.pending;
}
