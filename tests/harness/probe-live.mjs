// 只读探测：连接正在运行的 Antigravity 页面，检查输入框、预览实例等是否存在（不修改任何页面状态）
import { discoverCdpPort } from "../../lib/cdp-injector.mjs";

const info = discoverCdpPort();
if (!info.port) {
  console.log("no CDP port");
  process.exit(0);
}
const targets = await (await fetch(`http://127.0.0.1:${info.port}/json/list`)).json();
const pages = targets.filter((t) => t.type === "page" && /^https?:\/\/(127\.0\.0\.1|localhost):/i.test(t.url || ""));
console.log("PORT", info.port, "PAGES", pages.length);
const EXPR = `(function(){
  var eds = Array.from(document.querySelectorAll('[data-lexical-editor="true"][contenteditable="true"]'));
  return {
    url: location.href,
    title: document.title,
    ready: document.readyState,
    editorCount: eds.length,
    editors: eds.slice(0,4).map(function(e){ return { aria: e.getAttribute('aria-label')||'', rect: (function(r){return {x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)}})(e.getBoundingClientRect()), visible: !!(e.offsetWidth||e.offsetHeight), hasLex: !!(e.__lexicalEditor) }; }),
    cardSel: !!document.querySelector('.surface-composer-card'),
    cardRect: (function(){var c=document.querySelector('.surface-composer-card'); if(!c) return null; var r=c.getBoundingClientRect(); return {x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)};})(),
    agyp: !!(window.__agypInstance),
    agypState: window.__agypInstance ? window.__agypInstance.getState() : null,
    toggle: !!document.querySelector('#agyp-toggle'),
    rootChildren: document.body ? document.body.children.length : 0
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
  console.log("PAGE", JSON.stringify(p.title), "->", JSON.stringify(result.result?.result?.value || result));
}
