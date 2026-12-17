// 在正在运行的 Antigravity 中注入并验证输入框实时排版引擎（只输出元数据，不打印用户的输入内容）。
// 用法：node tests/harness/live-check.mjs            —— 只注入 + 读取状态
//       AGYP_LIVE_TYPE=1 node tests/harness/live-check.mjs —— 输入框为空时临时键入一段样例验证渲染与复制，再清空还原
import { AgypInjector } from "../../lib/cdp-injector.mjs";

const TYPE_TEST = process.env.AGYP_LIVE_TYPE === "1";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const EXPR = `(async function(){
  if (!window.__agypInstance) return { error: "not-injected" };
  await new Promise(function(r){ setTimeout(r, 250); });
  var api = window.__agypInstance;
  var st = api.getState();
  var dbg = window.__agypLiveDebug ? window.__agypLiveDebug() : null;
  var card = document.querySelector(".surface-composer-card");
  var input = card ? card.querySelector('[data-lexical-editor="true"][contenteditable="true"]') : null;
  var tb = document.querySelector(".dsh-cl-toolbar");
  var reading = input && input.parentElement ? input.parentElement.querySelector(".dsh-cl-reading") : null;
  var rect = function(el){ if(!el) return null; var r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; };
  var cs = getComputedStyle(document.documentElement);
  var tbRect = rect(tb), cardRect = rect(card);
  return {
    injected: true,
    version: st.version,
    engine: st.engine,
    state: st,
    mountError: dbg ? dbg.lastError : null,
    hasExports: dbg ? !!dbg.exports : null,
    card: cardRect,
    toolbar: tbRect,
    input: rect(input),
    reading: rect(reading),
    toolbarAboveCard: !!(tb && card && tbRect.y + tbRect.h <= cardRect.y + 1 && (tb.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING)),
    toolbarWidthMatchesCard: !!(tb && card && Math.abs(tbRect.w - cardRect.w) < 2),
    toolbarButtons: Array.from(document.querySelectorAll(".dsh-cl-toolbar [data-cl]")).map(function(b){ return b.getAttribute("data-cl"); }),
    inputTextLength: input ? (input.innerText || "").replace(/\\u200b/g, "").trim().length : null,
    inputHasHostClass: !!(input && input.classList.contains("dsh-cl-host")),
    readingHidden: reading ? reading.hidden : null,
    oldPanelGone: !document.querySelector("#agyp-root"),
    bodyClasses: Array.from(document.body.classList).filter(function(c){ return /^(dsh-cl|theme-)/.test(c); }),
    themeVars: { ink: cs.getPropertyValue("--dsh-cl-ink").trim(), block: cs.getPropertyValue("--dsh-cl-block").trim(), link: cs.getPropertyValue("--dsh-cl-link").trim() },
    cardBg: card ? getComputedStyle(card).backgroundColor : null,
    hasEngineStyle: !!document.getElementById("dsh-composer-live-style"),
    hasAdapterStyle: !!document.getElementById("agyp-live-adapter-style"),
    hasMathCss: (function(){ var s = document.getElementById("agyp-live-adapter-style"); return !!(s && s.textContent.indexOf("dsh-cl-reading-math") !== -1); })()
  };
})()`;

const TYPE_EXPR = `(function(){
  var input = document.querySelector('.surface-composer-card [data-lexical-editor="true"][contenteditable="true"]');
  var card = document.querySelector(".surface-composer-card");
  var reading = input && input.parentElement ? input.parentElement.querySelector(".dsh-cl-reading") : null;
  var api = window.__agypInstance;
  return {
    state: api ? api.getState() : null,
    srcLen: input ? (input.innerText || "").replace(/\\u200b/g, "").length : null,
    srcHasTex: !!(input && input.innerText.indexOf("$E=mc^2$") !== -1),
    readingVisible: !!(reading && !reading.hidden),
    mathNodes: card ? card.querySelectorAll(".dsh-cl-reading-math math").length : 0,
    strongNodes: card ? card.querySelectorAll(".dsh-cl-reading strong").length : 0,
    activeIsInput: document.activeElement === input,
    selectionTextLen: (window.getSelection() && window.getSelection().toString() || "").length,
    selectionHasTex: (window.getSelection() && window.getSelection().toString() || "").indexOf("$E=mc^2$") !== -1
  };
})()`;

const inj = new AgypInjector();
const status = await inj.pollNow({ forceReinject: true });
await sleep(500);
console.log("CDP", JSON.stringify({
  connected: status.connected,
  pageCount: status.pageCount,
  scriptVersion: status.scriptVersion,
  lastError: status.lastError,
  pages: status.pages.map((p) => ({ title: p.title, version: p.version, lastError: p.lastError }))
}));

for (const sess of inj.sessions.values()) {
  const ws = new WebSocket(sess.wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error("ws error")); });
  let seq = 1;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    const cb = pending.get(m.id);
    if (cb) { pending.delete(m.id); cb(m); }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = seq++;
    pending.set(id, (m) => (m.error ? reject(new Error(m.error.message || "CDP error")) : resolve(m.result)));
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evalp = async (expression) => {
    const res = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (res && res.exceptionDetails) throw new Error(res.exceptionDetails.text || "eval failed");
    return res && res.result ? res.result.value : undefined;
  };
  const out = await evalp(EXPR);

  if (TYPE_TEST && out && out.injected && out.inputTextLength === 0) {
    const sample = "预览测试 $E=mc^2$ **加粗**";
    const focused = await evalp(`(function(){ var i = document.querySelector('.surface-composer-card [data-lexical-editor="true"][contenteditable="true"]'); if (!i) return false; i.focus(); return document.activeElement === i; })()`);
    await send("Input.insertText", { text: sample });
    await sleep(1200);
    const typed = await evalp(TYPE_EXPR);
    typed.focused = focused;
    typed.sampleLength = sample.length;
    // 复制验证：Ctrl+A 全选 → 读原生选区文本 → 再 Backspace 清空还原
    const key = (type, keyName, code, vk, modifiers = 0) =>
      send("Input.dispatchKeyEvent", { type, key: keyName, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers });
    await key("rawKeyDown", "a", "KeyA", 65, 2);
    await key("keyUp", "a", "KeyA", 65, 2);
    await sleep(300);
    typed.selection = await evalp(`(function(){ var s = window.getSelection(); return { len: s ? s.toString().length : 0, hasTex: !!s && s.toString().indexOf("$E=mc^2$") !== -1 }; })()`);
    await key("rawKeyDown", "Backspace", "Backspace", 8, 0);
    await key("keyUp", "Backspace", "Backspace", 8, 0);
    await sleep(800);
    let after = await evalp(TYPE_EXPR);
    if (after.srcLen) {
      // 兜底：execCommand 全选删除
      await evalp(`(function(){ var i = document.querySelector('.surface-composer-card [data-lexical-editor="true"][contenteditable="true"]'); if (!i) return; i.focus(); document.execCommand("selectAll"); document.execCommand("delete"); })()`);
      await sleep(600);
      after = await evalp(TYPE_EXPR);
    }
    out.typeTest = typed;
    out.afterCleanup = { srcLen: after.srcLen, readingVisible: after.readingVisible, state: after.state && { readingOn: after.state.readingOn, readingVisible: after.state.readingVisible, native: after.state.native } };
  }
  ws.close();
  console.log("LIVE", JSON.stringify(out, null, 2));
}
inj.stop();
