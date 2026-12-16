/**
 * 墨览（composer-md-preview）— Sidecar HTTP 服务 + CDP 注入守护入口
 * 零第三方依赖，纯 Node.js 原生 ESM 实现。
 */

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { AgypInjector } from "../../lib/cdp-injector.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = path.resolve(__dirname, "../..");
const INDEX_HTML_PATH = path.join(__dirname, "index.html");
const PORT = Number(process.env.ANTIGRAVITY_SIDECAR_WEB_PORT || process.env.PORT || 19897);
const HOST = "127.0.0.1";
const TOKEN = String(
  process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN ||
    process.env.ANTIGRAVITY_SIDECAR_AUTH_TOKEN ||
    process.env.ANTIGRAVITY_SIDECAR_WEB_TOKEN ||
    ""
).trim();

const injector = new AgypInjector();
injector.start();

function getPluginVersion() {
  try {
    return JSON.parse(fs.readFileSync(path.join(PLUGIN_ROOT, "plugin.json"), "utf8")).version || "0.0.0";
  } catch {
    return "0.0.0";
  }
}

function isAllowedLocalOrigin(req) {
  const origin = String(req.headers?.origin || "").trim();
  if (!origin || origin === "null") return true;
  try {
    const u = new URL(origin);
    const h = u.hostname.toLowerCase();
    return h === "127.0.0.1" || h === "localhost" || h === "::1" || h === "[::1]";
  } catch {
    return false;
  }
}

function safeTokenEqual(a, b) {
  const ba = Buffer.from(String(a || ""), "utf8");
  const bb = Buffer.from(String(b || ""), "utf8");
  if (ba.length !== bb.length || ba.length === 0) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function checkAuth(req, url) {
  if (!isAllowedLocalOrigin(req)) return false;
  if (!TOKEN) return true;
  const hdr = req.headers["x-codeium-sidecar-token"] || req.headers["x-sidecar-token"];
  const q = url.searchParams.get("token");
  return safeTokenEqual(hdr, TOKEN) || safeTokenEqual(q, TOKEN);
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;
    req.on("data", (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > 128 * 1024) {
        settled = true;
        req.destroy();
        reject(Object.assign(new Error("Request body too large"), { statusCode: 413 }));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (settled) return;
      settled = true;
      const text = Buffer.concat(chunks).toString("utf8");
      if (!text.trim()) return resolve({});
      try {
        resolve(JSON.parse(text));
      } catch {
        reject(Object.assign(new Error("Invalid JSON"), { statusCode: 400 }));
      }
    });
    req.on("error", (e) => {
      if (settled) return;
      settled = true;
      reject(e);
    });
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", "http://" + HOST + ":" + PORT);
    const pathname = url.pathname;

    if (req.method === "GET" && pathname === "/healthz") {
      return sendJson(res, 200, { ok: true, service: "composer-md-preview", cdp: injector.getStatus() });
    }

    if (req.method === "GET" && (pathname === "/" || pathname === "/index.html")) {
      const html = fs.readFileSync(INDEX_HTML_PATH, "utf8");
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store"
      });
      res.end(html);
      return;
    }

    if (pathname.startsWith("/api/")) {
      if (!checkAuth(req, url)) {
        return sendJson(res, 401, { ok: false, error: "Unauthorized" });
      }
    }

    if (req.method === "GET" && pathname === "/api/status") {
      return sendJson(res, 200, {
        ok: true,
        version: getPluginVersion(),
        cdp: injector.getStatus(),
        webUrl: "http://" + HOST + ":" + PORT + "/" + (TOKEN ? "?token=" + encodeURIComponent(TOKEN) : "")
      });
    }

    if (req.method === "POST" && pathname === "/api/reinject") {
      const status = await injector.pollNow({ forceReinject: true });
      return sendJson(res, 200, { ok: true, cdp: status });
    }

    if (req.method === "POST" && pathname === "/api/open") {
      const results = await injector.evaluateInPages(
        "window.__agypInstance ? (window.__agypInstance.open(), window.__agypInstance.getState()) : { error: 'not-injected' }"
      );
      return sendJson(res, 200, { ok: results.some((r) => r.ok), results });
    }

    if (req.method === "POST" && pathname === "/api/close") {
      const results = await injector.evaluateInPages(
        "window.__agypInstance ? (window.__agypInstance.close(), window.__agypInstance.getState()) : { error: 'not-injected' }"
      );
      return sendJson(res, 200, { ok: results.some((r) => r.ok), results });
    }

    if (req.method === "POST" && pathname === "/api/toggle") {
      const results = await injector.evaluateInPages(
        "window.__agypInstance ? (window.__agypInstance.toggle(), window.__agypInstance.getState()) : { error: 'not-injected' }"
      );
      return sendJson(res, 200, { ok: results.some((r) => r.ok), results });
    }

    sendJson(res, 404, { ok: false, error: "Not found" });
  } catch (err) {
    sendJson(res, err?.statusCode || 500, { ok: false, error: String(err?.message || err) });
  }
});

server.on("error", (err) => {
  if (err && err.code === "EADDRINUSE") {
    server.listen(0, HOST);
  }
});

server.listen(PORT, HOST, () => {
  try {
    const addr = server.address();
    const actualPort = typeof addr === "object" && addr ? addr.port : PORT;
    console.log("[composer-md-preview] sidecar listening on http://" + HOST + ":" + actualPort + "/");
  } catch {}
});

function shutdown() {
  injector.stop();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1200).unref();
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
