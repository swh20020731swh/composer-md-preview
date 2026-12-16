# 墨览 · 输入框 Markdown / LaTeX 实时排版（composer-md-preview）

Google Antigravity 的聊天输入框是 Lexical 纯文本编辑器——写 Markdown、LaTeX 公式、表格时只能看到源码。
**墨览**是一个 Antigravity 插件（纯 Sidecar + 本机 CDP 注入，零 `app.asar` 侵入、零第三方 npm 依赖）。

v0.2.0 起，旧版「输入框上方的预览浮层 + 标签页」整套界面被替换为 **复用并改造 [dsh-composer-live](https://github.com/zeusxx/dsh-composer-live)（MIT）的输入框内实时排版引擎**：不再有浮窗，排版结果直接出现在输入框里，输入框上方只有一条紧凑的格式工具栏，外观与 Antigravity 原生卡片浑然一体。

> **仓库地址**：<https://github.com/swh20020731swh/composer-md-preview>（GitHub fork，forked from [zeusxx/dsh-composer-live](https://github.com/zeusxx/dsh-composer-live)）。
>
> **分支来源与版权**：本仓库是 [zeusxx/dsh-composer-live](https://github.com/zeusxx/dsh-composer-live)（v0.6.9，MIT）的 Antigravity 移植分支（GitHub fork，保留上游提交历史）；CDP 注入骨架参考 [A16Nights/antigravity-azure-drop](https://github.com/A16Nights/antigravity-azure-drop)（MIT）。上游与第三方的版权声明、许可证全文见 [LICENSE](LICENSE)、[NOTICE.md](NOTICE.md) 与 [vendor/dsh-composer-live/LICENSE](vendor/dsh-composer-live/LICENSE)。

## 截图

![基础公式与粗体](assets/screenshots/inline-basic-light.png)

![富文本、表格、代码块与公式](assets/screenshots/inline-rich-light.png)

![深色主题](assets/screenshots/inline-dark.png)

> 截图来自 `tests/harness/index.html`：按真实 Antigravity 的 DOM 结构与主题变量（浅色/深色）搭建的模拟输入框，加载与 CDP 实际注入完全一致的 `bundle.js`。

## 特性

- **输入框内就地排版**：原生 Lexical 编辑器仍是唯一数据源（持有光标、选区、撤销、输入法、发送行为）；有 Markdown / 公式标记时，插件把原输入框透明化，在同一位置铺一层阅读排版（随内容自动增高，最高 300px，超出内部滚动）；纯文本（无标记）则保持原生输入框原样。
- **Markdown 实时呈现**：`#` 标题、粗体 / 斜体 / 删除线、行内代码、围栏代码块（语言标签 + 语法着色）、引用、有序/无序/任务列表（可点勾选）、GFM 表格（对齐）、分割线、链接（点击弹出编辑链接对话框）。
- **LaTeX 公式离线转 MathML**：`$...$`、`$$...$$`（同一行或跨多行）、`\(...\)`、`\[...\]`。分式、根式、上下标、求和/积分（可移动上下限）、矩阵/`cases`/`aligned` 环境、重音/向量、`\left…\right` 伸缩括号、`\text`、`\mathbb/\mathcal/\mathfrak/\mathbf` 等字母变体。不支持的宏（如 `\ce{}`）**自动回退显示原始 TeX**（等宽高亮），不会白屏或报错。行内代码与代码块里的 `$` 不会被误判；`$5 and $10` 这类货币写法不会当成公式。
- **格式工具栏（输入卡正上方、与卡同宽）**：粗体、斜体、行内代码、链接、列表项、代码块；选区浮动格式条开关（默认关闭，可按需开启）；**`</>` 源码模式**（全文显示原始 Markdown 标记、停用排版，编辑 TeX 源码用）；**展开/收起**（70vh 写作区）。
- **键盘行为（来自上游引擎）**：列表/引用行尾 `Enter` 自动续写前缀；行尾 ` ``` ` / 表格首行 `Enter` 自动补全代码块围栏 / 表格分隔行；`Tab` / `Shift+Tab` 缩进与反缩进；`Ctrl+B` / `Ctrl+I` / `Ctrl+E` 格式包裹；`↑`/`↓` 按阅读排版的实际行移动光标。普通 `Enter` 不拦截，仍由 Antigravity 发送消息。
- **从聊天回复粘贴带公式内容**：Antigravity 助手回复里的公式是 KaTeX 富文本（同一公式在 MathML、`annotation` 原始 TeX 与视觉层重复出现）。粘贴时转换器从 `annotation[encoding="application/x-tex"]` 取回原始 TeX 并还原成 `$…$` / `$$…$$`，跳过 `.katex-html` 视觉副本，公式不会变成「渲染文字 + TeX + 渲染文字」的重复乱码。
- **复制公式不散架**：在排版结果里选中任意文字（鼠标拖选或 `Ctrl+A`）按 `Ctrl+C`，复制到剪贴板的是**对应的原始 Markdown 源码**（公式保持 `$E=mc^2$` / `$$...$$` 原样），因为选区始终落在被透明化的原生编辑器上。
- **公式是原子节点**：点击公式左/右半区把光标放到公式源码起点/终点；方向键穿过公式源码时光标贴在公式左/右边缘，公式保持排版显示；要直接改 TeX 内容推荐点工具栏 `</>` 进源码模式。光标停在 `**加粗**` 等行内标记内部时，该片段会暂时展开显示原始标记（上游行为，便于增删标记）。
- **主题自适应**：适配层把 Antigravity 的 `--color-foreground` / `--color-muted-foreground` / `--link` / `--card` / `--editor-code-block-background` / `--editor-selection-background` 等主题变量映射给引擎，浅色/深色主题自动跟随。

## 复用关系（与 dsh-composer-live 的差异）

上游 [zeusxx/dsh-composer-live](https://github.com/zeusxx/dsh-composer-live)（v0.6.9，commit `f1461413c742001823390601cd43fe263e57fb66`，MIT）是面向 DSH 输入卡的纯浏览器端单文件引擎，本插件把它放在 `vendor/dsh-composer-live/client.js` 原样内嵌，只做了带 `[agyp-port]` 注释的局部改造（完整清单见 [vendor/dsh-composer-live/UPSTREAM.md](vendor/dsh-composer-live/UPSTREAM.md)）：

1. **DOM 选择器**：输入卡 `.surface-composer-card`、Lexical 编辑器 `[data-lexical-editor="true"][contenteditable="true"]`、占位符 `[data-lexical-placeholder]`、滚动容器 `.dsh-cl-reading`。
2. **公式支持（新增）**：扫描 `$…$` / `$$…$$` / `\(…\)` / `\[…\]`（含货币启发式、跳过代码），由内置的 `lib/agyp-tex.js` 转成 MathML 插入阅读层与块级渲染；公式作为原子节点参与光标/选区/点击映射（上游原逻辑在这类节点边界上会因拿不到光标矩形而隐藏阅读层，已修正）。
3. **富文本粘贴识别 KaTeX / MathML（新增）**：`mdInline` 遇 `<math>` 时读取 `annotation[encoding="application/x-tex"]` 还原 `$…$` / `$$…$$`（含 display 块级判定），跳过 `ANNOTATION` 与 `.katex-html` 视觉副本；无 annotation 的 MathML 退回原文本遍历。
4. **React 重排自愈与重新注入生命周期**：Antigravity 的 React/Lexical 在输入时会重排输入框容器并移走插件插入的兄弟节点，`syncReading` 现在会把被移走的阅读层/光标重新挂回并恢复阅读态。每个引擎实例带 `AGYP_OWNER` 令牌（阅读层/光标上记 `__agypOwner`）；卸载时清理 `card.__dshClReading` / `__dshClReadCaret` 等逐实例状态，重新注入或重新启用后遇到旧实例残留的视图/光标会移除重建，避免新实例复用旧视图（旧监听器 + 旧 WeakMap）导致阅读层点击命中全为 `null`、无法定位光标、Backspace 删不掉字。
5. **适配层 `lib/page-client.js`**：用临时 `window.__ModuleLoader__` 垫片接住上游模块定义（不 eval、不依赖 DSH 的模块加载器）；注入 `--dsh-cl-*` 主题变量与 MathML/工具栏样式；禁用上游的 DSH React 调色板采样；管理挂载/卸载，并暴露 `window.__agypInstance`（`open`/`close`/`toggle`/`render`/`getState`/`destroy`）。
6. 上游的 `localStorage` 偏好键 `dsh-composer-live.prefs` 保持不变；DSH 专属的 chip / 文本引用 / `@` 菜单 / 停止生成按钮等逻辑未改动，在 Antigravity 中不会命中。

其余（阅读层排版、字符锚定覆盖层、工具栏、源码模式、复制/选区映射、粘贴转换、格式快捷键等）全部直接复用上游实现。

## 安装

1. 获取代码（或直接使用本地目录）：`git clone https://github.com/swh20020731swh/composer-md-preview.git`，然后把本目录放到 Antigravity 的插件目录：

   ```powershell
   Copy-Item -Recurse -Force "<项目目录>\agy-composer-preview" "$env:USERPROFILE\.gemini\config\plugins\composer-md-preview"
   ```

   macOS / Linux 对应 `~/.gemini/config/plugins/composer-md-preview`。

2. 启动 Antigravity 时开启本机调试端口（所有本地 CDP 插件共用同一个端口，无需修改 `app.asar`）：

   ```powershell
   # 例：从终端启动（路径以你的安装位置为准）
   & "$env:LOCALAPPDATA\Programs\Antigravity\Antigravity.exe" --remote-debugging-port=0
   ```

   从快捷方式启动的话，在快捷方式「目标」末尾加上 `--remote-debugging-port=0`。Antigravity 会把端口写入 `%APPDATA%\Antigravity\DevToolsActivePort`，插件靠它自动发现。

3. 重启 Antigravity（或在窗口内 `Ctrl+R` 重载），在 **Plugins** 里启用「墨览 · 输入框 Markdown/LaTeX 实时排版」。Sidecar 自动启动（端口 `19897`，被占用时随机端口），连接主窗口并注入脚本；侧栏「墨览状态」可查看 CDP 连接状态、重新注入、启用/停用实时排版。

> 开发时也可以不安装：`node sidecars/preview/server.mjs` 会自动发现正在运行的 Antigravity（需带 `--remote-debugging-port=0`）并注入当前窗口；刷新页面或重启后失效。

## 使用

1. 回到聊天输入框，直接输入即可：一旦出现 Markdown 标记或 LaTeX 公式，输入框内立即切换为排版视图；纯文本始终是原生输入框。
2. 输入卡正上方是工具栏：`B` 粗体、`I` 斜体、`<>` 行内代码、链接、列表项、代码块、选区浮动格式条开关、`</>` 源码模式、展开/收起。
3. **编辑公式源码**：点工具栏的 `</>` 进入源码模式（原生输入框显示 `$...$` / `**加粗**` 等完整标记，排版暂停），或在排版视图里用方向键把光标移进公式源码逐字修改；改完再点一次 `</>` 回到排版。
4. **复制**：在排版视图里选中文字（或 `Ctrl+A`）按 `Ctrl+C`，剪贴板得到的是原始 Markdown 源码，公式保持 `$E=mc^2$` / `$$...$$` 原样，粘贴到任何地方不会散架。
5. **从聊天回复粘贴**：从带公式的助手回复里整段复制后粘贴进输入框，标题、粗体、代码、列表会转成 Markdown，KaTeX 公式会还原为 `$…$` / `$$…$$` 并排版。修复前粘贴过的旧草稿若已变成不含 `$` 的重复文本，重新复制原回复粘贴一次即可（`Ctrl+A` 全选后粘贴）。

## 支持语法速查

- **块级**：ATX 标题 `#`–`######`、围栏代码块 ```` ``` ```` / `~~~`（语法高亮）、引用 `>`、无序/有序/任务列表（可嵌套）、GFM 表格、分割线 `---`、`$$…$$` / `\[…\]` 块级公式。
- **行内**：`` `code` ``、`[链接](url)`、`**粗体**`、`*斜体*`、`***粗斜体***`、`~~删除线~~`、`$…$` 与 `\(…\)` 行内公式。
- **货币 / 代码启发式**：闭合 `$` 前是空白、后跟数字时不触发（`$5 and $10` 不是公式）；行内代码与围栏代码块中的 `$…$` 不解析为公式。
- **LaTeX**：符号/希腊字母/运算符/箭头/定界符、`\frac \dfrac \tfrac \binom`、`\sqrt[n]{}`、`^ _` 与撇号、`\sum \prod \int \oint \bigcup…`、`\lim \max \min \sup \inf …`、`\sin \cos \log …`、`\text \textbf \textit`、`\mathbb \mathcal \mathfrak \mathbf \mathsf \mathtt`、`\vec \hat \tilde \bar \overline \underline \dot \ddot \dddot \overrightarrow`、`\overset \underset \stackrel`、`\boxed \phantom \textcolor`、`\left…\right`、`\begin{pmatrix|bmatrix|Bmatrix|vmatrix|Vmatrix|cases|matrix|array|aligned|align|gathered}…\end{...}`、间距命令 `\, \; \quad \qquad \hspace` 等。不认识的命令只让该公式回退为原始 TeX 文本，其余内容照常排版。

## 目录结构

```
agy-composer-preview/
├─ plugin.json                  插件清单（name: composer-md-preview，version 0.2.0）
├─ agy-market.json              市场元数据
├─ assets/logo.svg  assets/screenshots/
├─ lib/
│  ├─ agyp-tex.js               轻量 LaTeX → MathML 转换器（纯字符串，浏览器/Node 通用）
│  ├─ page-client.js            Antigravity 适配层：主题变量映射、挂载/卸载、__agypInstance
│  ├─ page-script.mjs           拼接注入 bundle：agyp-tex + vendor client + page-client
│  └─ cdp-injector.mjs          DevToolsActivePort 发现 + 逐页 CDP 注入（参考 azure-drop，MIT）
├─ vendor/dsh-composer-live/
│  ├─ client.js                 上游引擎（MIT，带 [agyp-port] 局部改造）
│  ├─ LICENSE                   上游 MIT 许可证
│  └─ UPSTREAM.md               上游来源、commit 与全部改动清单
├─ sidecars/preview/
│  ├─ sidecar.json              Sidecar 清单（node server.mjs，常驻重启，带侧栏 Web UI）
│  ├─ server.mjs                零依赖 HTTP 服务：/healthz /api/status /api/reinject /api/open /api/close /api/toggle
│  └─ index.html                侧栏状态/诊断面板
└─ tests/
   ├─ engine.test.mjs           Node 单元测试（LaTeX→MathML、公式扫描、bundle、清单/署名）
   ├─ build-harness.mjs         生成模拟输入框用的 tests/harness/bundle.js
   └─ harness/
      ├─ index.html             仿 Antigravity DOM/主题的浏览器测试台（浅色/深色）
      ├─ serve.mjs              静态服务（默认 4173）
      ├─ live-check.mjs         对正在运行的 Antigravity 注入并验证（只输出元数据）
      ├─ probe-live.mjs  dom-probe.mjs  theme-probe.mjs   只读探针
      └─ shot-*.png             测试台截图
```

## 开发与测试

```powershell
# 1) 单元测试（10 项）
node --test tests/engine.test.mjs

# 2) 重新生成浏览器测试台 bundle
node tests/build-harness.mjs

# 3) 启动模拟输入框页面 http://127.0.0.1:4173/
node tests/harness/serve.mjs

# 4) 向正在运行的 Antigravity 注入新 bundle 并读取状态（只输出元数据）
node tests/harness/live-check.mjs
#    输入框为空时临时键入样例验证排版/选区再清空还原（只输出元数据）
$env:AGYP_LIVE_TYPE="1"; node tests/harness/live-check.mjs
```

### 已验证范围

- **Node 单元测试 10/10 通过**：LaTeX→MathML（分式/根式/矩阵/cases/重音/变体/伸缩括号/未知宏回退）、公式扫描（`$…$`、`$$…$$`、`\(…\)`、`\[…\]`、货币与代码排除）、KaTeX 注释 TeX → `$…$` / `$$…$$` Markdown（含 `$` 回退与换行折叠）、重新注入生命周期（`AGYP_OWNER` 令牌与卸载清理）、注入 bundle 可解析且内嵌 vendored client 原文与 Antigravity 选择器、上游来源/许可证/署名、`plugin.json` 版本与 `PAGE_SCRIPT_VERSION` 一致且 README 引用文件齐全。
- **Chromium 测试台（经 ego-browser 实际操作）**：模拟 Antigravity 的嵌套 DOM 与浅/深主题；富文本样例渲染标题、列表、任务框、表格、引用、代码高亮、链接、行内/块级（含多行）公式与未知宏回退；点击公式与方向键进出公式时阅读层保持显示、光标贴边；`</>` 源码模式来回切换；空输入框真实键盘键入 `你好 **world** $a+b$` 后实时排版；展开/收起 70vh；深色主题变量映射；`Ctrl+A` + `Ctrl+C` 真实剪贴板读回原始 Markdown（`$E=mc^2$` / `$a+b$` 与 `**加粗**` 原样）；合成 KaTeX 富文本剪贴板（含 `<math><semantics><mrow>…</mrow><annotation encoding="application/x-tex">…</annotation></semantics></math>` 与 `.katex-html` 视觉副本、块级 `.katex-display`、`$5 and $10` 货币）粘贴后，源码得到 `$h \in \{2\%, 5\%, 10\%\}$`、`$0.90\times/1.00\times/1.10\times$`、`$$\displaystyle x = \frac{-b}{2a}$$`，无三重重复文本，货币保持原样，阅读层渲染 3 个含 MathML/annotation 的公式（1 个块级）、0 个回退，标题/粗体/代码正常；重新加载同一 bundle 模拟重新注入，以及 `close()` → `open()` 关闭再启用后，阅读层/光标各只剩 1 份且带当前实例令牌，点击阅读层文字命中返回有效偏移、原生编辑器获得焦点并可定位光标，`Backspace` 每次删掉 1 个字符（源码 25→24→23→22）且阅读层同步更新。
- **真实宿主（本机 Antigravity 2.41.1）**：通过 `AgypInjector` 注入 0.2.0 bundle（`forceReinject`），确认挂载无错、旧浮层已清除、工具栏 766×36 位于 766px 卡片正上方且同宽、主题变量映射为浅色值；在空输入框临时键入 `墨览测试 $E=mc^2$ **加粗**` 后确认 `readingOn/readingVisible` 为真、渲染出 1 个 MathML 公式（`data-cl-tex="E=mc^2"`）、`Home` 移出标记后粗体按排版渲染、人工移除阅读层节点后下一次 `render` 自动挂回、`Ctrl+A` 选区 20 字符包含 `$E=mc^2$` 与 `**加粗**` 且锚点在原生编辑器内；随后清空输入框、恢复初始空状态并回到原生显示。验证时 Antigravity 窗口处于隐藏/最小化状态（`visibilityState=hidden`，`requestAnimationFrame` 不触发），测试临时把页面的 `requestAnimationFrame` 垫成 `setTimeout` 以驱动引擎渲染，结束后已还原。
- **未覆盖**：把本插件放入 `~/.gemini/config/plugins` 并重启后由宿主自动拉起 Sidecar 的完整安装链路；真实窗口可见状态下的鼠标拖选、滚动、输入法组合输入与长文性能；Antigravity 弹层菜单与 `MENU_SEL`（含 `[data-base-ui-popup]`）的交互；从真实聊天窗口（而非合成剪贴板）复制的 KaTeX 回复粘贴链路；链接文字内部的公式（上游对链接标签禁用行内扫描，会显示原始 `$…$`）。

## 已知限制与说明

- 需要 Antigravity 以 `--remote-debugging-port=0` 启动，否则 Sidecar 找不到 `DevToolsActivePort`，侧栏会提示未连接。
- 公式渲染依赖 Chromium/Electron 内置 MathML Core，不引入 KaTeX/MathJax；不支持的宏回退为原始 TeX。
- 修复前从 KaTeX 富文本粘贴、已经被拍平成「视觉文字 + 原始 TeX + 视觉文字」且不含 `$` 的旧草稿无法自动逆推还原；重新从原回复复制并粘贴一次即可得到正确的 `$…$` / `$$…$$`。
- 公式在排版视图里是原子节点：要精细修改 TeX 建议用工具栏 `</>` 源码模式；光标停在某些行内标记内部时，该片段会暂时展开为原始标记（上游设计）。
- 排版视图高度上限 300px、超出内部滚动；点展开按钮为 70vh。
- 复制「不散架」依赖选区映射到原生编辑器：在排版视图内选择并复制得到原始 Markdown；若某些浏览器/扩展改写了选区或剪贴板则可能退化为浏览器默认复制。
- Sidecar 仅监听 `127.0.0.1`，校验 `Origin` 仅允许 localhost；若宿主注入了 `ANTIGRAVITY_SIDECAR_UI_TOKEN` 等环境变量则校验 `x-codeium-sidecar-token` / `x-sidecar-token` 或 `?token=`。

## License

MIT。见 [LICENSE](LICENSE)。

第三方署名：

- 引擎 [zeusxx/dsh-composer-live](https://github.com/zeusxx/dsh-composer-live) v0.6.9（MIT，Copyright (c) 2026 dsh-composer-live contributors (zeusxx)）——见 [vendor/dsh-composer-live/LICENSE](vendor/dsh-composer-live/LICENSE) 与 [UPSTREAM.md](vendor/dsh-composer-live/UPSTREAM.md)。
- CDP 注入骨架参考 [A16Nights/antigravity-azure-drop](https://github.com/A16Nights/antigravity-azure-drop)（MIT）。
