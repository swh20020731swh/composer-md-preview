/*!
 * 墨览（composer-md-preview）— Antigravity 适配层（page-client）
 *
 * 在页面里加载随插件内置的 dsh-composer-live（MIT，vendor/dsh-composer-live/client.js，
 * 已做 Antigravity 选择器与 LaTeX 公式适配），把 Antigravity 的 Lexical 输入框变成
 * 「打 Markdown 边打边排版 / 公式实时渲染」的阅读式输入框。
 *
 * 本文件在 page-script.mjs 拼出的注入 bundle 内运行：
 *   - 外部作用域已有 __AGYP_VERSION、__agypDef（vendor 模块定义）、AgyPreviewEngine（agyp-tex.js）。
 *   - 负责：主题变量映射（Antigravity 主题 → dsh-cl-* 变量）、阅读层滚动/公式样式、
 *     挂载/卸载引擎、对外暴露 window.__agypInstance（供 Sidecar 与测试调用）。
 */
(function () {
  "use strict";

  var VERSION = typeof __AGYP_VERSION === "string" ? __AGYP_VERSION : "0.0.0";
  var ADAPTER_STYLE_ID = "agyp-live-adapter-style";
  var ENGINE_NAME = "dsh-composer-live";

  // 重复注入（重新 enabled / Page.addScriptToEvaluateOnNewDocument）时先销毁旧实例
  try {
    if (window.__agypInstance && typeof window.__agypInstance.destroy === "function") {
      window.__agypInstance.destroy();
    }
  } catch (e) {}

  var state = {
    mounted: false,
    disposed: false,
    cleanup: null,
    exports: null,
    lastError: "",
    bootTimer: 0
  };

  // ------------------------------------------------------------------ 样式
  var ADAPTER_CSS = [
    // Antigravity 主题变量（--color-foreground / --link / --card ...，随 .theme-light/.theme-dark 自动切换）
    // 映射到 dsh-composer-live 期望的 --dsh-cl-* 变量。
    ":root{",
    "--dsh-cl-ink:var(--color-foreground,var(--foreground,#0a0a0c));",
    "--dsh-cl-heading:var(--dsh-cl-ink);",
    "--dsh-cl-secondary:var(--color-muted-foreground,var(--muted-foreground,#71717a));",
    "--dsh-cl-link:var(--link,var(--color-link,var(--primary,#2f75c3)));",
    "--dsh-cl-card-bg:var(--card,var(--color-card,Canvas));",
    "--dsh-cl-control-bg:var(--dsh-cl-card-bg);",
    "--dsh-cl-control-fg:var(--dsh-cl-secondary);",
    "--dsh-cl-control-edge:var(--border,var(--color-border,rgba(128,128,128,.25)));",
    "--dsh-cl-control-shadow:0 4px 14px rgba(0,0,0,.12);",
    "--dsh-cl-inline-bg:var(--color-secondary,var(--secondary,rgba(128,128,128,.12)));",
    "--dsh-cl-inline-fg:var(--dsh-cl-ink);",
    "--dsh-cl-inline-edge:var(--border,var(--color-border,transparent));",
    "--dsh-cl-block:var(--editor-code-block-background,var(--color-secondary,var(--secondary,rgba(128,128,128,.08))));",
    "--dsh-cl-block-edge:var(--border,var(--color-border,rgba(128,128,128,.18)));",
    "--dsh-cl-banner:var(--color-secondary,var(--secondary,rgba(128,128,128,.1)));",
    "--dsh-cl-caption:var(--dsh-cl-secondary);",
    "--dsh-cl-code-ink:var(--dsh-cl-ink);",
    "--dsh-cl-quote-bg:color-mix(in srgb,var(--dsh-cl-link) 7%,transparent);",
    "--dsh-cl-quote-edge:var(--dsh-cl-link);",
    "--dsh-cl-quote-fg:var(--dsh-cl-ink);",
    "--dsh-cl-rule:var(--border,var(--color-border,rgba(128,128,128,.25)));",
    "--dsh-cl-selection-bg:var(--editor-selection-background,var(--color-selection-background,rgba(47,117,195,.34)));",
    "--dsh-cl-selection-fg:var(--dsh-cl-ink);",
    "--dsh-cl-marker:var(--dsh-cl-secondary);",
    "--dsh-cl-check:var(--dsh-cl-link);",
    "--dsh-cl-head:var(--color-secondary,var(--secondary,rgba(128,128,128,.1)));",
    "--dsh-cl-table-rule:var(--border,var(--color-border,rgba(128,128,128,.22)));",
    "--dsh-cl-row-rule:var(--border,var(--color-border,rgba(128,128,128,.16)));",
    "--dsh-cl-tok-kw:var(--link,var(--primary,#2f75c3));",
    "--dsh-cl-tok-str:var(--success,#58983f);",
    "--dsh-cl-tok-com:var(--dsh-cl-secondary);",
    "--dsh-cl-tok-num:var(--warning,#ac830b);",
    "--dsh-cl-tok-fn:var(--primary,#2f75c3);",
    "--dsh-cl-tok-lit:var(--color-error,#d33);",
    "--dsh-cl-code-font:ui-monospace,SFMono-Regular,Menlo,Consolas,'Liberation Mono',monospace;",
    "}",

    // 阅读排版层：占据原输入框位置并自带滚动（对应 Antigravity 编辑器 max-h-[300px] overflow-y-auto）
    "body .dsh-cl-reading{max-height:300px;overflow-y:auto;overflow-x:hidden;font-family:inherit !important;color:var(--dsh-cl-ink,currentColor);}",
    "body .dsh-cl-reading.dsh-cl-expanded{max-height:70vh !important;height:70vh !important;}",
    "body .dsh-cl-reading ::selection{background:var(--dsh-cl-selection-bg);color:var(--dsh-cl-selection-fg);}",
    "body .dsh-cl-reading .dsh-cl-reading-blank{min-height:.5em;}",

    // LaTeX 公式（MathML）：内联与块级
    "body .dsh-cl-reading-math{display:inline-block;vertical-align:middle;font-family:'Cambria Math','STIX Two Math','Latin Modern Math',serif;font-size:1.06em;line-height:1.2;padding:0 .12em;color:var(--dsh-cl-ink,currentColor);white-space:normal;}",
    "body .dsh-cl-reading-math math{font-size:1em;}",
    "body .dsh-cl-reading-math.dsh-cl-reading-math-block{display:block;margin:.55em 0;padding:.12em 0;text-align:center;overflow-x:auto;overflow-y:hidden;}",
    "body .dsh-cl-reading-math.dsh-cl-reading-math-raw{font-family:ui-monospace,Consolas,monospace;font-size:.9em;color:var(--dsh-cl-link);background:var(--dsh-cl-inline-bg);border-radius:4px;padding:0 .25em;}",

    // 工具栏适配：与卡片同宽、紧凑；按钮沿用 Antigravity 主题色
    "body .dsh-cl-toolbar{font-family:inherit;margin:0 0 4px;}",
    "body .dsh-cl-toolbar .dsh-cl-btn{width:25px;height:25px;border-radius:7px;}",
    "body .dsh-cl-toolbar .dsh-cl-btn svg{width:14px;height:14px;}"
  ].join("\n");

  function ensureStyle() {
    var el = document.getElementById(ADAPTER_STYLE_ID);
    if (!el) {
      el = document.createElement("style");
      el.id = ADAPTER_STYLE_ID;
      el.textContent = ADAPTER_CSS;
      (document.head || document.documentElement).appendChild(el);
    }
  }

  function removeStyle() {
    var el = document.getElementById(ADAPTER_STYLE_ID);
    if (el) el.remove();
  }

  // ------------------------------------------------------------------ 引擎生命周期
  function getDef() {
    try {
      return typeof __agypDef !== "undefined" ? __agypDef : null;
    } catch (e) {
      return null;
    }
  }

  function fakeRequire(name) {
    // vendor 仅在 watchMarkdownPalette 里 require react / dsh 组件（try/catch 包裹）。
    // Antigravity 页面没有这些模块：抛错即跳过 DSH 调色板采样，由本适配层的 CSS 变量接管配色。
    throw new Error("agyp: module unavailable: " + name);
  }

  function mount() {
    if (state.disposed || state.mounted) return getState();
    var def = getDef();
    if (!def || typeof def.factory !== "function") {
      state.lastError = "vendor client missing";
      return getState();
    }
    if (!document.body) return getState();
    ensureStyle();
    try {
      if (!state.exports) {
        state.exports = def.factory(fakeRequire);
      }
      var ex = state.exports;
      if (!ex || typeof ex.apply !== "function") throw new Error("vendor exports.apply missing");
      var disposers = [];
      ex.apply({
        effect: function (fn) {
          var dispose = fn();
          if (typeof dispose === "function") disposers.push(dispose);
        }
      });
      state.cleanup = function () {
        for (var i = disposers.length - 1; i >= 0; i--) {
          try { disposers[i](); } catch (e) {}
        }
      };
      state.mounted = true;
      state.lastError = "";
    } catch (err) {
      state.lastError = String((err && err.stack) || err);
      try { if (state.cleanup) state.cleanup(); } catch (e) {}
      state.cleanup = null;
      state.mounted = false;
      removeStyle();
      try { console.error("[composer-md-preview] mount failed:", err); } catch (e2) {}
    }
    return getState();
  }

  function unmount() {
    if (state.cleanup) {
      try { state.cleanup(); } catch (e) {}
    }
    state.cleanup = null;
    state.mounted = false;
    removeStyle();
    try {
      document.body.classList.remove("dsh-cl-light");
      document.body.style.removeProperty("--dsh-cl-fallback-card-bg");
      delete document.body.__dshClCardBg;
    } catch (e) {}
    return getState();
  }

  function getState() {
    var card = document.querySelector(".surface-composer-card");
    var input = card ? card.querySelector('[data-lexical-editor="true"][contenteditable="true"]') : null;
    var reading = input && input.parentElement ? input.parentElement.querySelector(".dsh-cl-reading") : null;
    var parent = input ? input.parentElement : null;
    return {
      version: VERSION,
      engine: ENGINE_NAME,
      active: state.mounted,
      connected: !!(card && input),
      toolbar: !!document.querySelector(".dsh-cl-toolbar"),
      readingOn: !!(parent && parent.classList.contains("dsh-cl-reading-on")),
      readingVisible: !!(reading && !reading.hidden),
      host: !!(input && input.classList.contains("dsh-cl-host")),
      native: !!(input && input.classList.contains("dsh-cl-native")),
      lastError: state.lastError
    };
  }

  function triggerRender() {
    // 让引擎下一帧重算（伪造一次 window resize 即可命中它的 onResize → scheduleRender(true)）
    try { window.dispatchEvent(new Event("resize")); } catch (e) {}
    return getState();
  }

  var api = {
    version: VERSION,
    engine: ENGINE_NAME,
    open: function () { return mount(); },
    close: function () { return unmount(); },
    toggle: function () {
      if (state.mounted) unmount();
      else mount();
      return getState();
    },
    render: triggerRender,
    getState: getState,
    destroy: function () {
      state.disposed = true;
      if (state.bootTimer) { clearTimeout(state.bootTimer); state.bootTimer = 0; }
      try { document.removeEventListener("DOMContentLoaded", onReady); } catch (e) {}
      unmount();
      try { if (window.__agypLiveDebug) delete window.__agypLiveDebug; } catch (e) {}
      if (window.__agypInstance === api) window.__agypInstance = null;
    }
  };

  function onReady() {
    if (state.disposed || state.mounted) return;
    mount();
  }

  window.__agypInstance = api;
  // 调试钩子（测试用：读取 vendor 导出的纯函数）
  window.__agypLiveDebug = function () {
    return {
      mounted: state.mounted,
      lastError: state.lastError,
      exports: state.exports,
      state: getState()
    };
  };

  // document-start 注入（Page.addScriptToEvaluateOnNewDocument）时正文还没解析，等 DOM 就绪再挂载。
  if (document.body) {
    mount();
  } else if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", onReady, { once: true });
  } else {
    state.bootTimer = setTimeout(onReady, 200);
  }
})();
