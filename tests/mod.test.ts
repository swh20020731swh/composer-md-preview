import { expect, test } from 'claude-code/testing'
import { buildPreview, texToUnicode } from '../hooks/preview.mjs'
import { layoutTypesetPreview } from '../hooks/typeset.mjs'

const DEMO_DRAFT = `# Markdown/LaTeX 预览示例

- **加粗**、*斜体*、~~删除线~~、\`行内代码\`
- 行内公式：$E = mc^2$ 和分式 $\\frac{a+b}{2x}$

> 块级公式：

$$\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}$$

| 项目 | 公式 |
| --- | --- |
| 勾股 | $\\sqrt{x^2+y^2}$ |
| 矩阵 | $\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}$ |`

const PLUGIN = 'composer-md-preview'

const BAND = {
  hasSurvey: false,
  isCollapsed: false,
  isWorking: false,
  maxRows: 20,
  bodyColumns: 80,
  scroll: { offset: 0, bodyRows: 18 },
  view: {},
} as const

const RUN_INPUT = {
  args: '',
  origin: { kind: 'composer' },
  presentation: { isFullscreen: false, columns: 80 },
} as const

async function startSession($: any, on: any, text: string) {
  on('command.register', () => ({ value: { command: 'md-preview' } }))
  on('prompt.read', () => ({ value: { text, cursor: text.length } }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
}

test('texToUnicode renders common LaTeX to readable Unicode', () => {
  expect(texToUnicode('x^2+\\frac{1}{2}')).toBe('x²+1/2')
  expect(texToUnicode('\\sqrt{x+1}')).toBe('√(x+1)')
  expect(texToUnicode('\\frac{a+b}{2x}')).toBe('(a+b)/(2x)')
  expect(texToUnicode('\\alpha\\le\\beta')).toBe('α≤β')
  expect(texToUnicode('\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}')).toBe('(a  b; c  d)')
  expect(texToUnicode('\\lim_{x \\to 0}\\frac{\\sin x}{x}=1')).toContain('(sin x)/x')
  expect(texToUnicode('\\unknowncommand{x}')).toBe('\\unknowncommand{x}')
})

test('buildPreview keeps markdown, converts math, and skips code/currency', () => {
  const source = [
    '## 标题',
    '',
    '- **粗体** 和 $x^2+\\frac{1}{2}$',
    '',
    '$$\\sum_{i=1}^n i$$',
    '',
    '```',
    '$not math$',
    '```',
    '',
    '价格 $5 和 $10。',
  ].join('\n')
  const preview = buildPreview(source)
  expect(preview).not.toBeNull()
  expect(preview?.formulaCount).toBe(2)
  expect(preview?.markdown).toContain('## 标题')
  expect(preview?.markdown).toContain('**粗体**')
  expect(preview?.markdown).toContain('x²+1/2')
  expect(preview?.markdown).toContain('∑ᵢ₌₁ⁿ i')
  expect(preview?.markdown).toContain('$not math$')
  expect(preview?.markdown).toContain('$5')
})

test('buildPreview handles \\(...\\) and \\[...\\] delimiters', () => {
  const preview = buildPreview('行内 \\(\\frac{a+b}{2x}\\) 与块级\n\\[\\sqrt{x^2+y^2}\\]')
  expect(preview?.formulaCount).toBe(2)
  expect(preview?.markdown).toContain('(a+b)/(2x)')
  expect(preview?.markdown).toContain('√(x²+y²)')
})

test('buildPreview truncates long drafts and ignores plain text', () => {
  const long = Array.from({ length: 40 }, (_, i) => `- 第 ${i + 1} 行 **内容**`).join('\n')
  const preview = buildPreview(long)
  expect(preview?.truncated).toBe(true)
  expect(preview?.markdown).toContain('（预览已截断）')
  expect(preview!.markdown.length).toBeLessThan(1400)
  expect(buildPreview('只是普通文字，没有公式。')).toBeNull()
  expect(buildPreview('   ')).toBeNull()
})

test('buildPreview ignores placeholder examples like $...$ and $$...$$', () => {
  const plain = '本会话的 Mod 已加载，可在输入框输入带 Markdown 或 $...$ / $$...$$ 公式的草稿。'
  expect(buildPreview(plain)).toBeNull()

  const withMarkdown = '**加粗** 与 $...$ 以及 $$...$$ 和 \\(...\\) 示例'
  const preview = buildPreview(withMarkdown)
  expect(preview?.formulaCount).toBe(0)
  expect(preview?.markdown).toContain('**加粗**')
  expect(preview?.markdown).toContain('$...$')
  expect(preview?.markdown).toContain('$$...$$')
  expect(preview?.markdown).toContain('\\(...\\)')
})

test('layoutTypesetPreview typesets formulas as self-contained MathJax SVG', () => {
  const result = layoutTypesetPreview(DEMO_DRAFT, { width: 760, theme: 'dark' })
  expect(result).not.toBeNull()
  expect(result?.formulaCount).toBe(5)
  const svgs = result!.parts.filter(part => part.type === 'svg') as any[]
  const markdown = result!.parts.filter(part => part.type === 'markdown') as any[]
  expect(svgs.length).toBeGreaterThanOrEqual(3)
  expect(markdown.map(part => part.text).join('\n')).toContain('# Markdown/LaTeX 预览示例')
  expect(markdown.map(part => part.text).join('\n')).toContain('> 块级公式：')

  const sources = svgs.map(part => part.source).join('\n')
  const alts = svgs.map(part => part.alt).join('\n')
  expect(sources).toContain('<svg xmlns="http://www.w3.org/2000/svg"')
  expect(sources).toContain('viewBox=')
  expect(sources).toContain('data-mml-node')
  expect(sources).toContain('<path')
  expect(sources).toContain('font-weight="700"')
  expect(sources).toContain('font-style="italic"')
  expect(sources).toContain('line-through')
  expect(sources).toContain('行内代码')
  expect(sources).toContain('#e6edf3')
  expect(alts).toContain('E=mc²')
  expect(alts).toContain('(a+b)/(2x)')
  expect(alts).toContain('∑ᵢ₌₁ⁿ i=(n(n+1))/2')
  expect(alts).toContain('√(x²+y²)')
  expect(alts).toContain('(a b; c d)')
  for (const part of svgs) {
    expect(part.width).toBe(760)
    expect(part.height).toBeGreaterThan(10)
    expect(part.source.length).toBeLessThanOrEqual(131072)
  }

  const light = layoutTypesetPreview('公式 $x^2$', { width: 500, theme: 'light' })
  expect(light?.parts[0]?.type).toBe('svg')
  expect((light!.parts[0] as any).source).toContain('#1f2328')

  expect(layoutTypesetPreview('## 普通标题\n\n**加粗**', { width: 500 })).toBeNull()
  expect(layoutTypesetPreview('示例 $...$ 与 $$...$$', { width: 500 })).toBeNull()
})

test('layoutTypesetPreview renders \\frac, \\sqrt, scripts and matrices as vector layout', () => {
  const result = layoutTypesetPreview(
    '行内 $\\frac{a+b}{2x}$、$x_i^2$、$\\sqrt[3]{x}$、$\\vec{F}=m\\vec{a}$ 与块级\n\\[\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}\\]',
    { width: 640, theme: 'dark' },
  )
  expect(result?.formulaCount).toBe(5)
  const svgs = result!.parts.filter(part => part.type === 'svg') as any[]
  expect(svgs.length).toBe(2)
  // Inline fraction and block matrix are vector paths, not Unicode replacement text.
  expect(svgs[0].source).toContain('data-mml-node="mfrac"')
  expect(svgs[0].source).toContain('data-mml-node="mroot"')
  expect(svgs[0].source).toContain('data-mml-node="msubsup"')
  expect(svgs[1].source).toContain('data-mml-node="mtable"')
  expect(svgs[1].alt).toContain('(a b; c d)')
})

test('layoutTypesetPreview auto theme follows prefers-color-scheme and fitHeight scales to the band', () => {
  const auto = layoutTypesetPreview(DEMO_DRAFT, {
    width: 760,
    theme: 'auto',
    fallbackTheme: 'light',
  })
  const autoSource = (auto!.parts.find(part => part.type === 'svg') as any).source
  expect(autoSource).toContain('@media (prefers-color-scheme:dark)')
  expect(autoSource).toContain('--c-fg:#1f2328')
  expect(autoSource).toContain('--c-fg:#e6edf3')
  expect(autoSource).toContain('fill="var(--c-fg)"')

  const forced = layoutTypesetPreview(DEMO_DRAFT, { width: 760, theme: 'light' })
  const forcedSource = (forced!.parts.find(part => part.type === 'svg') as any).source
  expect(forcedSource).toContain(':root{--c-fg:#1f2328')
  expect(forcedSource).not.toContain('prefers-color-scheme')

  const full = layoutTypesetPreview(DEMO_DRAFT, { width: 760, theme: 'auto' })!
  const fullHeight = full.parts
    .filter(part => part.type === 'svg')
    .reduce((sum, part: any) => sum + part.height, 0)
  const fitted = layoutTypesetPreview(DEMO_DRAFT, {
    width: 760,
    theme: 'auto',
    maxHeight: 600,
    fitHeight: 220,
  })!
  const fittedSvgs = fitted.parts.filter(part => part.type === 'svg') as any[]
  expect(fitted.truncated).toBe(false)
  expect(fittedSvgs.length).toBe(full.parts.filter(part => part.type === 'svg').length)
  const fittedHeight = fittedSvgs.reduce((sum, part) => sum + part.height, 0)
  expect(fittedHeight).toBeLessThan(fullHeight)
  expect(fittedHeight).toBeLessThanOrEqual(220)
  expect(fittedSvgs[0].width).toBeLessThan(760)
})

test('AbovePrompt shows the live preview on every surface', async ($, on) => {
  await startSession($, on, '## 你好\n\n公式 $x^2+\\frac{1}{2}$')

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({
      plugin: PLUGIN,
      surface,
      component: 'AbovePrompt',
      props: BAND,
    })

    const markdown = await ui.find({ type: 'Markdown' })
    expect(markdown?.text).toContain('## 你好')
    if (surface === 'terminal') {
      expect(markdown?.text).toContain('x²+1/2')
      expect(await ui.find({ type: 'Svg' })).toBeUndefined()
    } else {
      const svgs = await ui.findAll({ type: 'Svg' })
      expect(svgs.length).toBe(1)
      const source = (svgs[0] as any).props.source as string
      expect(source).toContain('data-mml-node="mfrac"')
      expect(source).toContain('<path')
      expect((svgs[0] as any).props.alt).toContain('x²+1/2')
      expect((svgs[0] as any).props.width).toBeGreaterThan(200)
    }
    expect(await ui.find({ type: 'Text', text: /Markdown\/LaTeX 预览/ })).toBeTruthy()
    await ui.unmount()
  }
})

test('AbovePrompt stays out of the way for plain drafts and surveys', async ($, on) => {
  let text = '只是普通文字，没有 Markdown 或公式。'
  on('command.register', () => ({ value: { command: 'md-preview' } }))
  on('prompt.read', () => ({ value: { text, cursor: text.length } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const plain = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'desktop',
    component: 'AbovePrompt',
    props: BAND,
  })
  expect(await plain.find({ type: 'Markdown' })).toBeUndefined()
  expect(await plain.find({ type: 'Text', text: /Markdown\/LaTeX 预览/ })).toBeUndefined()
  await plain.unmount()

  text = '## 标题\n\n**粗体**'
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const surveyed = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'desktop',
    component: 'AbovePrompt',
    props: { ...BAND, hasSurvey: true },
  })
  expect(await surveyed.find({ type: 'Markdown' })).toBeUndefined()
  await surveyed.unmount()
})

test('/md-preview toggles the preview', async ($, on) => {
  await startSession($, on, '## 标题\n\n- **粗体**')

  const ui = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'desktop',
    component: 'AbovePrompt',
    props: BAND,
  })
  expect(await ui.find({ type: 'Markdown' })).toBeTruthy()

  const hidden = await $.command.run({ command: 'md-preview', ...RUN_INPUT })
  expect(hidden.text).toContain('已隐藏')
  expect(await ui.find({ type: 'Markdown' })).toBeUndefined()

  const shown = await $.command.run({ command: 'md-preview', ...RUN_INPUT })
  expect(shown.text).toContain('已显示')
  expect(await ui.find({ type: 'Markdown' })).toBeTruthy()
  await ui.unmount()
})

test('/md-preview 浅色/深色/自动 switches preview palette', async ($, on) => {
  await startSession($, on, '公式 $x^2+\\frac{1}{2}$')
  const ui = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'desktop',
    component: 'AbovePrompt',
    props: BAND,
  })
  const initial = (await ui.find({ type: 'Svg' })) as any
  expect(initial.props.source).toContain('prefers-color-scheme')

  const dark = await $.command.run({ command: 'md-preview', ...RUN_INPUT, args: '深色' })
  expect(dark.text).toContain('深色')
  const darkSvg = (await ui.find({ type: 'Svg' })) as any
  expect(darkSvg.props.source).toContain(':root{--c-fg:#e6edf3')
  expect(darkSvg.props.source).not.toContain('prefers-color-scheme')

  const light = await $.command.run({ command: 'md-preview', ...RUN_INPUT, args: '浅色' })
  expect(light.text).toContain('浅色')
  const lightSvg = (await ui.find({ type: 'Svg' })) as any
  expect(lightSvg.props.source).toContain(':root{--c-fg:#1f2328')
  expect(lightSvg.props.source).not.toContain('prefers-color-scheme')

  const auto = await $.command.run({ command: 'md-preview', ...RUN_INPUT, args: '自动' })
  expect(auto.text).toContain('自动')
  const autoSvg = (await ui.find({ type: 'Svg' })) as any
  expect(autoSvg.props.source).toContain('prefers-color-scheme')
  await ui.unmount()
})

test('/md-preview demo fills a sample draft with bold and formulas', async ($, on) => {
  let filledText = ''
  on('command.register', () => ({ value: { command: 'md-preview' } }))
  on('prompt.read', () => ({ value: { text: '', cursor: 0 } }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('prompt.fill', (_: any, e: any) => {
    filledText = e.text
    return { isFilled: true, text: e.text, cursor: e.text.length }
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const result = await $.command.run({ ...RUN_INPUT, command: 'md-preview', args: 'demo' })
  expect(result.text).toContain('示例草稿')
  expect(filledText).toContain('**加粗**')
  expect(filledText).toContain('$E = mc^2$')
  expect(filledText).toContain('$$\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}$$')

  const ui = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'desktop',
    component: 'AbovePrompt',
    props: BAND,
  })
  const markdowns = await ui.findAll({ type: 'Markdown' })
  const markdownText = markdowns.map((item: any) => item.text).join('\n')
  expect(markdownText).toContain('# Markdown/LaTeX 预览示例')
  expect(markdownText).toContain('> 块级公式：')

  const svgs = await ui.findAll({ type: 'Svg' })
  expect(svgs.length).toBeGreaterThanOrEqual(3)
  const sources = svgs.map((item: any) => item.props.source).join('\n')
  const alts = svgs.map((item: any) => item.props.alt).join('\n')
  expect(sources).toContain('加粗')
  expect(sources).toContain('font-weight="700"')
  expect(sources).toContain('font-style="italic"')
  expect(sources).toContain('line-through')
  expect(sources).toContain('行内代码')
  expect(sources).toContain('data-mml-node="mfrac"')
  expect(sources).toContain('data-mml-node="msqrt"')
  expect(sources).toContain('data-mml-node="mtable"')
  expect(alts).toContain('E=mc²')
  expect(alts).toContain('∑ᵢ₌₁ⁿ i=(n(n+1))/2')
  expect(alts).toContain('√(x²+y²)')
  expect(alts).toContain('(a b; c d)')
  await ui.unmount()

  const terminal = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'AbovePrompt',
    props: BAND,
  })
  const terminalMarkdown = await terminal.find({ type: 'Markdown' })
  expect(terminalMarkdown?.text).toContain('E=mc²')
  expect(terminalMarkdown?.text).toContain('∑ᵢ₌₁ⁿ i=(n(n+1))/2')
  expect(await terminal.find({ type: 'Svg' })).toBeUndefined()
  await terminal.unmount()
})

test('prompt.submit clears the preview after a draft is sent', async ($, on) => {
  let boxText = '## 草稿\n\n- **加粗** 与 $x^2$'
  on('command.register', () => ({ value: { command: 'md-preview' } }))
  on('prompt.read', () => ({ value: { text: boxText, cursor: boxText.length } }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const ui = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'desktop',
    component: 'AbovePrompt',
    props: BAND,
  })
  expect(await ui.find({ type: 'Markdown' })).toBeTruthy()
  expect(await ui.find({ type: 'Svg' })).toBeTruthy()

  const submitted = boxText
  // 宿主在提交时可能还没来得及清空 prompt.read，或返回的文本与 e.text 有空白差异；
  // 成功提交后预览都必须收起。
  boxText = submitted + '\n'
  await $.prompt.submit({ text: submitted, wait: false, origin: { kind: 'composer' } })
  expect(await ui.find({ type: 'Markdown' })).toBeUndefined()
  expect(await ui.find({ type: 'Svg' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /Markdown\/LaTeX 预览/ })).toBeUndefined()
  await ui.unmount()
})
