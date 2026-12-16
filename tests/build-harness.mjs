/**
 * 生成浏览器端测试页用的 bundle.js（与 CDP 实际注入的脚本完全一致）。
 * 用法：node tests/build-harness.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildPageInjectionScript } from "../lib/page-script.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(__dirname, "harness");
fs.mkdirSync(outDir, { recursive: true });
const script = buildPageInjectionScript();
fs.writeFileSync(path.join(outDir, "bundle.js"), script, "utf8");
console.log("wrote", path.join(outDir, "bundle.js"), script.length, "bytes");
