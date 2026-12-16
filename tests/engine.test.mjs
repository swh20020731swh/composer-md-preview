import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const modUrl = (rel) => pathToFileURL(path.join(root, rel)).href;
await import(modUrl("lib/agyp-tex.js"));
const E = globalThis.AgyPreviewEngine;
const { buildPageInjectionScript, PAGE_SCRIPT_VERSION, VENDOR_FILE } = await import(modUrl("lib/page-script.mjs"));
const vendorSource = fs.readFileSync(VENDOR_FILE, "utf8");

// 从 vendored client.js 里取出纯函数（readingBackticks + agypReadMath）在 Node 中直接测试
function extractFunction(source, name) {
  const start = source.indexOf("function " + name + "(");
  assert.ok(start >= 0, "missing function " + name);
  let depth = 0;
  let opened = false;
  for (let i = start; i < source.length; i++) {
    const ch = source[i];
    if (ch === "{") { depth++; opened = true; }
    else if (ch === "}") {
      depth--;
      if (opened && depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error("unterminated function " + name);
}

function loadMathScanner() {
  const code =
    extractFunction(vendorSource, "readingBackticks") + "\n" +
    extractFunction(vendorSource, "agypReadMath") + "\nreturn agypReadMath;";
  return new Function(code)();
}

test("latex: basic formulas convert to MathML", () => {
  const r = E.latexToMathML("E = mc^2", false);
  assert.equal(r.ok, true);
  assert.match(r.mathml, /<math xmlns="http:\/\/www\.w3\.org\/1998\/Math\/MathML">/);
  assert.match(r.mathml, /<msup><mi>c<\/mi><mn>2<\/mn><\/msup>/);
  assert.match(r.mathml, /<annotation encoding="application\/x-tex">E = mc\^2<\/annotation>/);
  assert.doesNotMatch(r.mathml, /display="block"/);

  const d = E.latexToMathML("\\frac{a^2+b^2}{c^2} = \\sum_{i=1}^{n} x_i", true);
  assert.equal(d.ok, true, d.error);
  assert.match(d.mathml, /display="block"/);
  // mfrac / msqrt 等只接受单个子元素：多原子参数应包在 mrow 里
  assert.match(d.mathml, /<mfrac><mrow><msup><mi>a<\/mi><mn>2<\/mn><\/msup><mo>\+<\/mo><msup><mi>b<\/mi><mn>2<\/mn><\/msup><\/mrow><mrow><msup><mi>c<\/mi><mn>2<\/mn><\/msup><\/mrow><\/mfrac>/);
  assert.match(d.mathml, /<munderover><mo largeop="true" movablelimits="true">∑<\/mo>/);
});

test("latex: environments, accents, variants and delimiters", () => {
  const matrix = E.latexToMathML("\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}", true);
  assert.equal(matrix.ok, true, matrix.error);
  assert.match(matrix.mathml, /<mtable columnalign="center"><mtr><mtd><mi>a<\/mi><\/mtd><mtd><mi>b<\/mi><\/mtd><\/mtr><mtr><mtd><mi>c<\/mi><\/mtd><mtd><mi>d<\/mi><\/mtd><\/mtr><\/mtable>/);

  const cases = E.latexToMathML("f(x)=\\begin{cases} 1 & x>0 \\\\ 0 & x\\le 0 \\end{cases}", true);
  assert.equal(cases.ok, true, cases.error);
  assert.match(cases.mathml, /<mo>{<\/mo><mtable/);

  const root = E.latexToMathML("\\sqrt[3]{x} + \\sqrt{y}", false);
  assert.equal(root.ok, true, root.error);
  assert.match(root.mathml, /<mroot><mrow><mi>x<\/mi><\/mrow><mn>3<\/mn><\/mroot>/);
  assert.match(root.mathml, /<msqrt><mrow><mi>y<\/mi><\/mrow><\/msqrt>/);

  const bb = E.latexToMathML("\\mathbb{R}^n + \\mathcal{F}", false);
  assert.equal(bb.ok, true, bb.error);
  assert.match(bb.mathml, /ℝ/);
  assert.match(bb.mathml, /ℱ/);

  const del = E.latexToMathML("\\left( \\frac{1}{2} \\right)", false);
  assert.equal(del.ok, true, del.error);
  assert.match(del.mathml, /<mo stretchy="true">\(<\/mo>/);
  assert.match(del.mathml, /<mo stretchy="true">\)<\/mo>/);

  const text = E.latexToMathML("v = \\text{速度}", false);
  assert.equal(text.ok, true, text.error);
  assert.match(text.mathml, /<mtext>速度<\/mtext>/);

  const accent = E.latexToMathML("\\vec{F} = m\\ddot{x}", false);
  assert.equal(accent.ok, true, accent.error);
  assert.match(accent.mathml, /<mover accent="true">/);
});

test("latex: unknown command falls back cleanly (no exception, ok=false)", () => {
  const r = E.latexToMathML("\\ce{H2O}", true);
  assert.equal(r.ok, false);
  assert.equal(r.mathml, "");
  assert.match(r.error, /unsupported command/);
});

test("math scanner (vendored agypReadMath): inline, display, \\(..\\), \\[..\\]", () => {
  const readMath = loadMathScanner();
  const scan = (text) => readMath(text).map((m) => ({ ...m, slice: text.slice(m.start, m.end) }));

  const inline = scan("质能方程 $E=mc^2$ 结束");
  assert.equal(inline.length, 1);
  assert.deepEqual(inline[0], { start: 5, end: 13, tex: "E=mc^2", display: false, slice: "$E=mc^2$" });

  const display = scan("前 $$x^2 + y^2$$ 后");
  assert.equal(display.length, 1);
  assert.equal(display[0].slice, "$$x^2 + y^2$$");
  assert.equal(display[0].tex, "x^2 + y^2");
  assert.equal(display[0].display, true);

  const paren = scan("行内 \\(a+b\\) 与块 \\[c+d\\]");
  assert.deepEqual(paren.map((m) => [m.slice, m.tex, m.display]), [
    ["\\(a+b\\)", "a+b", false],
    ["\\[c+d\\]", "c+d", true],
  ]);

  const mixed = scan("$a$ 与 $$b$$ 和 \\(c\\) 与 \\[d\\]");
  assert.deepEqual(mixed.map((m) => [m.slice, m.display]), [
    ["$a$", false],
    ["$$b$$", true],
    ["\\(c\\)", false],
    ["\\[d\\]", true],
  ]);
});

test("math scanner: currency, code spans and escaped dollars are not math", () => {
  const readMath = loadMathScanner();
  assert.deepEqual(readMath("价格 $5 and $10 不是公式"), []);
  assert.deepEqual(readMath("\\$5 和 \\$10"), []);
  const code = "`$x$` 与 $y$";
  const hits = readMath(code);
  assert.equal(hits.length, 1);
  assert.equal(code.slice(hits[0].start, hits[0].end), "$y$");
  // 代码块内容（带换行）里的公式不应被当作行内公式：由块解析先切出 code 区域，不经过行内扫描
  const two = readMath("$a$ 与 `$not$` 与 $b$");
  assert.deepEqual(two.map((m) => m.tex), ["a", "b"]);
});

test("rich paste: KaTeX annotation TeX converts to $…$ / $$…$$ Markdown", () => {
  const toMd = new Function(extractFunction(vendorSource, "agypMathMarkdown") + "\nreturn agypMathMarkdown;")();
  assert.equal(toMd("h \\in \\{2\\%, 5\\%, 10\\%\\}", false), "$h \\in \\{2\\%, 5\\%, 10\\%\\}$");
  assert.equal(toMd("0.90\\times/1.00\\times/1.10\\times", false), "$0.90\\times/1.00\\times/1.10\\times$");
  assert.equal(toMd("  \\displaystyle x = \\frac{-b}{2a} ", true), "$$\\displaystyle x = \\frac{-b}{2a}$$");
  assert.equal(toMd("a\nb", false), "$a b$");
  assert.equal(toMd("\\$5", false), "\\(\\$5\\)");
  assert.equal(toMd("\\$5", true), "\\[\\$5\\]");
  assert.equal(toMd("", false), "");
  // mdInline 对 MathML 的处理（HTML 解析后的 MathML tagName 为小写，需统一大写再判）
  assert.match(vendorSource, /String\(c\.tagName \|\| ""\)\.toUpperCase\(\)/);
  assert.match(vendorSource, /tag === "MATH"/);
  assert.match(vendorSource, /tag === "ANNOTATION"/);
  assert.match(vendorSource, /\\bkatex-html\\b/);
  assert.match(vendorSource, /application\\\/x-tex/);
  const up = fs.readFileSync(path.join(root, "vendor/dsh-composer-live/UPSTREAM.md"), "utf8");
  assert.match(up, /KaTeX \/ MathML-aware rich paste/);
  // 转换出的 Markdown 公式能被阅读层扫描为 formula（无重复拍扁文本）
  const readMath = loadMathScanner();
  const md = "更新 " + toMd("h \\in \\{2\\%, 5\\%, 10\\%\\}", false) + " 与 " + toMd("0.90\\times/1.00\\times/1.10\\times", false);
  assert.deepEqual(readMath(md).map((m) => m.tex), ["h \\in \\{2\\%, 5\\%, 10\\%\\}", "0.90\\times/1.00\\times/1.10\\times"]);
});

test("lifecycle: re-injection discards stale reading view/caret and clears per-card state", () => {
  assert.match(vendorSource, /const AGYP_OWNER = \{\};/);
  assert.match(vendorSource, /view\.__agypOwner = AGYP_OWNER;/);
  assert.match(vendorSource, /caret\.__agypOwner = AGYP_OWNER;/);
  assert.match(vendorSource, /epoch\.__agypOwner !== AGYP_OWNER/);
  assert.match(vendorSource, /readCaret\.__agypOwner !== AGYP_OWNER/);
  assert.match(vendorSource, /if \(epoch && !readCaret\)/);
  assert.match(vendorSource, /card\.__dshClReading = null/);
  assert.match(vendorSource, /card\.__dshClReadCaret = null/);
  assert.match(vendorSource, /card\.__dshClRowCache/);
  const up = fs.readFileSync(path.join(root, "vendor/dsh-composer-live/UPSTREAM.md"), "utf8");
  assert.match(up, /Re-injection \/ re-enable lifecycle/);
  assert.match(up, /AGYP_OWNER/);
});

test("bundle: page injection embeds tex engine + vendored dsh-composer-live + adapter", () => {
  const script = buildPageInjectionScript();
  assert.equal(buildPageInjectionScript(), script, "bundle is cached");
  assert.ok(script.includes('__AGYP_VERSION = "' + PAGE_SCRIPT_VERSION + '"'));
  assert.ok(script.includes("AgyPreviewEngine"));
  assert.ok(script.includes("__ModuleLoader__"));
  assert.ok(script.includes(vendorSource), "vendored client embedded verbatim");
  assert.ok(script.includes("window.__agypInstance = api"));
  assert.equal(typeof PAGE_SCRIPT_VERSION, "string");
  // 可直接被 Runtime.evaluate / <script> 执行：语法可解析且不含 ESM import/export
  assert.doesNotThrow(() => new Function(script));
  assert.doesNotMatch(script.replace(/\/\*[\s\S]*?\*\//g, ""), /^\s*(import|export)\s/m);

  // Antigravity 适配标记
  assert.match(vendorSource, /const CARD_SEL = "\.surface-composer-card"/);
  assert.match(vendorSource, /const INPUT_SEL = '\[data-lexical-editor="true"\]\[contenteditable="true"\]'/);
  assert.match(vendorSource, /const SCROLL_SEL = "\.dsh-cl-reading"/);
  assert.match(vendorSource, /dsh-cl-reading-math/);
  assert.match(vendorSource, /agypBlockMath/);
  assert.ok((vendorSource.match(/\[agyp-port\]/g) || []).length >= 6);
});

test("vendor: upstream provenance, license and attribution are kept", () => {
  const upstream = fs.readFileSync(path.join(root, "vendor/dsh-composer-live/UPSTREAM.md"), "utf8");
  assert.match(upstream, /github\.com\/zeusxx\/dsh-composer-live/);
  assert.match(upstream, /f1461413c742001823390601cd43fe263e57fb66/);
  const vendorLicense = fs.readFileSync(path.join(root, "vendor/dsh-composer-live/LICENSE"), "utf8");
  assert.match(vendorLicense, /MIT License/);
  assert.match(vendorLicense, /dsh-composer-live contributors \(zeusxx\)/);
  const license = fs.readFileSync(path.join(root, "LICENSE"), "utf8");
  assert.match(license, /^MIT License/);
  assert.match(license, /Copyright \(c\) 2026 dsh-composer-live contributors \(zeusxx\)/);
  assert.match(license, /Copyright \(c\) 2026 composer-md-preview contributors/);
  const notice = fs.readFileSync(path.join(root, "NOTICE.md"), "utf8");
  assert.match(notice, /zeusxx\/dsh-composer-live/);
  assert.match(notice, /f1461413c742001823390601cd43fe263e57fb66/);
  assert.match(notice, /antigravity-azure-drop/);
  assert.match(notice, /A16Nights/);
});

test("plugin manifest, sidecar files and README references are consistent", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "plugin.json"), "utf8"));
  assert.equal(manifest.name, "composer-md-preview");
  assert.match(manifest.name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
  assert.equal(manifest.version, PAGE_SCRIPT_VERSION);
  assert.ok(fs.existsSync(path.join(root, manifest.logo)));
  assert.doesNotMatch(manifest.description, /浮层|标签页|浮现/);
  const sidecar = JSON.parse(fs.readFileSync(path.join(root, "sidecars", "preview", "sidecar.json"), "utf8"));
  assert.equal(sidecar.command, "node");
  assert.deepEqual(sidecar.args, ["server.mjs"]);
  assert.ok(fs.existsSync(path.join(root, "sidecars", "preview", "server.mjs")));
  assert.ok(fs.existsSync(path.join(root, "sidecars", "preview", "index.html")));
  const market = JSON.parse(fs.readFileSync(path.join(root, "agy-market.json"), "utf8"));
  assert.equal(market.schemaVersion, 1);
  // README 中引用的本地截图/文件存在
  const readme = fs.readFileSync(path.join(root, "README.md"), "utf8");
  for (const m of readme.matchAll(/\]\(((?:assets|lib|vendor|sidecars|tests)\/[^)#]+)\)/g)) {
    assert.ok(fs.existsSync(path.join(root, m[1])), "README references missing file: " + m[1]);
  }
});
