/**
 * composer-md-preview（墨览）— 页面注入脚本生成器
 *
 * 注入包由三段组成：
 *   1. lib/agyp-tex.js                   轻量 LaTeX → MathML 转换器（公式渲染）
 *   2. vendor/dsh-composer-live/client.js  dsh-composer-live（MIT）浏览器端引擎，
 *      已做 Antigravity 选择器与公式适配（见 vendor/dsh-composer-live/UPSTREAM.md）。
 *      原文件以 window.__ModuleLoader__.load({factory}) 注册；这里用临时 shim 接住模块定义，
 *      不依赖 DSH 的 ModuleLoader，也不需要页面内 eval。
 *   3. lib/page-client.js                 Antigravity 适配层：主题变量映射、生命周期、__agypInstance
 *
 * 零第三方依赖：只读取磁盘上的静态 JS 文本。
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

export const PAGE_SCRIPT_VERSION = "0.3.0";
export const VENDOR_FILE = path.join(repoRoot, "vendor", "dsh-composer-live", "client.js");

let cachedBundle = null;

function readLib(name) {
  return fs.readFileSync(path.join(__dirname, name), "utf8");
}

export function readVendorClient() {
  return fs.readFileSync(VENDOR_FILE, "utf8");
}

export function buildPageInjectionScript() {
  if (cachedBundle) return cachedBundle;
  const tex = readLib("agyp-tex.js");
  const vendor = readVendorClient();
  const client = readLib("page-client.js");
  cachedBundle = [
    "/* composer-md-preview injected bundle v" + PAGE_SCRIPT_VERSION + " (agy-tex + dsh-composer-live port + adapter) */",
    "(function () {",
    "var __AGYP_VERSION = " + JSON.stringify(PAGE_SCRIPT_VERSION) + ";",
    "var __agypDef = null;",
    "try {",
    tex,
    "} catch (e) { try { console.error('[composer-md-preview] tex engine failed', e); } catch (e2) {} }",
    "(function () {",
    "  var __prevLoader = window.__ModuleLoader__;",
    "  window.__ModuleLoader__ = { load: function (def) { __agypDef = def; } };",
    "  try {",
    vendor,
    "  } finally {",
    "    try {",
    "      if (__prevLoader === undefined) delete window.__ModuleLoader__;",
    "      else window.__ModuleLoader__ = __prevLoader;",
    "    } catch (e) { window.__ModuleLoader__ = __prevLoader; }",
    "  }",
    "})();",
    client,
    "})();"
  ].join("\n");
  return cachedBundle;
}
