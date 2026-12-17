# Third-party attribution and fork lineage

This repository is an Antigravity port (GitHub fork) of
[zeusxx/dsh-composer-live](https://github.com/zeusxx/dsh-composer-live)
(v0.6.9, commit `f1461413c742001823390601cd43fe263e57fb66`, MIT License,
Copyright (c) 2026 dsh-composer-live contributors (zeusxx)).

- The upstream engine is vendored in
  [`vendor/dsh-composer-live/client.js`](vendor/dsh-composer-live/client.js)
  with local modifications marked `[agyp-port]` for Antigravity's DOM, theme
  variables, LaTeX math rendering, rich-paste handling and re-injection
  lifecycle.
- See [`vendor/dsh-composer-live/UPSTREAM.md`](vendor/dsh-composer-live/UPSTREAM.md)
  for the complete list of changes and
  [`vendor/dsh-composer-live/LICENSE`](vendor/dsh-composer-live/LICENSE) for
  the verbatim upstream MIT license text.
- The fork's `main` branch keeps the upstream commit history: the plugin port
  is committed on top of upstream `f1461413` (`v0.6.9`).

The CDP injection skeleton in
[`lib/cdp-injector.mjs`](lib/cdp-injector.mjs) (DevToolsActivePort discovery,
per-page WebSocket session, `addScriptToEvaluateOnNewDocument` +
`Runtime.evaluate` injection flow) is adapted from
[A16Nights/antigravity-azure-drop](https://github.com/A16Nights/antigravity-azure-drop)
(MIT License, Copyright (c) 2026 A16Nights).

The MIT license text for this fork and its upstream copyright notices is in
[`LICENSE`](LICENSE).

The Claude Code Mod's offline vector math typesetting bundles
[MathJax](https://www.mathjax.org/) 3.2.2 (TeX input + SVG output, Apache-2.0,
Copyright MathJax Consortium) under `hooks/mathjax/`, generated with esbuild
from the `mathjax-full` npm package; see
[`hooks/MATHJAX-LICENSE.txt`](hooks/MATHJAX-LICENSE.txt) for the verbatim
Apache-2.0 license text.
