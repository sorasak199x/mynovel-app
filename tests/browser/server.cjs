// Run the app with disposable test accounts and no access to external services.
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const app = path.resolve(__dirname, "../..");
const types = {
  js: "text/javascript",
  mjs: "text/javascript",
  html: "text/html",
  css: "text/css",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
  mp3: "audio/mpeg",
  woff2: "font/woff2",
  json: "application/json",
};
const policy = [
  "default-src 'self'",
  "connect-src 'self'",
  "img-src 'self' data: blob:",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self' 'unsafe-inline'",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "form-action 'self'",
  "frame-ancestors 'self'",
  "base-uri 'self'",
].join("; ");

const server = http.createServer((req, res) => {
  function send(status, body, type = "js") {
    res.writeHead(status, {
      "Content-Type": (types[type] || "text/plain") + "; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy": policy,
    });
    res.end(body);
  }

  const url = new URL(req.url, "http://127.0.0.1");
  const name = url.pathname;
  if (name === "/favicon.ico") return send(204, "");
  if (name === "/") return send(200, fs.readFileSync(path.join(__dirname, "test.html")), "html");
  if (["/mock.mjs", "/test.js", "/setup.js", "/word-speed.js"].includes(name)) {
    return send(200, fs.readFileSync(path.join(__dirname, name.slice(1))));
  }
  if (name === "/api/health") return send(200, '{"configured":true}', "json");
  if (name === "/api/drive/token") return send(404, '{"error":"mock only"}', "json");
  if (name === "/api/chat") {
    let body = "";
    req.setEncoding("utf8");
    req.on("data", chunk => {
      body += chunk;
    });
    req.on("end", () => {
      let payload;
      try {
        payload = JSON.parse(body);
      } catch {
        return send(400, "{}", "json");
      }
      const { message, continuation, stage } = payload;
      const part = (text, finishReason) =>
        "data: " + JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason }] }) + "\n\n";
      if (message === "ทดสอบตอบต่อ" || message === "ทดสอบหยุด" || message === "ทดสอบสรุปยาว") {
        res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
        if (stage.kind === "extract") return res.end(part("หมายเหตุส่วน " + stage.part, "STOP"));
        if (stage.kind === "synthesize") return res.end(part("สรุปจากทุกส่วนแล้ว", "STOP"));
        if (continuation) return res.end(part("ออกเดินทางเพื่อตามหาน้องสาว", "STOP"));
        res.write(part("ตัวเอกออกเดินทาง", message === "ทดสอบหยุด" ? undefined : "MAX_TOKENS"));
        if (message !== "ทดสอบหยุด") res.end();
        return;
      }
      return send(200, '{"reply":"คำตอบจำลอง"}', "json");
    });
    return;
  }

  let rel;
  try {
    rel =
      decodeURIComponent(name)
        .replace(/^\/current\//, "")
        .replace(/^\//, "") || "index.html";
  } catch {
    return send(400, "Invalid URL", "txt");
  }
  const file = path.resolve(app, rel);
  const type = path.extname(file).slice(1);
  const allowed =
    file === path.join(app, "index.html") ||
    ["scripts", "assets", "styles", "pages"].some(dir => file.startsWith(path.join(app, dir) + path.sep));
  if (!allowed || !Object.hasOwn(types, type) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    return send(404, "Not found", "txt");
  }
  if (file === path.join(app, "scripts/config/firebase-config.js")) {
    return send(
      200,
      'window.FABLE_FIREBASE_CONFIG = {apiKey:"fixture",authDomain:"example.invalid",databaseURL:"fixture",projectId:"fixture",appId:"fixture"};'
    );
  }
  if (!["js", "mjs", "html"].includes(type)) return send(200, fs.readFileSync(file), type);
  let source = fs
    .readFileSync(file, "utf8")
    .replace(/https:\/\/www\.gstatic\.com\/firebasejs\/[\d.]+\/firebase-(app|auth|database)\.js/g, "/mock.mjs");
  if (type === "html") {
    source = source
      .replace(/<link[^>]*rel="(?:preconnect|modulepreload)"[^>]*href="(?:https?:|\/mock.mjs)[^>]*>/g, "")
      .replace(/<meta charset="utf-8">/i, '$&<script src="/setup.js"></script>');
  }
  send(200, source, type);
});

server.listen(Number(process.argv[2] || 0), "127.0.0.1", () => {
  console.log(`Browser checks at http://127.0.0.1:${server.address().port}/`);
});
