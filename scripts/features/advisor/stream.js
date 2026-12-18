function streamError(message, retryable = true) {
  return Object.assign(new Error(message), { retryable });
}

function providerError(payload, status) {
  const error = payload?.error ?? payload;
  const detail = typeof error === "string" ? error : error?.message;
  const code = Number(error?.code || status);
  const retryable =
    payload?.retryable ?? error?.retryable ?? (!code || code === 408 || code === 429 || code >= 500);
  return streamError(detail || (code ? "คำขอไม่สำเร็จ (HTTP " + code + ")" : "การส่งคำตอบหยุดกลางคัน"), retryable);
}

export async function readAssistantApiResponse(response) {
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) {
    if (response.status === 404 || contentType.toLowerCase().includes("text/html")) {
      throw new Error(
        "เว็บไซต์นี้ไม่มี API สำหรับแชท กรุณาเผยแพร่ผ่าน Cloudflare Pages โดยให้โฟลเดอร์ functions อยู่ระดับเดียวกับ index.html (GitHub Pages ใช้ API นี้ไม่ได้)"
      );
    }
    throw new Error("เซิร์ฟเวอร์ API ส่งข้อมูลกลับมาในรูปแบบที่ไม่รองรับ (HTTP " + response.status + ")");
  }
  const result = await response.json();
  if (!response.ok) throw providerError(result, response.status);
  return result;
}

function parsePayload(data) {
  try {
    return JSON.parse(data);
  } catch {
    throw streamError("ข้อมูลคำตอบจาก Gemini ไม่สมบูรณ์");
  }
}

// SSE lines and UTF-8 characters may both straddle network packets.
function eventDecoder(consume) {
  let line = "";
  let afterCR = false;
  let event = "";
  const data = [];
  return input => {
    if (!input) return false;
    if (afterCR && input.startsWith("\n")) input = input.slice(1);
    afterCR = input.endsWith("\r");
    const lines = input.split(/\r\n|\r|\n/);
    lines[0] = line + lines[0];
    line = lines.pop();
    for (const part of lines) {
      if (part.startsWith("event:")) event = part.slice(6).trim();
      if (part.startsWith("data:")) data.push(part.slice(5).replace(/^ /, ""));
      if (part !== "") continue;
      const body = data.join("\n").trim();
      data.length = 0;
      if (event === "error") throw providerError(body ? parsePayload(body) : null);
      event = "";
      if (!body) continue;
      if (body === "[DONE]" || consume(parsePayload(body))) return true;
    }
    return false;
  };
}

export async function readAssistantStream(response, onText, { signal, idleMs = 90_000 } = {}) {
  signal?.throwIfAborted();
  if (!response.body) {
    if (!response.ok) throw providerError(null, response.status);
    throw streamError("Gemini ไม่ได้เปิดสตรีมคำตอบ กรุณาลองใหม่");
  }
  const json = response.headers.get("content-type")?.toLowerCase().includes("json");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let finishReason = "";
  let timer;
  let cancelled;
  const cancel = error => {
    cancelled ??= error;
    void reader.cancel(error).catch(() => {});
  };
  const abort = () => cancel(signal.reason);
  const resetTimeout = () => {
    clearTimeout(timer);
    timer = setTimeout(() => cancel(streamError("รอข้อความถัดไปนานเกินไป กรุณาลองอีกครั้ง")), idleMs);
  };
  const consume = payload => {
    if (payload?.error || !response.ok) throw providerError(payload, response.ok ? undefined : response.status);
    const candidate = payload?.candidates?.[0];
    const reason = candidate?.finishReason || payload?.finishReason || payload?.promptFeedback?.blockReason;
    if (typeof reason === "string") finishReason = reason.trim().toUpperCase();
    const plain = json && typeof payload?.reply === "string";
    const chunk = plain
      ? payload.reply
      : candidate?.content?.parts
          ?.map(part => (!part?.thought && typeof part?.text === "string" ? part.text : ""))
          .join("");
    if (chunk) {
      text += chunk;
      onText(chunk);
      if (plain && !finishReason) finishReason = "STOP";
    }
    // Restart only on a provider event. SSE heartbeat comments cannot stall a response forever.
    resetTimeout();
    return Boolean(finishReason);
  };

  const events = eventDecoder(consume);
  let body = "";
  signal?.addEventListener("abort", abort, { once: true });
  try {
    if (!response.ok && !json) throw providerError(null, response.status);
    resetTimeout();
    while (true) {
      const { value, done } = await reader.read().catch(() => {
        throw cancelled || streamError("การเชื่อมต่อขาดระหว่างรับคำตอบ");
      });
      if (cancelled) throw cancelled;
      const packet = decoder.decode(value, { stream: !done });
      if (json) {
        body += packet;
        if (done) consume(parsePayload(body));
      } else if (events(done ? packet + "\n\n" : packet)) {
        break;
      }
      if (done) break;
    }
    if (cancelled) throw cancelled;
    // EOF and [DONE] alone do not prove the model finished its answer.
    return { text, finishReason: finishReason || "INCOMPLETE" };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
    if (!cancelled) void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

// KMP prefix lengths find the longest exact suffix/prefix match in linear
// time, including long answers whose paragraphs repeat the same phrase.
function overlapLength(previous, incoming) {
  const size = Math.min(previous.length, incoming.length);
  const prefix = new Uint32Array(size);
  let matched = 0;
  for (let i = 1; i < size; i++) {
    while (matched && incoming[i] !== incoming[matched]) matched = prefix[matched - 1];
    if (incoming[i] === incoming[matched]) matched++;
    prefix[i] = matched;
  }
  matched = 0;
  for (let i = previous.length - size; i < previous.length; i++) {
    while (matched && previous[i] !== incoming[matched]) matched = prefix[matched - 1];
    if (previous[i] === incoming[matched]) matched++;
  }
  return matched;
}

// Buffer just the possible replay at the start of a continuation. Always
// flush in a finally block, including when a partial stream is interrupted.
export function createReplyAppender(previousText, onFreshText) {
  let pending = "";
  let checking = Boolean(previousText);
  let nextProbe = 1;
  function flush() {
    if (!checking) return;
    checking = false;
    const incoming = pending.trimStart();
    const overlap = Math.max(
      overlapLength(previousText, incoming),
      overlapLength(previousText.trimEnd(), incoming)
    );
    // A few matching Thai characters can belong to different words.
    const repeated = incoming.slice(0, overlap).trimEnd();
    const fresh =
      repeated.length >= 4 || (repeated && incoming.trimEnd() === previousText.trim())
        ? incoming.slice(overlap)
        : pending;
    pending = "";
    if (fresh) onFreshText(fresh);
  }
  function push(chunk) {
    if (!chunk) return;
    if (!checking) return onFreshText(chunk);
    pending += chunk;
    // Probe at exponentially increasing lengths instead of searching the
    // previous answer again on every single-character network packet.
    if (pending.length < nextProbe) return;
    nextProbe = pending.length * 2;
    const probe = pending.trimStart();
    // A short first packet can equal a one-letter previous answer by chance.
    // Wait for more text or the final flush before deciding it is a replay.
    if (probe.length < 4) return;
    const first = previousText.indexOf(probe);
    if (first < 0 || first + probe.length === previousText.length) flush();
  }
  return { push, flush };
}
