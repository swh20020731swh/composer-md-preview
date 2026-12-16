# Upstream: dsh-composer-live

- Source: https://github.com/zeusxx/dsh-composer-live
- Version: 0.6.9
- Commit: `f1461413c742001823390601cd43fe263e57fb66`
- License: MIT (see `LICENSE` in this directory — Copyright (c) 2026 zeusxx contributors)
- Files taken: `client.js` (single-file, dependency-free browser module wrapped in `window.__ModuleLoader__.load({ id: "dsh-composer-live", factory })`)

`client.js` is vendored verbatim with a small set of local edits, each marked with a
`[agyp-port]` comment. Search for `[agyp-port]` to find them all.

## Local edits (`[agyp-port]`)

1. **DOM selectors** (top of file) — retargeted from DSH attributes to Antigravity's DOM:
   - `CARD_SEL = ".surface-composer-card"`
   - `INPUT_SEL = '[data-lexical-editor="true"][contenteditable="true"]'`
   - `SCROLL_SEL = ".dsh-cl-reading"` (the reading surface is our scroll container / expand target)
   - `PLACEHOLDER_SEL = "[data-lexical-placeholder]"`
   - `MENU_SEL` additionally covers `[data-base-ui-popup]`
2. **`readingLayoutCss()`** — the hard-coded `[data-composer-input]` selectors that hide/position the
   native editor while the reading surface is active were rewritten to
   `[data-lexical-editor="true"][contenteditable="true"]`.
3. **LaTeX / math support (new, not in upstream)**:
   - `agypReadMath(text)` — scans inline `$…$`, `$$…$$`, `\(…\)`, `\[…\]` with currency heuristics,
     skipping backtick code spans and backslash escapes.
   - `agypRenderMathInto(box, tex, display)` — renders TeX to MathML through
     `globalThis.AgyPreviewEngine.latexToMathML(tex, display)`; on failure the raw TeX is shown
     with `dsh-cl-reading-math-raw`.
   - `readingInlineTokens()` — emits `{ type: "math", … }` tokens (only when links are allowed, i.e.
     not inside headings' anchors).
   - `appendReadingInline()` — renders `math` tokens as atomic `span.dsh-cl-reading-math`
     (with `dsh-cl-reading-math-block` for display math).
   - `agypBlockMath(lines, index)` + `appendReadingBlocks()` — parses `$$ … $$` blocks (single- or
     multi-line) into `div.dsh-cl-reading-math-block` before the regular block dispatch.
   - `readingHit()` — clicks/drags landing on a `.dsh-cl-reading-math` node (whose MathML text has no
     source range mapping) resolve to the start/end of the formula's source range by left/right half.
   - `readingSourceOffset()` / `readingPointForOffset()` / `readingCaretRect()` /
     `editableReadingPoint()` / `syncReading()` — atomic nodes (formulas, checkboxes) anchor the
     caret on the node itself (`offset` 0 = source start, 1 = source end) and report a caret rect at
     the node's left/right edge, so a caret or click anywhere at/inside a formula keeps the reading
     surface visible (upstream's boundary collapsed Range had no rect and hid the surface).
   - `syncReading()` — Antigravity's React/Lexical re-renders the composer container while typing
     and drops plugin-inserted siblings (the reading surface and caret element). If the reading view
     (or its caret) is no longer attached under `input.parentElement`, it is re-inserted before the
     editor and the reading layout is re-applied (`hideReading` + the normal `view.hidden` restore
     branch). Without this, the reading surface stayed detached while `card.__dshClReading` kept
     pointing at it, so the input showed the overlay only and never the reading layout.
   - **Re-injection / re-enable lifecycle** — the vendor factory builds a fresh closure (its own
     `readingTextRanges` WeakMap and `mountReading` listeners) on every `apply`. The unmount cleanup
     removes the reading view/caret and now also clears per-card expandos (`__dshClReading`,
     `__dshClReadCaret`, `__dshClSrc`, `__dshClCaret`, `__dshClRenderSig`, `__dshClRowCache`,
     `__dshClComposing`, `__dshClSrcMode`, …). Each instance also carries an `AGYP_OWNER` token
     stamped on its view/caret (`__agypOwner`); `syncReading` discards and rebuilds any view/caret
     without this owner. Without the cleanup, a re-injected engine reused the previous instance's
     detached view (and its stale pointer listener), then `refreshReading` replaced the view's text
     nodes with new ones mapped in the new WeakMap while hit-testing still ran against the old
     WeakMap — `readingHit` returned `null` everywhere, so clicking the reading surface could not
     focus/place the caret in the editor and Backspace/Delete appeared to do nothing.
   - `hasReadingMarkup(src)` — also triggers on `$`, `$$` and `\(`/`\[`, so a draft whose only markup
     is a formula enters the reading surface.
4. `readPrefs`/`savePrefs` and the prefs key (`dsh-composer-live.prefs`) are kept as-is so prefs stay
   compatible with upstream. The adapter in `lib/page-client.js` supplies all theme variables
   (`--dsh-cl-*`) from Antigravity CSS variables and disables the DSH/React palette watcher by
   throwing from the injected `require` shim.

5. **KaTeX / MathML-aware rich paste** (new, not in upstream):
   - Upstream `convertHtmlToMarkdown` → `mdInline` had no math handling. Copying a rendered chat reply
     that uses KaTeX (Antigravity's assistant messages) yields
     `<span class="katex"><span class="katex-mathml"><math><semantics><mrow>visual glyphs</mrow>
     <annotation encoding="application/x-tex">raw TeX</annotation></semantics></math></span>
     <span class="katex-html" aria-hidden="true">visual glyphs</span></span>`; the generic walker
     concatenated all three text copies into plain text (e.g. `h∈[2%,5%,10%]h \in [2\%, 5\%, 10\%]h∈[…]`)
     with no `$` delimiters, so the reading surface had no formula to render.
   - `agypMathAnnotation(math)`, `agypMathMarkdown(tex, display)`, `agypIsDisplayMath(math)` — extract
     the `application/x-tex` annotation and emit `$…$` (or `$$…$$` / `\[…\]` for display math; falls
     back to `\(…\)` / `\[…\]` when the TeX itself contains `$`).
   - `mdInline()` — handles `<math>` through those helpers, skips `ANNOTATION` elements and skips
     elements with class `katex-html` (the visual duplicate). Unknown/no-annotation MathML falls back
     to the old recursive text walk.

No upstream code paths for DSH-specific chips, text-refs, `@` mention / trigger menus, send-button
detection or the DSH namespace guard are edited; they simply don't match in Antigravity.
