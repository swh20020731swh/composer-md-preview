/**
 * 墨览（composer-md-preview）— 零依赖 CDP 注入引擎
 * 自动发现 Antigravity 的 DevToolsActivePort，连接所有主窗口页面并把预览脚本注入进去。
 * 架构思路参考 A16Nights/antigravity-azure-drop（MIT）的 lib/cdp-injector.mjs，已按本插件需要精简。
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildPageInjectionScript, PAGE_SCRIPT_VERSION } from "./page-script.mjs";

export function getDevToolsActivePortCandidates() {
  const home = os.homedir();
  const list = [];
  if (process.platform === "win32") {
    const appData = process.env.APPDATA || path.join(home, "AppData", "Roaming");
    const localAppData = process.env.LOCALAPPDATA || path.join(home, "AppData", "Local");
    list.push(path.join(appData, "Antigravity", "DevToolsActivePort"));
    list.push(path.join(localAppData, "Antigravity", "DevToolsActivePort"));
  } else if (process.platform === "darwin") {
    list.push(path.join(home, "Library", "Application Support", "Antigravity", "DevToolsActivePort"));
  } else {
    const xdg = process.env.XDG_CONFIG_HOME || path.join(home, ".config");
    list.push(path.join(xdg, "Antigravity", "DevToolsActivePort"));
  }
  list.push(path.join(home, ".gemini", "antigravity", "DevToolsActivePort"));
  return list;
}

export function discoverCdpPort() {
  const envPort = Number(process.env.ANTIGRAVITY_CDP_PORT || 0);
  if (envPort > 0) return { port: envPort, source: "env", portFile: null };
  for (const fp of getDevToolsActivePortCandidates()) {
    try {
      if (!fs.existsSync(fp)) continue;
      const firstLine = fs.readFileSync(fp, "utf8").trim().split(/\r?\n/)[0];
      const port = Number(firstLine);
      if (Number.isInteger(port) && port > 0 && port <= 65535) {
        return { port, source: "DevToolsActivePort", portFile: fp };
      }
    } catch {}
  }
  return { port: 0, source: "not_found", portFile: null };
}

function isMainAntigravityPage(target) {
  if (!target || target.type !== "page") return false;
  if (!target.webSocketDebuggerUrl) return false;
  const url = String(target.url || "");
  if (!/^https?:\/\/(127\.0\.0\.1|localhost):/i.test(url)) return false;
  if (url.startsWith("devtools://") || url.startsWith("data:")) return false;
  return true;
}

class PageCdpSession {
  constructor(target, onClose) {
    this.targetId = target.id;
    this.title = target.title || "Antigravity";
    this.url = target.url || "";
    this.wsUrl = target.webSocketDebuggerUrl;
    this.onClose = onClose;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.connectedAt = 0;
    this.injectedVersion = "";
    this.lastError = "";
    this.closed = false;
    this.registeredScriptId = null;
  }

  async connect() {
    if (typeof globalThis.WebSocket !== "function") {
      throw new Error("当前 Node.js 版本不支持原生 WebSocket（需要 Node.js >= 22）");
    }
    await new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      const timer = setTimeout(() => {
        try { ws.close(); } catch {}
        reject(new Error("CDP WebSocket 连接超时"));
      }, 6000);
      ws.onopen = () => {
        clearTimeout(timer);
        this.connectedAt = Date.now();
        resolve();
      };
      ws.onerror = () => {
        clearTimeout(timer);
        reject(new Error("CDP WebSocket 握手失败"));
      };
      ws.onmessage = (ev) => this._handleMessage(ev.data);
      ws.onclose = () => {
        this.closed = true;
        for (const [, p] of this.pending) {
          clearTimeout(p.timer);
          p.reject(new Error("CDP 连接已断开"));
        }
        this.pending.clear();
        this.onClose?.(this.targetId);
      };
    });
  }

  _handleMessage(raw) {
    let msg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }
    if (msg.id && this.pending.has(msg.id)) {
      const p = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.error) p.reject(new Error(msg.error.message || "CDP error"));
      else p.resolve(msg.result);
    }
  }

  send(method, params = {}, timeoutMs = 10000) {
    if (this.closed || !this.ws || this.ws.readyState !== 1) {
      return Promise.reject(new Error("CDP 会话未连接"));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("CDP 调用超时: " + method));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.ws.send(JSON.stringify({ id, method, params }));
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err);
      }
    });
  }

  async evaluate(expression) {
    const res = await this.send("Runtime.evaluate", { expression, returnByValue: true });
    if (res?.exceptionDetails) {
      const msg = res.exceptionDetails.exception?.description || res.exceptionDetails.text || "页面脚本执行异常";
      throw new Error(msg);
    }
    return res?.result?.value;
  }

  async install() {
    await this.send("Runtime.enable");
    await this.send("Page.enable");
    const script = buildPageInjectionScript();
    if (this.registeredScriptId) {
      try {
        await this.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: this.registeredScriptId });
      } catch {}
      this.registeredScriptId = null;
    }
    try {
      const added = await this.send("Page.addScriptToEvaluateOnNewDocument", { source: script });
      this.registeredScriptId = added?.identifier || null;
    } catch {}
    await this.evaluate(script);
    this.injectedVersion = PAGE_SCRIPT_VERSION;
    this.lastError = "";
  }

  close() {
    this.closed = true;
    try {
      this.ws?.close();
    } catch {}
  }
}

export class AgypInjector {
  constructor() {
    this.sessions = new Map();
    this.timer = null;
    this.polling = false;
    this.cdpPort = 0;
    this.cdpSource = "not_found";
    this.cdpPortFile = null;
    this.lastError = "";
    this.lastPollAt = 0;
  }

  start() {
    if (this.timer) return;
    this.pollNow().catch(() => {});
    this.timer = setInterval(() => {
      this.pollNow().catch(() => {});
    }, 3500);
    this.timer.unref?.();
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    for (const s of this.sessions.values()) s.close();
    this.sessions.clear();
  }

  async pollNow({ forceReinject = false } = {}) {
    if (this.polling) return this.getStatus();
    this.polling = true;
    this.lastPollAt = Date.now();
    try {
      const info = discoverCdpPort();
      this.cdpPort = info.port;
      this.cdpSource = info.source;
      this.cdpPortFile = info.portFile;
      if (!info.port) {
        this.lastError = "未发现 DevToolsActivePort（启动 Antigravity 时需携带 --remote-debugging-port=0）";
        return this.getStatus();
      }
      const ac = new AbortController();
      const t = setTimeout(() => ac.abort(), 3000);
      let targets;
      try {
        const resp = await fetch("http://127.0.0.1:" + info.port + "/json/list", { signal: ac.signal });
        if (!resp.ok) throw new Error("HTTP " + resp.status);
        targets = await resp.json();
      } finally {
        clearTimeout(t);
      }
      const pages = Array.isArray(targets) ? targets.filter(isMainAntigravityPage) : [];
      const liveIds = new Set(pages.map((p) => p.id));
      for (const [id, sess] of this.sessions.entries()) {
        if (!liveIds.has(id) || sess.closed) {
          sess.close();
          this.sessions.delete(id);
        }
      }
      for (const page of pages) {
        const existing = this.sessions.get(page.id);
        if (existing && !existing.closed) {
          existing.title = page.title || existing.title;
          existing.url = page.url || existing.url;
          if (forceReinject) {
            try {
              await existing.install();
            } catch (err) {
              existing.lastError = String(err?.message || err);
            }
          }
          continue;
        }
        const sess = new PageCdpSession(page, (id) => this.sessions.delete(id));
        try {
          await sess.connect();
          await sess.install();
          this.sessions.set(page.id, sess);
        } catch (err) {
          sess.close();
          this.lastError = String(err?.message || err);
        }
      }
      if (this.sessions.size > 0) this.lastError = "";
    } catch (err) {
      this.lastError = String(err?.message || err);
    } finally {
      this.polling = false;
    }
    return this.getStatus();
  }

  async evaluateInPages(expression) {
    if (!this.sessions.size) await this.pollNow();
    const results = [];
    for (const sess of this.sessions.values()) {
      try {
        const value = await sess.evaluate(expression);
        results.push({ title: sess.title, ok: true, value });
      } catch (err) {
        results.push({ title: sess.title, ok: false, error: String(err?.message || err) });
      }
    }
    return results;
  }

  getStatus() {
    const pages = Array.from(this.sessions.values()).map((s) => ({
      id: s.targetId,
      title: s.title,
      url: s.url,
      version: s.injectedVersion,
      connectedAt: s.connectedAt,
      lastError: s.lastError
    }));
    return {
      connected: pages.length > 0,
      cdpPort: this.cdpPort,
      cdpSource: this.cdpSource,
      cdpPortFile: this.cdpPortFile,
      pageCount: pages.length,
      pages,
      lastError: this.lastError,
      lastPollAt: this.lastPollAt,
      scriptVersion: PAGE_SCRIPT_VERSION
    };
  }
}
