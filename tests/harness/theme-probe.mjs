// 只读探测：Antigravity 主题变量与聊天区 Markdown 元素的计算样式（用于给移植版配色）
import { discoverCdpPort } from "../../lib/cdp-injector.mjs";

const info = discoverCdpPort();
const targets = await (await fetch(`http://127.0.0.1:${info.port}/json/list`)).json();
const pages = targets.filter((t) => t.type === "page" && /^https?:\/\/(127\.0\.0\.1|localhost):/i.test(t.url || ""));

const EXPR = `(function(){
  var rootCS = getComputedStyle(document.documentElement);
  var vars = {};
  for (var i = 0; i < rootCS.length; i++) {
    var p = rootCS[i];
    if (!p.startsWith('--')) continue;
    if (!/(color|bg|background|foreground|border|muted|secondary|accent|primary|link|card|popover|input|ring|sidebar|chart|destructive|success|warning|code|markdown|text)/i.test(p)) continue;
    var v = rootCS.getPropertyValue(p).trim();
    if (v && v.length < 80) vars[p] = v;
  }
  var ed = document.querySelector('[data-lexical-editor="true"][contenteditable="true"]');
  var card = document.querySelector('.surface-composer-card');
  var bodyCS = getComputedStyle(document.body);
  var sample = (sel) => { var el = document.querySelector(sel); if (!el) return null; var cs = getComputedStyle(el); return { color: cs.color, bg: cs.backgroundColor, border: cs.borderTopColor, font: cs.fontSize + '/' + cs.lineHeight }; };
  var chatRoot = document.querySelector('main') || document.body;
  var a = chatRoot.querySelector('a[href]');
  return {
    colorScheme: rootCS.colorScheme, htmlClass: document.documentElement.className, bodyClass: document.body.className,
    body: { color: bodyCS.color, bg: bodyCS.backgroundColor },
    vars: vars,
    samples: { p: sample('main p'), code: sample('main code'), pre: sample('main pre'), blockquote: sample('main blockquote'), a: a ? { color: getComputedStyle(a).color, bg: getComputedStyle(a).backgroundColor } : null, table: sample('main table'), th: sample('main th') },
    cardSamples: sample('.surface-composer-card'),
    editorFont: ed ? getComputedStyle(ed).font : null,
    composerParent: card && card.parentElement ? { tag: card.parentElement.tagName, id: card.parentElement.id, cls: card.parentElement.className, childCount: card.parentElement.children.length } : null
  };
})()`;

for (const p of pages) {
  const ws = new WebSocket(p.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error("ws error")); });
  const result = await new Promise((resolve) => {
    ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id === 1) resolve(m); };
    ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression: EXPR, returnByValue: true } }));
  });
  ws.close();
  console.log(JSON.stringify(result.result?.result?.value || result, null, 1));
}
