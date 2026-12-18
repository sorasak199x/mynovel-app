export async function readAssistantApiResponse(response) {
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) {
    if (response.status === 404 || contentType.toLowerCase().includes("text/html")) {
      throw new Error(
        "เว็บไซต์นี้ไม่มี API สำหรับแชท กรุณาเผยแพร่ผ่าน Cloudflare Pages โดยให้โฟลเดอร์ functions อยู่ระดับเดียวกับ index.html (GitHub Pages ใช้ API นี้ไม่ได้)"
      );
    }
    throw new Error(`เซิร์ฟเวอร์ API ส่งข้อมูลกลับมาในรูปแบบที่ไม่รองรับ (HTTP ${response.status})`);
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || `คำขอไม่สำเร็จ (HTTP ${response.status})`);
  return result;
}

export async function readAssistantStream(response, onText) {
  if (!response.body) throw new Error("Gemini ไม่ได้เปิดสตรีมคำตอบ กรุณาลองใหม่");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const dataLines = [];
  let buffer = "";
  let reply = "";
  const dispatch = () => {
    if (!dataLines.length) return;
    const data = dataLines.join("\n");
    dataLines.length = 0;
    if (data === "[DONE]") return;
    let chunk;
    try {
      chunk = JSON.parse(data);
    } catch (error) {
      console.error("Could not parse Gemini stream event:", error);
      throw new Error("อ่านคำตอบสตรีมจาก Gemini ไม่สำเร็จ");
    }
    const text = chunk.candidates?.[0]?.content?.parts?.map(part => part.text || "").join("") || "";
    if (text) {
      reply += text;
      onText(text);
    }
  };
  const processLine = line => {
    if (line === "") {
      dispatch();
    } else if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).replace(/^ /, ""));
    }
  };
  while (true) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
    let newlineIndex;
    while ((newlineIndex = buffer.indexOf("\n")) !== -1) {
      let line = buffer.slice(0, newlineIndex);
      if (line.endsWith("\r")) line = line.slice(0, -1);
      processLine(line);
      buffer = buffer.slice(newlineIndex + 1);
    }
    if (done) {
      if (buffer) processLine(buffer.endsWith("\r") ? buffer.slice(0, -1) : buffer);
      dispatch();
      break;
    }
  }
  return reply;
}
