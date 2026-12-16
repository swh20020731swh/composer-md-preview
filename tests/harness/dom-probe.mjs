// 只读探测：打印正在运行的 Antigravity 输入框附近的 DOM 骨架（文本一律脱敏为长度）
import { discoverCdpPort } from "../../lib/cdp-injector.mjs";

const info = discoverCdpPort();
const targets = await (await fetch(`http://127.0.0.1:${info.port}/json/list`)).json();
const pages = targets.filter((t) => t.type === "page" && /^https?:\/\/(127\.0\.0\.1|localhost):/i.test(t.url || ""));

const EXPR = `(function(){
  var ed = document.querySelector('[data-lexical-editor="true"][contenteditable="true"]');
  if (!ed) return { error: "no editor" };
  var card = ed.closest('.surface-composer-card') || ed.closest('.surface-composer') || ed;
  function desc(el) {
    if (el.nodeType === 3) { var t = el.nodeValue || ''; return '#text(' + t.length + ')' + (t.trim() ? '[' + JSON.stringify(t.slice(0, 6)) + ']' : ''); }
    if (el.nodeType !== 1) return '';
    var a = [];
    for (var i = 0; i < el.attributes.length; i++) {
      var at = el.attributes[i];
      if (/^data-|^(class|role|contenteditable|aria-label|style|id)$/.test(at.name)) a.push(at.name + '=' + JSON.stringify(at.value.length > 90 ? at.value.slice(0, 90) + '…' : at.value));
    }
    return el.tagName.toLowerCase() + (a.length ? ' ' + a.join(' ') : '');
  }
  function tree(el, depth, maxDepth, maxKids) {
    var pad = '  '.repeat(depth);
    var out = pad + desc(el) + '\\n';
    if (depth >= maxDepth) return out;
    var kids = el.childNodes;
    var shown = 0;
    for (var i = 0; i < kids.length; i++) {
      if (shown >= maxKids) { out += pad + '  …(' + (kids.length - shown) + ' more)\\n'; break; }
      out += tree(kids[i], depth + 1, maxDepth, maxKids);
      shown++;
    }
    return out;
  }
  var chain = [];
  for (var p = ed; p && p !== document.body && chain.length < 9; p = p.parentElement) chain.push(desc(p));
  var cs = getComputedStyle(ed);
  var cardCs = getComputedStyle(card);
  var er = ed.getBoundingClientRect(), cr = card.getBoundingClientRect();
  return {
    chain: chain,
    cardOuterLen: card.outerHTML.length,
    editorTree: tree(ed, 0, 7, 8),
    cardTree: tree(card, 0, 5, 10),
    editorStyle: { font: cs.font, lineHeight: cs.lineHeight, padding: cs.padding, whiteSpace: cs.whiteSpace, wordBreak: cs.wordBreak, color: cs.color, background: cs.backgroundColor, caretColor: cs.caretColor, minHeight: cs.minHeight, maxHeight: cs.maxHeight, overflowY: cs.overflowY, display: cs.display, position: cs.position },
    cardStyle: { width: cr.width, height: cr.height, background: cardCs.backgroundColor, borderRadius: cardCs.borderRadius, border: cardCs.border, boxShadow: cardCs.boxShadow, padding: cardCs.padding, position: cardCs.position },
    editorRect: { x: er.x, y: er.y, w: er.width, h: er.height },
    cardRect: { x: cr.x, y: cr.y, w: cr.width, h: cr.height },
    editorClasses: ed.className,
    lexicalProps: Object.keys(ed.__lexicalEditor || {}).slice(0, 40),
    configNamespace: (ed.__lexicalEditor && ed.__lexicalEditor._config && ed.__lexicalEditor._config.namespace) || null,
    activeTag: document.activeElement ? document.activeElement.tagName : null,
    bodyDark: getComputedStyle(document.body).backgroundColor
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
  const v = result.result?.result?.value || result;
  console.log(JSON.stringify(v, null, 1));
}
