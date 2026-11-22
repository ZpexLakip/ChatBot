import http from "node:http";
import { readFile } from "node:fs/promises";
import { config } from "./config.js";
import { makeClient } from "./revgas.js";
import { createChat } from "./chatbot.js";
const chat = createChat({ client: makeClient() });
const files = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/script.js": ["script.js", "text/javascript; charset=utf-8"],
  "/style.css": ["style.css", "text/css; charset=utf-8"],
};
const json = (r, status, data) => {
  r.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  r.end(JSON.stringify(data));
};
async function parse(req) {
  let raw = "";
  for await (const c of req) {
    raw += c;
    if (raw.length > 12000) throw Error("Requisição muito grande.");
  }
  return JSON.parse(raw || "{}");
}
const server = http.createServer(async (req, res) => {
  try {
    const path = new URL(req.url, "http://localhost").pathname;
    if (
      ![`localhost:${config.port}`, `127.0.0.1:${config.port}`].includes(
        req.headers.host,
      )
    )
      return json(res, 403, { error: "Host não permitido." });
    if (
      req.headers.origin &&
      ![
        "http://localhost:" + config.port,
        "http://127.0.0.1:" + config.port,
      ].includes(req.headers.origin)
    )
      return json(res, 403, { error: "Origem não permitida." });
    if (req.method === "GET" && path === "/api/health")
      return json(res, 200, {
        version: "7.0.0",
        mode: config.write ? "real-write" : "real-read-only",
        keyConfigured: !!config.key,
        ai: config.ai,
      });
    if (req.method === "POST" && path === "/api/session")
      return json(res, 201, chat.start());
    if (req.method === "POST" && path === "/api/chat") {
      const b = await parse(req);
      if (
        typeof b.sessionId !== "string" ||
        typeof b.message !== "string" ||
        !b.message.trim() ||
        b.message.length > 1000 ||
        (b.source !== undefined && !["text", "option"].includes(b.source))
      )
        return json(res, 400, { error: "Mensagem inválida." });
      return json(res, 200, await chat.message(b.sessionId, b.message, b.source));
    }
    if (req.method === "GET" && path === "/api/handoffs") {
      // Apenas servidor local; não disponibilizar em rede pública.
      return json(res, 200, chat.handoffs());
    }
    if (req.method === "GET" && files[path]) {
      const [name, type] = files[path];
      res.writeHead(200, {
        "Content-Type": type,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy":
          "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'",
      });
      return res.end(
        await readFile(new URL("../public/" + name, import.meta.url)),
      );
    }
    return json(res, 404, { error: "Rota não encontrada." });
  } catch (e) {
    return json(res, 400, { error: e.message || "Falha no atendimento." });
  }
});
server.listen(config.port, "127.0.0.1", () =>
  console.log(
    `RevGás v7 | API real | ${config.write ? "ESCRITA HABILITADA — REQUER AUTORIZAÇÃO" : "SOMENTE LEITURA"} | http://localhost:${config.port}\nIA: ${config.ai ? "Gemini" : "desativada (configure GEMINI_API_KEY)"}`,
  ),
);
