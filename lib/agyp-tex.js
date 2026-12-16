/*!
 * agyp-tex.js — 轻量 LaTeX → MathML(语义) 转换器
 * 零依赖，浏览器与 Node 通用；挂在 globalThis.AgyPreviewEngine.latexToMathML。
 * 遇到不认识的命令会抛错，由调用方回退为原始 TeX 文本，保证公式不会散架。
 */
(function (root) {
  "use strict";
  const NS = (root.AgyPreviewEngine = root.AgyPreviewEngine || {});

  function escapeHtml(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function escAttr(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function texError(msg) {
    const e = new Error(msg);
    e.texError = true;
    return e;
  }

  // 符号表：[MathML 标签, 字符]
  const SYM = {
    // 希腊字母
    alpha: ["mi", "α"], beta: ["mi", "β"], gamma: ["mi", "γ"], delta: ["mi", "δ"],
    epsilon: ["mi", "ϵ"], varepsilon: ["mi", "ε"], zeta: ["mi", "ζ"], eta: ["mi", "η"],
    theta: ["mi", "θ"], vartheta: ["mi", "ϑ"], iota: ["mi", "ι"], kappa: ["mi", "κ"],
    lambda: ["mi", "λ"], mu: ["mi", "μ"], nu: ["mi", "ν"], xi: ["mi", "ξ"],
    omicron: ["mi", "ο"], pi: ["mi", "π"], varpi: ["mi", "ϖ"], rho: ["mi", "ρ"],
    varrho: ["mi", "ϱ"], sigma: ["mi", "σ"], varsigma: ["mi", "ς"], tau: ["mi", "τ"],
    upsilon: ["mi", "υ"], phi: ["mi", "ϕ"], varphi: ["mi", "φ"], chi: ["mi", "χ"],
    psi: ["mi", "ψ"], omega: ["mi", "ω"],
    Gamma: ["mi", "Γ"], Delta: ["mi", "Δ"], Theta: ["mi", "Θ"], Lambda: ["mi", "Λ"],
    Xi: ["mi", "Ξ"], Pi: ["mi", "Π"], Sigma: ["mi", "Σ"], Upsilon: ["mi", "Υ"],
    Phi: ["mi", "Φ"], Psi: ["mi", "Ψ"], Omega: ["mi", "Ω"],
    // 运算符与关系
    cdot: ["mo", "⋅"], times: ["mo", "×"], div: ["mo", "÷"], pm: ["mo", "±"], mp: ["mo", "∓"],
    ast: ["mo", "∗"], star: ["mo", "⋆"], circ: ["mo", "∘"], bullet: ["mo", "∙"],
    oplus: ["mo", "⊕"], ominus: ["mo", "⊖"], otimes: ["mo", "⊗"], oslash: ["mo", "⊘"], odot: ["mo", "⊙"],
    le: ["mo", "≤"], leq: ["mo", "≤"], ge: ["mo", "≥"], geq: ["mo", "≥"], ne: ["mo", "≠"], neq: ["mo", "≠"],
    approx: ["mo", "≈"], equiv: ["mo", "≡"], sim: ["mo", "∼"], simeq: ["mo", "≃"], cong: ["mo", "≅"],
    propto: ["mo", "∝"], ll: ["mo", "≪"], gg: ["mo", "≫"], prec: ["mo", "≺"], succ: ["mo", "≻"],
    preceq: ["mo", "⪯"], succeq: ["mo", "⪰"], subset: ["mo", "⊂"], supset: ["mo", "⊃"],
    subseteq: ["mo", "⊆"], supseteq: ["mo", "⊇"], subsetneq: ["mo", "⊊"], supsetneq: ["mo", "⊋"],
    in: ["mo", "∈"], notin: ["mo", "∉"], ni: ["mo", "∋"], owns: ["mo", "∋"], mid: ["mo", "∣"],
    nmid: ["mo", "∤"], parallel: ["mo", "∥"], perp: ["mo", "⊥"], vdash: ["mo", "⊢"], dashv: ["mo", "⊣"],
    models: ["mo", "⊨"], doteq: ["mo", "≐"],
    // 集合、逻辑
    cup: ["mo", "∪"], cap: ["mo", "∩"], setminus: ["mo", "∖"], emptyset: ["mo", "∅"], varnothing: ["mo", "∅"],
    forall: ["mo", "∀"], exists: ["mo", "∃"], nexists: ["mo", "∄"], neg: ["mo", "¬"], lnot: ["mo", "¬"],
    land: ["mo", "∧"], lor: ["mo", "∨"], wedge: ["mo", "∧"], vee: ["mo", "∨"],
    top: ["mo", "⊤"], bot: ["mo", "⊥"], therefore: ["mo", "∴"], because: ["mo", "∵"],
    // 其它
    infty: ["mo", "∞"], partial: ["mi", "∂"], nabla: ["mo", "∇"], hbar: ["mi", "ℏ"], ell: ["mi", "ℓ"],
    Re: ["mi", "ℜ"], Im: ["mi", "ℑ"], aleph: ["mi", "ℵ"], wp: ["mi", "℘"], angle: ["mo", "∠"],
    triangle: ["mo", "△"], triangleq: ["mo", "≜"], square: ["mo", "□"], blacksquare: ["mo", "■"],
    checkmark: ["mo", "✓"], flat: ["mo", "♭"], natural: ["mo", "♮"], sharp: ["mo", "♯"],
    prime: ["mo", "′"], degree: ["mo", "°"], complement: ["mo", "∁"], mho: ["mi", "℧"], Bbbk: ["mi", "𝕜"],
    ldots: ["mo", "…"], cdots: ["mo", "⋯"], vdots: ["mo", "⋮"], ddots: ["mo", "⋱"], dots: ["mo", "…"], iddots: ["mo", "⋰"],
    // 箭头
    to: ["mo", "→"], rightarrow: ["mo", "→"], Rightarrow: ["mo", "⇒"], leftarrow: ["mo", "←"], Leftarrow: ["mo", "⇐"],
    leftrightarrow: ["mo", "↔"], Leftrightarrow: ["mo", "⇔"], longrightarrow: ["mo", "⟶"], longleftarrow: ["mo", "⟵"],
    longleftrightarrow: ["mo", "⟷"], Longrightarrow: ["mo", "⟹"], Longleftarrow: ["mo", "⟸"], Longleftrightarrow: ["mo", "⟺"],
    implies: ["mo", "⟹"], impliedby: ["mo", "⟸"], iff: ["mo", "⟺"], mapsto: ["mo", "↦"], longmapsto: ["mo", "⟼"],
    uparrow: ["mo", "↑"], downarrow: ["mo", "↓"], Uparrow: ["mo", "⇑"], Downarrow: ["mo", "⇓"],
    updownarrow: ["mo", "↕"], Updownarrow: ["mo", "⇕"], nearrow: ["mo", "↗"], searrow: ["mo", "↘"],
    swarrow: ["mo", "↙"], nwarrow: ["mo", "↖"], hookrightarrow: ["mo", "↪"], hookleftarrow: ["mo", "↩"],
    rightharpoonup: ["mo", "⇀"], rightharpoondown: ["mo", "⇁"], leftharpoonup: ["mo", "↼"], leftharpoondown: ["mo", "↽"],
    rightleftharpoons: ["mo", "⇌"], leftrightharpoons: ["mo", "⇋"], rightrightarrows: ["mo", "⇉"],
    rightleftarrows: ["mo", "⇄"], leftleftarrows: ["mo", "⇇"], leftrightarrows: ["mo", "⇆"],
    twoheadrightarrow: ["mo", "↠"], twoheadleftarrow: ["mo", "↞"], leadsto: ["mo", "⇝"], gets: ["mo", "←"],
    nrightarrow: ["mo", "↛"], nleftarrow: ["mo", "↚"], nRightarrow: ["mo", "⇏"], nLeftarrow: ["mo", "⇍"],
    nleftrightarrow: ["mo", "↮"], nLeftrightarrow: ["mo", "⇎"], curvearrowright: ["mo", "↷"],
    curvearrowleft: ["mo", "↶"], circlearrowright: ["mo", "↻"], circlearrowleft: ["mo", "↺"],
    // 定界符
    langle: ["mo", "⟨"], rangle: ["mo", "⟩"], lfloor: ["mo", "⌊"], rfloor: ["mo", "⌋"],
    lceil: ["mo", "⌈"], rceil: ["mo", "⌉"], lbrace: ["mo", "{"], rbrace: ["mo", "}"],
    lbrack: ["mo", "["], rbrack: ["mo", "]"], vert: ["mo", "|"], Vert: ["mo", "‖"],
    lvert: ["mo", "|"], rvert: ["mo", "|"], lVert: ["mo", "‖"], rVert: ["mo", "‖"], backslash: ["mo", "∖"],
    // 转义字符
    "{": ["mo", "{"], "}": ["mo", "}"], "|": ["mo", "‖"], "%": ["mo", "%"], "$": ["mo", "$"],
    "#": ["mo", "#"], "&": ["mo", "&"], "_": ["mo", "_"]
  };

  const BIGOPS = {
    sum: "∑", prod: "∏", coprod: "∐", int: "∫", iint: "∬", iiint: "∭", oint: "∮",
    bigcup: "⋃", bigcap: "⋂", bigoplus: "⨁", bigotimes: "⨂", bigodot: "⨀",
    bigvee: "⋁", bigwedge: "⋀", bigsqcup: "⨆", biguplus: "⨄"
  };
  const FUNCS = [
    "sin", "cos", "tan", "cot", "sec", "csc", "arcsin", "arccos", "arctan",
    "sinh", "cosh", "tanh", "coth", "log", "ln", "lg", "exp", "deg", "dim",
    "ker", "hom", "arg", "Pr"
  ];
  const LIMFUNCS = ["lim", "max", "min", "sup", "inf", "limsup", "liminf", "det", "gcd", "lcm"];
  const SPACES = {
    ",": "0.1667em", ":": "0.2222em", ">": "0.2222em", ";": "0.2778em", "!": "-0.1667em",
    " ": "0.25em", quad: "1em", qquad: "2em", enspace: "0.5em", thinspace: "0.1667em", negthinspace: "-0.1667em"
  };
  const DELIMS = {
    "{": "{", "}": "}", "|": "‖", "langle": "⟨", "rangle": "⟩", "lfloor": "⌊", "rfloor": "⌋",
    "lceil": "⌈", "rceil": "⌉", "vert": "|", "Vert": "‖", "lvert": "|", "rvert": "|",
    "lVert": "‖", "rVert": "‖", "backslash": "∖", "uparrow": "↑", "downarrow": "↓",
    "lbrace": "{", "rbrace": "}", "lbrack": "[", "rbrack": "]", "vert ": "|"
  };
  const VARIANT_CMDS = {
    mathrm: "normal", mathit: "italic", mathbf: "bold", bm: "bold-italic", boldsymbol: "bold-italic",
    mathsf: "sans-serif", mathbfsf: "sans-serif-bold", mathtt: "monospace",
    mathbb: "double-struck", mathcal: "script", mathscr: "script", mathfrak: "fraktur"
  };
  const VARIANT_HOLES = {
    italic: { upper: {}, lower: { h: "ℎ" } },
    "bold-italic": { upper: {}, lower: {} },
    script: {
      upper: { B: "ℬ", E: "ℰ", F: "ℱ", H: "ℋ", I: "ℐ", L: "ℒ", M: "ℳ", R: "ℛ" },
      lower: { e: "ℯ", g: "ℊ", o: "ℴ" }
    },
    fraktur: { upper: { C: "ℭ", H: "ℌ", I: "ℑ", R: "ℜ", Z: "ℨ" }, lower: {} },
    "double-struck": { upper: { C: "ℂ", H: "ℍ", N: "ℕ", P: "ℙ", Q: "ℚ", R: "ℝ", Z: "ℤ" }, lower: {} },
    "sans-serif": { upper: {}, lower: {} },
    "sans-serif-bold": { upper: {}, lower: {} },
    monospace: { upper: {}, lower: {} },
    bold: { upper: {}, lower: {} }
  };
  const VARIANT_BASE = {
    bold: [0x1d400, 0x1d41a, 0x1d7ce],
    italic: [0x1d434, 0x1d44e, 0],
    "bold-italic": [0x1d468, 0x1d482, 0],
    script: [0x1d49c, 0x1d4b6, 0],
    fraktur: [0x1d504, 0x1d51e, 0],
    "double-struck": [0x1d538, 0x1d552, 0x1d7d8],
    "sans-serif": [0x1d5a0, 0x1d5ba, 0x1d7e2],
    "sans-serif-bold": [0x1d5d4, 0x1d5ee, 0x1d7ec],
    monospace: [0x1d670, 0x1d68a, 0x1d7f6]
  };

  function mapVariantChar(ch, variant) {
    const base = VARIANT_BASE[variant];
    if (!base) return ch;
    const holes = VARIANT_HOLES[variant] || {};
    if (ch >= "A" && ch <= "Z") {
      return (holes.upper && holes.upper[ch]) || String.fromCodePoint(base[0] + ch.charCodeAt(0) - 65);
    }
    if (ch >= "a" && ch <= "z") {
      return (holes.lower && holes.lower[ch]) || String.fromCodePoint(base[1] + ch.charCodeAt(0) - 97);
    }
    if (ch >= "0" && ch <= "9" && base[2]) {
      return String.fromCodePoint(base[2] + ch.charCodeAt(0) - 48);
    }
    return ch;
  }
  function mapVariant(str, variant) {
    let out = "";
    for (const ch of String(str)) out += mapVariantChar(ch, variant);
    return out;
  }

  // ---------------------------------------------------------------- tokenizer
  function tokenizeTex(src) {
    const toks = [];
    let i = 0;
    const s = String(src);
    while (i < s.length) {
      const ch = s[i];
      if (/\s/.test(ch)) {
        let j = i + 1;
        while (j < s.length && /\s/.test(s[j])) j++;
        toks.push({ t: "ws" });
        i = j;
        continue;
      }
      if (ch === "%") {
        while (i < s.length && s[i] !== "\n") i++;
        continue;
      }
      if (ch === "\\") {
        const rest = s.slice(i + 1);
        const m = /^[a-zA-Z]+/.exec(rest);
        if (m) {
          toks.push({ t: "cmd", v: m[0] });
          i += 1 + m[0].length;
          continue;
        }
        const sym = s[i + 1];
        if (sym === undefined) {
          i++;
          continue;
        }
        if (sym === "\\") {
          toks.push({ t: "newline" });
          i += 2;
          continue;
        }
        toks.push({ t: "cmd", v: sym });
        i += 2;
        continue;
      }
      if (ch >= "0" && ch <= "9") {
        const m = /^[0-9]+(?:\.[0-9]+)?/.exec(s.slice(i));
        toks.push({ t: "num", v: m[0] });
        i += m[0].length;
        continue;
      }
      if ((ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z")) {
        toks.push({ t: "letter", v: ch });
        i++;
        continue;
      }
      if (ch === "{" || ch === "}" || ch === "^" || ch === "_" || ch === "&") {
        toks.push({ t: ch });
        i++;
        continue;
      }
      toks.push({ t: "char", v: ch });
      i++;
    }
    return toks;
  }

  const CHAR_MAP = {
    "-": "−", "*": "∗", "'": "′"
  };

  // ------------------------------------------------------------------- parser
  class TexParser {
    constructor(toks, opts) {
      this.toks = toks;
      this.i = 0;
      this.display = !!(opts && opts.display);
    }
    peek(off) {
      return this.toks[this.i + (off || 0)];
    }
    next() {
      return this.toks[this.i++];
    }
    skipWs() {
      while (this.i < this.toks.length && this.toks[this.i].t === "ws") this.i++;
    }
    readRawGroup() {
      this.skipWs();
      const t = this.peek();
      if (!t) return "";
      if (t.t !== "{") {
        this.next();
        if (t.t === "cmd") return "\\" + t.v;
        if (t.t === "newline") return "\\\\";
        return t.v || "";
      }
      this.next();
      let depth = 1;
      let out = "";
      while (this.i < this.toks.length) {
        const k = this.next();
        if (k.t === "{") {
          depth++;
          if (depth > 1) out += "{";
          continue;
        }
        if (k.t === "}") {
          depth--;
          if (depth === 0) break;
          out += "}";
          continue;
        }
        if (k.t === "ws") out += " ";
        else if (k.t === "newline") out += "\\\\";
        else if (k.t === "cmd") out += "\\" + k.v;
        else out += k.v || "";
      }
      return out;
    }
    readRawArg() {
      this.skipWs();
      const t = this.peek();
      if (!t) return "";
      if (t.t === "{") return this.readRawGroup();
      this.next();
      if (t.t === "cmd") return "\\" + t.v;
      if (t.t === "newline") return "\\\\";
      return t.v || "";
    }
    parseRow(stops) {
      let out = "";
      while (this.i < this.toks.length) {
        this.skipWs();
        const tok = this.peek();
        if (!tok) break;
        if (tok.t === "}" || tok.t === "&" || tok.t === "newline") break;
        if (tok.t === "cmd") {
          if (tok.v === "right" || tok.v === "end") break;
          if (tok.v === "middle") {
            this.next();
            out += this.readDelim();
            continue;
          }
        }
        if (stops && stops(tok)) break;
        const atom = this.parseAtom();
        if (!atom) continue;
        let html = atom.html;
        const kind = atom.kind;
        // 上下标 / 撇号
        let sub = null;
        let sup = null;
        let forceUnder = false;
        for (;;) {
          this.skipWs();
          const t = this.peek();
          if (!t) break;
          if (t.t === "cmd" && (t.v === "limits" || t.v === "nolimits")) {
            this.next();
            forceUnder = t.v === "limits";
            continue;
          }
          if (t.t === "^") {
            this.next();
            sup = this.parseArg();
            continue;
          }
          if (t.t === "_") {
            this.next();
            sub = this.parseArg();
            continue;
          }
          if (t.t === "char" && t.v === "'") {
            this.next();
            sup = (sup || "") + "<mo>′</mo>";
            continue;
          }
          break;
        }
        if (sub !== null || sup !== null) {
          const base = html || "<mrow></mrow>";
          const under = forceUnder || (this.display && (kind === "bigop" || kind === "lim"));
          if (sub !== null && sup !== null) {
            html = under
              ? "<munderover>" + base + sub + sup + "</munderover>"
              : "<msubsup>" + base + sub + sup + "</msubsup>";
          } else if (sub !== null) {
            html = under ? "<munder>" + base + sub + "</munder>" : "<msub>" + base + sub + "</msub>";
          } else {
            html = under ? "<mover>" + base + sup + "</mover>" : "<msup>" + base + sup + "</msup>";
          }
        }
        out += html;
      }
      return out;
    }
    parseArg() {
      this.skipWs();
      const t = this.peek();
      if (!t) return "";
      if (t.t === "{") {
        this.next();
        const inner = this.parseRow(null);
        this.skipWs();
        if (this.peek() && this.peek().t === "}") this.next();
        // MathML 的 mfrac / msqrt / msup 等只接受单个子元素，多原子参数必须包成 mrow
        return inner ? "<mrow>" + inner + "</mrow>" : "";
      }
      const atom = this.parseAtom();
      return atom ? atom.html : "";
    }
    parseAtom() {
      this.skipWs();
      const tok = this.peek();
      if (!tok) return { html: "", kind: "none" };
      if (tok.t === "{") {
        this.next();
        const inner = this.parseRow(null);
        this.skipWs();
        if (this.peek() && this.peek().t === "}") this.next();
        return { html: inner ? "<mrow>" + inner + "</mrow>" : "<mrow></mrow>", kind: "group" };
      }
      if (tok.t === "^" || tok.t === "_") {
        this.next();
        const arg = this.parseArg();
        const tag = tok.t === "^" ? "msup" : "msub";
        return { html: "<mrow><" + tag + "><mrow></mrow>" + arg + "</" + tag + "></mrow>", kind: "atom" };
      }
      if (tok.t === "num") {
        this.next();
        return { html: "<mn>" + escapeHtml(tok.v) + "</mn>", kind: "atom" };
      }
      if (tok.t === "letter") {
        this.next();
        return { html: "<mi>" + escapeHtml(tok.v) + "</mi>", kind: "atom" };
      }
      if (tok.t === "char") {
        this.next();
        const ch = tok.v;
        if (/[A-Za-z]/.test(ch)) return { html: "<mi>" + escapeHtml(ch) + "</mi>", kind: "atom" };
        if (/[0-9]/.test(ch)) return { html: "<mn>" + escapeHtml(ch) + "</mn>", kind: "atom" };
        if (/[Ͱ-Ͽ一-鿿]/.test(ch)) return { html: "<mi>" + escapeHtml(ch) + "</mi>", kind: "atom" };
        return { html: "<mo>" + escapeHtml(CHAR_MAP[ch] || ch) + "</mo>", kind: "atom" };
      }
      if (tok.t === "cmd") {
        this.next();
        return this.parseCommand(tok.v);
      }
      this.next();
      return { html: "", kind: "none" };
    }
    readDelimHtml() {
      this.skipWs();
      const t = this.next();
      if (!t) return "<mo stretchy=\"true\"></mo>";
      if (t.t === "cmd") {
        const d = DELIMS[t.v];
        if (d === undefined) return "<mo stretchy=\"true\">" + escapeHtml("\\" + t.v) + "</mo>";
        return "<mo stretchy=\"true\">" + escapeHtml(d) + "</mo>";
      }
      if (t.t === "char") {
        if (t.v === ".") return "<mo stretchy=\"true\"></mo>";
        return "<mo stretchy=\"true\">" + escapeHtml(t.v) + "</mo>";
      }
      if (t.t === "letter" || t.t === "num") return "<mo stretchy=\"true\">" + escapeHtml(t.v) + "</mo>";
      return "<mo stretchy=\"true\"></mo>";
    }
    readDelim() {
      return this.readDelimHtml();
    }
    variantArg(variant) {
      const raw = this.readRawArg();
      if (!raw) return "";
      if (raw.indexOf("\\") !== -1) {
        const sub = new TexParser(tokenizeTex(raw), { display: this.display });
        const inner = sub.parseRow(null);
        return "<mrow>" + inner + "</mrow>";
      }
      let out = "";
      for (const ch of raw) {
        if (/\s/.test(ch)) continue;
        if (/[A-Za-z]/.test(ch)) {
          const mapped = variant && variant !== "normal" ? mapVariant(ch, variant) : ch;
          out += "<mi mathvariant=\"normal\">" + escapeHtml(mapped) + "</mi>";
        } else if (/[0-9]/.test(ch)) {
          const mapped = variant && variant !== "normal" ? mapVariant(ch, variant) : ch;
          out += "<mn>" + escapeHtml(mapped) + "</mn>";
        } else {
          out += "<mo>" + escapeHtml(ch === "-" ? "−" : ch) + "</mo>";
        }
      }
      return out ? "<mrow>" + out + "</mrow>" : "";
    }
    parseCommand(name) {
      const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
      if (has(SPACES, name)) return { html: "<mspace width=\"" + SPACES[name] + "\"></mspace>", kind: "none" };
      if (has(BIGOPS, name)) {
        return {
          html: "<mo largeop=\"true\" movablelimits=\"true\">" + BIGOPS[name] + "</mo>",
          kind: "bigop"
        };
      }
      if (LIMFUNCS.indexOf(name) !== -1) {
        return { html: "<mo movablelimits=\"true\">" + name + "</mo>", kind: "lim" };
      }
      if (FUNCS.indexOf(name) !== -1) {
        return { html: "<mi mathvariant=\"normal\">" + name + "</mi>", kind: "func" };
      }
      if (has(SYM, name)) {
        const pair = SYM[name];
        return { html: "<" + pair[0] + ">" + escapeHtml(pair[1]) + "</" + pair[0] + ">", kind: "atom" };
      }
      if (has(VARIANT_CMDS, name)) {
        return { html: this.variantArg(VARIANT_CMDS[name]), kind: "atom" };
      }
      switch (name) {
        case "frac":
        case "dfrac":
        case "tfrac":
        case "cfrac": {
          const a = this.parseArg();
          const b = this.parseArg();
          return { html: "<mfrac>" + a + b + "</mfrac>", kind: "atom" };
        }
        case "binom":
        case "dbinom":
        case "tbinom": {
          const a = this.parseArg();
          const b = this.parseArg();
          return {
            html:
              "<mrow><mo>(</mo><mfrac linethickness=\"0\"><mrow>" + a + "</mrow><mrow>" + b + "</mrow></mfrac><mo>)</mo></mrow>",
            kind: "atom"
          };
        }
        case "sqrt": {
          this.skipWs();
          let opt = null;
          if (this.peek() && this.peek().t === "char" && this.peek().v === "[") {
            this.next();
            opt = this.parseRow((tok) => tok.t === "char" && tok.v === "]");
            if (this.peek() && this.peek().t === "char" && this.peek().v === "]") this.next();
          }
          const body = this.parseArg();
          return {
            html: opt !== null ? "<mroot>" + body + opt + "</mroot>" : "<msqrt>" + body + "</msqrt>",
            kind: "atom"
          };
        }
        case "text":
        case "textrm":
        case "textnormal":
        case "mbox":
        case "hbox":
        case "textit":
        case "textbf":
        case "emph": {
          const raw = this.readRawArg();
          // 去掉 \text 内部常见的转义（\% \{ 等）
          const clean = raw.replace(/\\([%$#&_{}])/g, "$1");
          if (name === "textbf") return { html: "<mtext style=\"font-weight:bold\">" + escapeHtml(clean) + "</mtext>", kind: "atom" };
          if (name === "textit" || name === "emph") return { html: "<mtext style=\"font-style:italic\">" + escapeHtml(clean) + "</mtext>", kind: "atom" };
          return { html: "<mtext>" + escapeHtml(clean) + "</mtext>", kind: "atom" };
        }
        case "operatorname":
        case "operatorname*": {
          const raw = this.readRawArg();
          return { html: "<mi mathvariant=\"normal\">" + escapeHtml(raw) + "</mi>", kind: "func" };
        }
        case "left": {
          const l = this.readDelim();
          const inner = this.parseRow(null);
          let r = "<mo stretchy=\"true\"></mo>";
          this.skipWs();
          if (this.peek() && this.peek().t === "cmd" && this.peek().v === "right") {
            this.next();
            r = this.readDelim();
          }
          return { html: "<mrow>" + l + inner + r + "</mrow>", kind: "atom" };
        }
        case "right":
          return { html: "", kind: "none" };
        case "begin":
          return this.parseEnv();
        case "end":
          this.readRawArg();
          return { html: "", kind: "none" };
        case "overline":
        case "bar": {
          const a = this.parseArg();
          return { html: "<mover accent=\"true\"><mrow>" + a + "</mrow><mo stretchy=\"true\">‾</mo></mover>", kind: "atom" };
        }
        case "underline": {
          const a = this.parseArg();
          return { html: "<munder accentunder=\"true\"><mrow>" + a + "</mrow><mo stretchy=\"true\">_</mo></munder>", kind: "atom" };
        }
        case "vec": {
          const a = this.parseArg();
          return { html: "<mover accent=\"true\"><mrow>" + a + "</mrow><mo stretchy=\"true\">→</mo></mover>", kind: "atom" };
        }
        case "overrightarrow": {
          const a = this.parseArg();
          return { html: "<mover accent=\"true\"><mrow>" + a + "</mrow><mo stretchy=\"true\">→</mo></mover>", kind: "atom" };
        }
        case "overleftarrow": {
          const a = this.parseArg();
          return { html: "<mover accent=\"true\"><mrow>" + a + "</mrow><mo stretchy=\"true\">←</mo></mover>", kind: "atom" };
        }
        case "hat":
        case "widehat": {
          const a = this.parseArg();
          return { html: "<mover accent=\"true\"><mrow>" + a + "</mrow><mo stretchy=\"true\">^</mo></mover>", kind: "atom" };
        }
        case "tilde":
        case "widetilde": {
          const a = this.parseArg();
          return { html: "<mover accent=\"true\"><mrow>" + a + "</mrow><mo stretchy=\"true\">~</mo></mover>", kind: "atom" };
        }
        case "dot": {
          const a = this.parseArg();
          return { html: "<mover accent=\"true\"><mrow>" + a + "</mrow><mo>˙</mo></mover>", kind: "atom" };
        }
        case "ddot": {
          const a = this.parseArg();
          return { html: "<mover accent=\"true\"><mrow>" + a + "</mrow><mo>¨</mo></mover>", kind: "atom" };
        }
        case "dddot": {
          const a = this.parseArg();
          return { html: "<mover accent=\"true\"><mrow>" + a + "</mrow><mo>⃛</mo></mover>", kind: "atom" };
        }
        case "overbrace": {
          const a = this.parseArg();
          return { html: "<mover accent=\"true\"><mrow>" + a + "</mrow><mo stretchy=\"true\">⏞</mo></mover>", kind: "atom" };
        }
        case "underbrace": {
          const a = this.parseArg();
          return { html: "<munder accentunder=\"true\"><mrow>" + a + "</mrow><mo stretchy=\"true\">⏟</mo></munder>", kind: "atom" };
        }
        case "overset":
        case "stackrel": {
          const top = this.parseArg();
          const base = this.parseArg();
          return { html: "<mover>" + base + top + "</mover>", kind: "atom" };
        }
        case "underset": {
          const bot = this.parseArg();
          const base = this.parseArg();
          return { html: "<munder>" + base + bot + "</munder>", kind: "atom" };
        }
        case "textcolor":
        case "color": {
          const color = this.readRawArg().trim();
          const a = this.parseArg();
          if (!/^[#a-zA-Z0-9(),.%\s-]+$/.test(color)) return { html: a, kind: "atom" };
          return { html: "<mstyle mathcolor=\"" + escAttr(color) + "\">" + a + "</mstyle>", kind: "atom" };
        }
        case "phantom":
        case "hphantom":
        case "vphantom": {
          const a = this.parseArg();
          return { html: "<mphantom>" + a + "</mphantom>", kind: "atom" };
        }
        case "boxed": {
          const a = this.parseArg();
          return { html: "<menclose notation=\"box\">" + a + "</menclose>", kind: "atom" };
        }
        case "pmod": {
          const a = this.parseArg();
          return { html: "<mrow><mo>(</mo><mi mathvariant=\"normal\">mod</mi><mspace width=\"0.333em\"></mspace>" + a + "<mo>)</mo></mrow>", kind: "atom" };
        }
        case "bmod":
        case "mod":
          return { html: "<mo>mod</mo>", kind: "atom" };
        case "not": {
          const a = this.parseAtom();
          const map = { "=": "≠", "<": "≮", ">": "≯" };
          if (a && a.html) {
            const inner = a.html.replace(/^<mo>([^<]*)<\/mo>$/, (m, c) => "<mo>" + (map[c] || c + "̸") + "</mo>");
            return { html: inner, kind: "atom" };
          }
          return { html: "", kind: "none" };
        }
        case "displaystyle":
        case "textstyle":
        case "scriptstyle":
        case "scriptscriptstyle":
        case "mathstrut":
        case "strut":
        case "limits":
        case "nolimits":
        case "nonumber":
        case "notag":
        case "big":
        case "Big":
        case "bigg":
        case "Bigg":
        case "bigl":
        case "bigr":
        case "Bigl":
        case "Bigr":
        case "biggl":
        case "biggr":
        case "Biggl":
        case "Biggr":
        case "bigm":
        case "middle":
          return { html: "", kind: "none" };
        case "bigcup":
          return { html: "<mo largeop=\"true\">⋃</mo>", kind: "bigop" };
        case "hspace":
        case "hspace*": {
          const raw = this.readRawArg().trim();
          const m = /^([0-9.]+)\s*(em|ex|pt|px|mu)$/.exec(raw);
          if (m) {
            const w = m[2] === "mu" ? m[1] / 18 + "em" : m[1] + m[2];
            return { html: "<mspace width=\"" + w + "\"></mspace>", kind: "none" };
          }
          return { html: "", kind: "none" };
        }
        case "label":
        case "tag":
        case "tag*":
        case "vspace":
        case "vspace*":
          this.readRawArg();
          return { html: "", kind: "none" };
        default:
          throw texError("unsupported command \\" + name);
      }
    }
    parseEnv() {
      const envName = this.readRawArg().trim();
      if (envName === "array" || envName === "alignat" || envName === "alignedat") {
        this.skipWs();
        if (this.peek() && this.peek().t === "{") this.readRawGroup();
      }
      const rows = [];
      let cur = [];
      for (;;) {
        const cell = this.parseRow(null);
        cur.push(cell);
        this.skipWs();
        const t = this.peek();
        if (!t) break;
        if (t.t === "&") {
          this.next();
          continue;
        }
        if (t.t === "newline") {
          this.next();
          rows.push(cur);
          cur = [];
          continue;
        }
        if (t.t === "cmd" && t.v === "end") {
          this.next();
          this.readRawArg();
          if (!(cur.length === 1 && cur[0] === "")) rows.push(cur);
          cur = [];
          break;
        }
        break;
      }
      if (cur.length && !(cur.length === 1 && cur[0] === "")) rows.push(cur);
      const align =
        envName === "cases" || envName === "aligned" || envName === "align" || envName === "align*" ||
        envName === "alignedat" || envName === "split" || envName === "gathered" || envName === "gather" ||
        envName === "gather*"
          ? "left"
          : "center";
      const rowsHtml = rows
        .map((r) => "<mtr>" + r.map((c) => "<mtd>" + c + "</mtd>").join("") + "</mtr>")
        .join("");
      const table = "<mtable columnalign=\"" + align + "\">" + rowsHtml + "</mtable>";
      if (envName === "pmatrix") return { html: "<mrow><mo>(</mo>" + table + "<mo>)</mo></mrow>", kind: "atom" };
      if (envName === "bmatrix") return { html: "<mrow><mo>[</mo>" + table + "<mo>]</mo></mrow>", kind: "atom" };
      if (envName === "Bmatrix") return { html: "<mrow><mo>{</mo>" + table + "<mo>}</mo></mrow>", kind: "atom" };
      if (envName === "vmatrix") return { html: "<mrow><mo>|</mo>" + table + "<mo>|</mo></mrow>", kind: "atom" };
      if (envName === "Vmatrix") return { html: "<mrow><mo>‖</mo>" + table + "<mo>‖</mo></mrow>", kind: "atom" };
      if (envName === "cases") return { html: "<mrow><mo>{</mo>" + table + "</mrow>", kind: "atom" };
      return { html: table, kind: "atom" };
    }
  }

  // ------------------------------------------------------------- public API
  function latexToMathML(tex, display) {
    const source = String(tex == null ? "" : tex);
    try {
      const toks = tokenizeTex(source);
      const parser = new TexParser(toks, { display: !!display });
      const body = parser.parseRow(null);
      parser.skipWs();
      if (parser.i < toks.length) throw texError("unexpected trailing token");
      const displayAttr = display ? " display=\"block\"" : "";
      const mathml =
        "<math xmlns=\"http://www.w3.org/1998/Math/MathML\"" + displayAttr + ">" +
        "<semantics><mrow>" + body + "</mrow>" +
        "<annotation encoding=\"application/x-tex\">" + escapeHtml(source) + "</annotation>" +
        "</semantics></math>";
      return { ok: true, mathml: mathml, error: "" };
    } catch (err) {
      return { ok: false, mathml: "", error: String((err && err.message) || err) };
    }
  }

  NS.latexToMathML = latexToMathML;
  NS._tex = { tokenizeTex: tokenizeTex, TexParser: TexParser, escapeHtml: escapeHtml, escapeAttr: escAttr };
})(typeof globalThis !== "undefined" ? globalThis : this);
