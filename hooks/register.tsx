import type { Register } from 'claude-code'
import type { PreviewResult } from './preview.mjs'
import type { TypesetPreview } from './typeset.mjs'
import { buildPreview } from './preview.mjs'
import { layoutTypesetPreview } from './typeset.mjs'

const COMMAND = 'md-preview'

const DEMO_DRAFT = `# Markdown/LaTeX 预览示例

- **加粗**、*斜体*、~~删除线~~、\`行内代码\`
- 行内公式：$E = mc^2$ 和分式 $\\frac{a+b}{2x}$

> 块级公式：

$$\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}$$

| 项目 | 公式 |
| --- | --- |
| 勾股 | $\\sqrt{x^2+y^2}$ |
| 矩阵 | $\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}$ |`

let draft = ''
let draftReady = false
let visible = true
let themeMode: 'auto' | 'light' | 'dark' = 'auto'
let themeFallback: 'dark' | 'light' = 'light'
let themeFallbackResolved = false
let themeConfigChecked = false
let themeConfigPending = false

let previewSource = ''
let cachedPreview: PreviewResult | null = null
let previewValid = false

let typesetSource = ''
let typesetWidth = 0
let typesetTheme = ''
let typesetMaxHeight = 0
let cachedTypeset: TypesetPreview | null = null
let typesetValid = false

function setDraft(text: string) {
  draft = text
  previewValid = false
  typesetValid = false
}

function currentPreview(text: string): PreviewResult | null {
  if (previewValid && previewSource === text) return cachedPreview
  cachedPreview = buildPreview(text)
  previewSource = text
  previewValid = true
  return cachedPreview
}

function currentTypeset(
  text: string,
  width: number,
  theme: 'auto' | 'dark' | 'light',
  fallbackTheme: 'dark' | 'light',
  budget: number,
): TypesetPreview | null {
  const themeKey = theme === 'auto' ? `auto:${fallbackTheme}` : theme
  if (
    typesetValid &&
    typesetSource === text &&
    typesetWidth === width &&
    typesetTheme === themeKey &&
    typesetMaxHeight === budget
  ) {
    return cachedTypeset
  }
  cachedTypeset = layoutTypesetPreview(text, {
    width,
    theme,
    fallbackTheme,
    maxHeight: Math.round(budget / 0.68),
    fitHeight: budget,
  })
  typesetSource = text
  typesetWidth = width
  typesetTheme = themeKey
  typesetMaxHeight = budget
  typesetValid = true
  return cachedTypeset
}

function previewWidth(bodyColumns: number): number {
  const columns = Number.isFinite(bodyColumns) && bodyColumns > 0 ? bodyColumns : 80
  return Math.max(240, Math.min(900, Math.round(columns * 7.6)))
}

function interpretTheme(value: unknown, options?: unknown): 'dark' | 'light' | null {
  const candidates: unknown[] = [value]
  if (Array.isArray(options)) {
    if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < options.length) {
      candidates.push(options[value])
    }
    if (typeof value === 'string') {
      const index = Number(value)
      if (Number.isInteger(index) && index >= 0 && index < options.length) {
        candidates.push(options[index])
      }
    }
  }
  for (const candidate of candidates) {
    const text = String(candidate ?? '').toLowerCase()
    if (!text) continue
    if (/light|浅|亮|白|日间/.test(text)) return 'light'
    if (/dark|深|暗|黑|夜间/.test(text)) return 'dark'
  }
  return null
}

function setThemeValue(value: unknown, options?: unknown): boolean {
  const mode = interpretTheme(value, options)
  if (!mode) return false
  const changed = mode !== themeFallback || !themeFallbackResolved
  themeFallback = mode
  themeFallbackResolved = true
  if (changed) typesetValid = false
  return changed
}

let themeConfigAttempts = 0
const THEME_CONFIG_MAX_ATTEMPTS = 3

async function refreshTheme($: any): Promise<boolean> {
  if (themeConfigPending) return false
  if (themeConfigAttempts >= THEME_CONFIG_MAX_ATTEMPTS) {
    themeConfigChecked = true
    return false
  }
  themeConfigAttempts += 1
  themeConfigPending = true
  let found = false
  try {
    const rows = await $.config.list()
    const row = Array.isArray(rows)
      ? rows.find((item: any) => item && item.key === 'theme')
      : undefined
    if (row) {
      found = true
      return setThemeValue(row.value, row.options)
    }
  } catch {
    // 宿主没有设置面板（如测试环境）时沿用默认浅色，可用 /md-preview 深色 手动切换。
  } finally {
    themeConfigPending = false
    if (found) themeConfigChecked = true
  }
  return false
}

function previewBudget(e: any): number {
  const props = e && e.props ? e.props : {}
  const rows = Number(props?.scroll?.bodyRows) || Number(props?.maxRows) || 0
  if (Number.isFinite(rows) && rows > 0) {
    // 卡片高度约等于 band 的行预算；留一点余量给外层内边距与底部说明。
    return Math.max(140, Math.min(560, Math.round(rows * 17) - 6))
  }
  return 290
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const box = await $.prompt.read()
    setDraft(box.text)
    draftReady = true
    await $.command.register({
      name: COMMAND,
      description: '显示/隐藏 Claude Code 输入框上方的 Markdown/LaTeX 实时预览',
    })
    await refreshTheme($)
    return next(e)
  })

  on('config.set', { key: 'theme' }, async ($, e, next) => {
    const result = await next(e)
    themeMode = 'auto'
    setThemeValue(e.value)
    $.ui.invalidate('ui.render')
    return result
  })

  on('command.run', { command: COMMAND }, async ($, e, next) => {
    const args = String(e.args ?? '').trim()
    const lowerArgs = args.toLowerCase()
    if (lowerArgs === '浅色' || lowerArgs === 'light') {
      themeMode = 'light'
      typesetValid = false
      $.ui.invalidate('ui.render')
      return { text: 'Markdown/LaTeX 预览：配色已切换为浅色（可用 /md-preview 深色 或 自动 切换）。' }
    }
    if (lowerArgs === '深色' || lowerArgs === 'dark') {
      themeMode = 'dark'
      typesetValid = false
      $.ui.invalidate('ui.render')
      return { text: 'Markdown/LaTeX 预览：配色已切换为深色（可用 /md-preview 浅色 或 自动 切换）。' }
    }
    if (lowerArgs === '自动' || lowerArgs === 'auto') {
      themeMode = 'auto'
      themeConfigChecked = false
      themeConfigAttempts = 0
      await refreshTheme($)
      typesetValid = false
      $.ui.invalidate('ui.render')
      return { text: 'Markdown/LaTeX 预览：配色已恢复自动跟随主题。' }
    }
    if (args === 'demo' || args === '示例') {
      const filled = await $.prompt.fill({ text: DEMO_DRAFT, mode: 'replace' })
      visible = true
      if (filled.isFilled) setDraft(DEMO_DRAFT)
      $.ui.invalidate('ui.render')
      return {
        text: filled.isFilled
          ? 'Markdown/LaTeX 预览：已填入示例草稿（标题、加粗、列表、表格、行内与块级公式）。'
          : 'Markdown/LaTeX 预览：当前会话没有可写入的输入框。',
      }
    }
    visible = !visible
    $.ui.invalidate('ui.render')
    return {
      text: visible
        ? 'Markdown/LaTeX 预览：已显示（输入框上方将实时呈现 Markdown/LaTeX 排版）。'
        : 'Markdown/LaTeX 预览：已隐藏（输入 /md-preview 可再次显示）。',
    }
  })

  on('prompt.edit', async ($, e, next) => {
    const result = await next(e)
    setDraft(result.text)
    $.ui.invalidate('ui.render')
    return result
  })

  on('prompt.change', ($, e, next) => {
    setDraft(e.text)
    $.ui.invalidate('ui.render')
    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    const result = await next(e)
    // 成功提交后草稿已经变成聊天消息，宿主会清空输入框但不一定再发 prompt.change；
    // 直接清空草稿并刷新，避免旧预览残留。提交被拦截（drop）且草稿还在时保留预览。
    const dropped = Boolean(result && 'drop' in result && (result as any).drop)
    if (!dropped) {
      setDraft('')
      $.ui.invalidate('ui.render')
    }
    return result
  })

  on('turn.start', async ($, e, next) => {
    const result = await next(e)
    if (!e.agentId) {
      // 兜底：主回合开始时以输入框实际草稿为准（提交的提示词若还在输入框读数里则视为已发送）。
      let synced = false
      let remaining = ''
      try {
        const box = await $.prompt.read()
        if (box && typeof box.text === 'string') {
          remaining = box.text
          synced = true
        }
      } catch {
        synced = false
      }
      if (synced) {
        const turnText = String(e.text ?? '').trim()
        if (turnText && remaining.trim() === turnText) remaining = ''
        if (remaining !== draft) {
          setDraft(remaining)
          $.ui.invalidate('ui.render')
        }
      }
    }
    return result
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (!visible || e.props.hasSurvey || e.props.isCollapsed) return next(e)
    if (!draftReady) {
      const box = await $.prompt.read()
      setDraft(box.text)
      draftReady = true
    }
    if (!draft.trim()) return next(e)
    const preview = currentPreview(draft)
    if (!preview) return next(e)

    const formulaNote = preview.formulaCount > 0 ? ` · 公式 ${preview.formulaCount}` : ''

    if (e.surface !== 'terminal' && preview.formulaCount > 0) {
      if (!themeConfigChecked && !themeConfigPending) {
        void refreshTheme($).then(changed => {
          if (changed) $.ui.invalidate('ui.render')
        })
      }
      const width = previewWidth(e.props.bodyColumns)
      const budget = previewBudget(e)
      const typeset = currentTypeset(draft, width, themeMode, themeFallback, budget)
      if (typeset && typeset.parts.some(part => part.type === 'svg')) {
        const { Box, Markdown, Svg, Text } = $.ui.resolve(e)
        const truncatedNote = typeset.truncated || preview.truncated ? ' · 已截断' : ''
        return (
          <Box flexDirection="column">
            {typeset.parts.map((part, index) =>
              part.type === 'markdown' ? (
                <Markdown key={`md-${index}`} text={part.text} />
              ) : (
                <Svg
                  key={`svg-${index}`}
                  source={part.source}
                  alt={part.alt}
                  width={part.width}
                  height={part.height}
                />
              ),
            )}
            <Text dimColor size="caption">
              Markdown/LaTeX 预览{formulaNote}
              {truncatedNote} · 矢量公式 · /md-preview 隐藏
            </Text>
          </Box>
        )
      }
    }

    const { Box, Markdown, Text } = $.ui.resolve(e)
    const truncatedNote = preview.truncated ? ' · 已截断' : ''

    return (
      <Box flexDirection="column">
        <Markdown text={preview.markdown} />
        <Text dimColor size="caption">
          Markdown/LaTeX 预览{formulaNote}
          {truncatedNote} · /md-preview 隐藏
        </Text>
      </Box>
    )
  })
}
