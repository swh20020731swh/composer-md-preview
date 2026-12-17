// 墨览 · 矢量排版层（Claude Code Mod）
//
// 输入框里的草稿含 LaTeX 公式时，把含公式的 Markdown 块交给离线 MathJax SVG
// 输出排成真正的数学排版（分式上下堆叠、根号、上下标、矩阵、求和/积分上下限），
// 再拼成自包含的 <svg> 字符串交给 Claude Code 的 Svg 元素显示。不含公式的块
// 仍用 Claude Code 原生 Markdown 元素渲染；终端没有 Svg 时回退到 preview.mjs
// 的 Unicode 预览。无 DOM、无 Node API。
import {
  MAX_SOURCE_SCAN,
  texToUnicode,
  looksLikeFormula,
  findClosingBackticks,
  findClosingDoubleDollar,
  findClosingSingleDollar,
} from './preview.mjs'
import { texToSvg } from './mathjax/mathjax-svg.mjs'

const MAX_PREVIEW_CHARS = 1200
const MAX_SVG_SOURCE = 131072
const DEFAULT_MAX_HEIGHT = 360

const PALETTES = {
  dark: {
    fg: '#e6edf3',
    muted: '#9da7b3',
    link: '#6cb6ff',
    codeBg: 'rgba(110,118,129,0.32)',
    codeFg: '#e6edf3',
    border: 'rgba(240,246,252,0.18)',
    headerBg: 'rgba(240,246,252,0.06)',
    quoteBar: '#484f58',
  },
  light: {
    fg: '#1f2328',
    muted: '#59636e',
    link: '#0969da',
    codeBg: 'rgba(175,184,193,0.25)',
    codeFg: '#1f2328',
    border: 'rgba(31,35,40,0.16)',
    headerBg: 'rgba(175,184,193,0.18)',
    quoteBar: '#d0d7de',
  },
}

const FONT_FAMILY =
  "-apple-system,BlinkMacSystemFont,'Segoe UI','Microsoft YaHei','PingFang SC','Noto Sans CJK SC','Hiragino Sans GB',sans-serif"
const MONO_FAMILY =
  "ui-monospace,SFMono-Regular,Menlo,Consolas,'Cascadia Mono','Liberation Mono',monospace"

function round(value, digits = 2) {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function escapeText(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function escapeAttr(value) {
  return escapeText(value).replace(/"/g, '&quot;').replace(/'/g, '&apos;')
}

// ---------------------------------------------------------------------------
// MathJax SVG cache
// ---------------------------------------------------------------------------

const MATH_CACHE = new Map()
const MAX_MATH_CACHE = 400
const MATH_ERROR_RE = /data-mjx-error|<merror|fill="red"|stroke="red"/

function loadMath(tex, display) {
  const key = `${display ? 'D' : 'I'}:${tex}`
  if (MATH_CACHE.has(key)) return MATH_CACHE.get(key)

  let math = null
  try {
    const raw = texToSvg(tex, display)
    if (raw && !MATH_ERROR_RE.test(raw)) {
      const viewBox = raw.match(/viewBox="([^"]+)"/)
      const openTag = raw.match(/^<svg[^>]*>/)
      const closeAt = raw.lastIndexOf('</svg>')
      if (viewBox && openTag && closeAt > openTag[0].length) {
        const [minX, minY, w, h] = viewBox[1]
          .trim()
          .split(/[\s,]+/)
          .map(Number)
        if (
          [minX, minY, w, h].every(Number.isFinite) &&
          w > 0 &&
          h > 0
        ) {
          const inner = raw
            .slice(openTag[0].length, closeAt)
            .replaceAll('currentColor', '__MJX_COLOR__')
          const idMatch = inner.match(/id="(MJX-\d+-)/)
          math = {
            inner,
            widthEm: w / 1000,
            ascentEm: -minY / 1000,
            descentEm: (h + minY) / 1000,
            idPrefix: idMatch ? idMatch[1] : null,
          }
        }
      }
    }
  } catch {
    math = null
  }

  if (MATH_CACHE.size >= MAX_MATH_CACHE) {
    const oldest = MATH_CACHE.keys().next().value
    MATH_CACHE.delete(oldest)
  }
  MATH_CACHE.set(key, math)
  return math
}

function getMathInner(ctx, math) {
  const prefix = math.idPrefix
  if (!prefix) return math.inner
  if (!ctx.usedIds.has(prefix)) {
    ctx.usedIds.add(prefix)
    return math.inner
  }
  let n = 2
  while (ctx.usedIds.has(`${prefix}x${n}-`)) n++
  const nextPrefix = `${prefix}x${n}-`
  ctx.usedIds.add(nextPrefix)
  return math.inner.split(prefix).join(nextPrefix)
}

// ---------------------------------------------------------------------------
// Inline Markdown + math parser
// ---------------------------------------------------------------------------

function parseInline(source) {
  const runs = []
  parseInlineInto(String(source ?? ''), {}, runs)
  return runs
}

function parseInlineInto(src, style, runs) {
  let i = 0
  let buf = ''
  const pushBuf = () => {
    if (buf) {
      runs.push({ type: 'text', text: buf, style: { ...style } })
      buf = ''
    }
  }

  while (i < src.length) {
    const ch = src[i]

    if (ch === '\\') {
      const next = src[i + 1]
      if (next === '(' || next === '[') {
        const close = next === '(' ? '\\)' : '\\]'
        const end = src.indexOf(close, i + 2)
        if (end !== -1) {
          const tex = src.slice(i + 2, end)
          if (looksLikeFormula(tex)) {
            pushBuf()
            runs.push({ type: 'math', tex, display: next === '[' })
            i = end + 2
            continue
          }
        }
      }
      if (next === undefined) {
        buf += ch
        i++
        continue
      }
      if (/[\\`*_{}[\]()#+\-.!~|$<>]/.test(next)) {
        buf += next
        i += 2
        continue
      }
      buf += ch
      i++
      continue
    }

    if (ch === '`') {
      let run = 1
      while (src[i + run] === '`') run++
      const close = findClosingBackticks(src, i + run, run)
      if (close !== -1) {
        let code = src.slice(i + run, close)
        if (code.startsWith(' ') && code.endsWith(' ') && code.trim()) {
          code = code.slice(1, -1)
        }
        pushBuf()
        runs.push({ type: 'text', text: code, style: { ...style, code: true } })
        i = close + run
        continue
      }
      buf += src.slice(i, i + run)
      i += run
      continue
    }

    if (ch === '$') {
      if (src[i + 1] === '$') {
        const end = findClosingDoubleDollar(src, i + 2)
        if (end !== -1) {
          const tex = src.slice(i + 2, end)
          if (looksLikeFormula(tex)) {
            pushBuf()
            runs.push({ type: 'math', tex, display: true })
            i = end + 2
            continue
          }
        }
        buf += '$'
        i++
        continue
      }
      const next = src[i + 1]
      if (next && !/\s/.test(next) && next !== '$') {
        const end = findClosingSingleDollar(src, i + 1)
        if (end !== -1) {
          const tex = src.slice(i + 1, end)
          if (looksLikeFormula(tex)) {
            pushBuf()
            runs.push({ type: 'math', tex, display: false })
            i = end + 1
            continue
          }
        }
      }
      buf += '$'
      i++
      continue
    }

    if ((ch === '*' || ch === '_') && src[i + 1] === ch) {
      const delim = ch + ch
      const end = src.indexOf(delim, i + 2)
      if (end > i + 2) {
        pushBuf()
        parseInlineInto(src.slice(i + 2, end), { ...style, bold: true }, runs)
        i = end + 2
        continue
      }
    }

    if (ch === '~' && src[i + 1] === '~') {
      const end = src.indexOf('~~', i + 2)
      if (end > i + 2) {
        pushBuf()
        parseInlineInto(src.slice(i + 2, end), { ...style, strike: true }, runs)
        i = end + 2
        continue
      }
    }

    if (ch === '*' || ch === '_') {
      const prev = src[i - 1] ?? ''
      const next = src[i + 1] ?? ''
      const intraword = ch === '_' && /\w/.test(prev) && /\w/.test(next)
      if (!intraword && next && !/\s/.test(next)) {
        let end = -1
        for (let j = i + 1; j < src.length; j++) {
          if (src[j] === '\\') {
            j++
            continue
          }
          if (src[j] === ch) {
            const before = src[j - 1] ?? ''
            const after = src[j + 1] ?? ''
            if (before && !/\s/.test(before) && !(ch === '_' && /\w/.test(after))) {
              end = j
              break
            }
          }
        }
        if (end > i + 1) {
          pushBuf()
          parseInlineInto(src.slice(i + 1, end), { ...style, italic: true }, runs)
          i = end + 1
          continue
        }
      }
    }

    if (ch === '!' && src[i + 1] === '[') {
      const close = src.indexOf('](', i + 2)
      if (close !== -1) {
        const end = src.indexOf(')', close + 2)
        if (end !== -1) {
          pushBuf()
          parseInlineInto(src.slice(i + 2, close), { ...style, link: true }, runs)
          i = end + 1
          continue
        }
      }
    }

    if (ch === '[') {
      const close = src.indexOf('](', i + 1)
      if (close !== -1) {
        const end = src.indexOf(')', close + 2)
        if (end !== -1) {
          pushBuf()
          parseInlineInto(src.slice(i + 1, close), { ...style, link: true }, runs)
          i = end + 1
          continue
        }
      }
    }

    buf += ch
    i++
  }
  pushBuf()
}

function runsHaveMath(runs) {
  return runs.some(run => run.type === 'math')
}

function countRunsMath(runs) {
  let count = 0
  for (const run of runs) if (run.type === 'math') count++
  return count
}

// ---------------------------------------------------------------------------
// Atoms and measurement
// ---------------------------------------------------------------------------

function isWideChar(ch) {
  return /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6]/.test(ch)
}

const NARROW_CHARS = new Set([...'ilI.,;:\'|!`'])
const WIDE_CHARS = new Set([...'mwMW@%'])

function charWidthEm(ch) {
  if (/\s/.test(ch)) return 0.28
  if (isWideChar(ch)) return 1
  if (NARROW_CHARS.has(ch)) return 0.29
  if (WIDE_CHARS.has(ch)) return 0.84
  if (/[A-Z]/.test(ch)) return 0.67
  if (/[0-9]/.test(ch)) return 0.56
  if (/[a-z]/.test(ch)) return 0.52
  if (/[()[\]{}]/.test(ch)) return 0.35
  return 0.5
}

function measureText(text, fontSize, style = {}) {
  let em = 0
  for (const ch of text) em += style.mono ? 0.6 : charWidthEm(ch)
  let width = em * fontSize
  if (style.bold) width *= 1.035
  return width
}

function makeTextAtom(text, style, fontSize, color) {
  return {
    type: 'text',
    text,
    fontSize,
    width: measureText(text, fontSize, style),
    ascent: fontSize * 1.08,
    descent: fontSize * 0.32,
    style,
    color,
  }
}

const CLOSING_PUNCT = new Set([...'，。、；：！？）】》」』〕〉”’'])
const OPENING_PUNCT = new Set([...'（【《「『〔〈“‘'])

function splitTextAtoms(text, style, fontSize, color) {
  const atoms = []
  let buf = ''
  let lastWasSpace = false
  let pendingPrefix = ''
  const pushBuf = () => {
    if (pendingPrefix) {
      buf = pendingPrefix + buf
      pendingPrefix = ''
    }
    if (!buf) return
    atoms.push(makeTextAtom(buf, style, fontSize, color))
    buf = ''
  }
  for (const ch of text) {
    if (ch === '\n') {
      pushBuf()
      atoms.push({ type: 'break' })
      lastWasSpace = false
      continue
    }
    if (/\s/.test(ch)) {
      pushBuf()
      if (!lastWasSpace && atoms.length) {
        atoms.push({ type: 'space', width: fontSize * 0.28 })
      }
      lastWasSpace = true
      continue
    }
    lastWasSpace = false
    if (isWideChar(ch)) {
      if (OPENING_PUNCT.has(ch)) {
        pendingPrefix += ch
        continue
      }
      if (CLOSING_PUNCT.has(ch) && !pendingPrefix) {
        const last = atoms[atoms.length - 1]
        if (last && last.type === 'text') {
          last.text += ch
          last.width += measureText(ch, fontSize, style)
          continue
        }
      }
      pushBuf()
      buf = ch
      pushBuf()
      continue
    }
    buf += ch
  }
  pushBuf()
  return atoms
}

function shrinkMathAtom(atom, maxWidth) {
  if (atom.type !== 'math' || atom.width <= maxWidth || maxWidth <= 0) return atom
  const factor = Math.max(0.25, (maxWidth - 1) / atom.width)
  return {
    ...atom,
    scale: atom.scale * factor,
    width: atom.width * factor,
    ascent: atom.ascent * factor,
    descent: atom.descent * factor,
    padX: atom.padX * factor,
  }
}

const DISPLAY_STYLE_INLINE_RE =
  /\\(?:[dt]?frac|binom|sum|prod|coprod|int|oint|bigcup|bigcap|lim|max|min|sup|inf|begin)\b/

function formatInlineTex(tex) {
  return DISPLAY_STYLE_INLINE_RE.test(tex) ? `\\displaystyle ${tex}` : tex
}

function runsToAtoms(runs, opts) {
  const { fontSize, color, palette, bold = false, maxWidth = Infinity } = opts
  const atoms = []
  for (const run of runs ?? []) {
    if (run.type === 'math') {
      const mathTex = run.display ? run.tex : formatInlineTex(run.tex)
      const math = loadMath(mathTex, !!run.display)
      if (math) {
        let scale = run.display ? fontSize * 1.08 : fontSize
        let width = math.widthEm * scale + 3
        let ascent = math.ascentEm * scale
        let descent = math.descentEm * scale
        const limit = maxWidth * 0.94
        if (width > limit && limit > 0) {
          const factor = limit / width
          scale *= factor
          width *= factor
          ascent *= factor
          descent *= factor
        }
        atoms.push({
          type: 'math',
          tex: run.tex,
          display: !!run.display,
          math,
          scale,
          width,
          ascent,
          descent,
          padX: 1.5,
          fontSize,
        })
      } else {
        const fallback = texToUnicode(run.tex, !!run.display) || run.tex
        const isRaw = fallback === String(run.tex).trim()
        const fallbackStyle = { bold, italic: !isRaw, mono: isRaw, strike: false, link: false }
        const parts = splitTextAtoms(
          fallback,
          fallbackStyle,
          fontSize,
          isRaw ? palette.muted : color,
        )
        for (const part of parts) atoms.push(part)
      }
      continue
    }

    const st = run.style ?? {}
    const runBold = !!(st.bold || bold)
    if (st.code) {
      const codeFontSize = fontSize * 0.88
      const text = run.text || ''
      if (!text) continue
      const width = [...text].length * codeFontSize * 0.6 + 8
      atoms.push({
        type: 'code',
        text,
        fontSize,
        codeFontSize,
        width,
        ascent: fontSize * 1.05,
        descent: fontSize * 0.34,
        padX: 4,
      })
      continue
    }
    const atomStyle = {
      bold: runBold,
      italic: !!st.italic,
      strike: !!st.strike,
      link: !!st.link,
      mono: false,
    }
    const runColor = st.link ? palette.link : color
    const parts = splitTextAtoms(run.text || '', atomStyle, fontSize, runColor)
    for (const part of parts) atoms.push(part)
  }
  return atoms
}

function trimTrailingSpaces(items) {
  while (items.length && items[items.length - 1].atom.type === 'space') items.pop()
}

function layoutAtoms(atoms, maxWidth) {
  const rawLines = []
  let line = []
  let lineWidth = 0
  const pushLine = () => {
    trimTrailingSpaces(line)
    if (line.length) rawLines.push(line)
    line = []
    lineWidth = 0
  }

  for (const rawAtom of atoms) {
    if (rawAtom.type === 'break') {
      pushLine()
      continue
    }
    if (rawAtom.type === 'space') {
      if (!line.length) continue
      line.push({ atom: rawAtom, x: lineWidth })
      lineWidth += rawAtom.width
      continue
    }
    const atom =
      rawAtom.type === 'math' && rawAtom.width > maxWidth
        ? shrinkMathAtom(rawAtom, maxWidth)
        : rawAtom
    if (line.length && lineWidth + atom.width > maxWidth + 0.5) pushLine()
    if (line.length === 0 && atom.type === 'space') continue
    line.push({ atom, x: lineWidth })
    lineWidth += atom.width
  }
  pushLine()

  return rawLines.map(items => {
    let ascent = 0
    let descent = 0
    let width = 0
    for (const item of items) {
      if (item.atom.type === 'space') continue
      ascent = Math.max(ascent, item.atom.ascent)
      descent = Math.max(descent, item.atom.descent)
      width = Math.max(width, item.x + item.atom.width)
    }
    return { items, ascent: ascent || 15, descent: descent || 4, width }
  })
}

// ---------------------------------------------------------------------------
// SVG drawing
// ---------------------------------------------------------------------------

function createContext({ width, fontSize, palette, maxY, theme, fallbackTheme }) {
  return {
    width,
    fontSize,
    palette,
    theme,
    fallbackTheme,
    els: [],
    altParts: [],
    y: 3,
    maxY: Math.max(40, maxY ?? DEFAULT_MAX_HEIGHT),
    usedIds: new Set(),
    truncated: false,
  }
}

function drawTextAtom(ctx, atom, x, baselineY) {
  const st = atom.style ?? {}
  let attrs = `x="${round(x)}" y="${round(baselineY)}" font-size="${round(atom.fontSize)}"`
  const explicitColor = atom.color && atom.color !== ctx.palette.fg ? atom.color : null
  if (explicitColor) attrs += ` fill="${explicitColor}"`
  if (st.bold) attrs += ' font-weight="700"'
  if (st.italic) attrs += ' font-style="italic"'
  if (st.mono) attrs += ` font-family="${MONO_FAMILY}"`
  const decorations = []
  if (st.strike) decorations.push('line-through')
  if (st.link) decorations.push('underline')
  if (decorations.length) attrs += ` text-decoration="${decorations.join(' ')}"`
  ctx.els.push(`<text ${attrs}>${escapeText(atom.text)}</text>`)
}

function drawCodeAtom(ctx, atom, x, baselineY) {
  const rectY = baselineY - atom.fontSize * 1.02
  ctx.els.push(
    `<rect x="${round(x)}" y="${round(rectY)}" width="${round(atom.width)}" height="${round(
      atom.fontSize * 1.36,
    )}" rx="3" fill="${ctx.palette.codeBg}"/>`,
  )
  ctx.els.push(
    `<text x="${round(x + atom.padX)}" y="${round(baselineY)}" font-size="${round(
      atom.codeFontSize,
    )}" fill="${ctx.palette.codeFg}" font-family="${MONO_FAMILY}" xml:space="preserve">${escapeText(
      atom.text,
    )}</text>`,
  )
}

function drawMathAtom(ctx, atom, x, baselineY) {
  const inner = getMathInner(ctx, atom.math)
  const content = inner.split('__MJX_COLOR__').join(ctx.palette.fg)
  ctx.els.push(
    `<g transform="translate(${round(x + atom.padX)},${round(baselineY)}) scale(${round(
      atom.scale / 1000,
      5,
    )})">${content}</g>`,
  )
}

function drawLineItems(ctx, line, originX, baselineY) {
  for (const item of line.items) {
    const atom = item.atom
    const x = originX + item.x
    if (atom.type === 'space') {
      ctx.altParts.push(' ')
    } else if (atom.type === 'text') {
      drawTextAtom(ctx, atom, x, baselineY)
      ctx.altParts.push(atom.text)
    } else if (atom.type === 'code') {
      drawCodeAtom(ctx, atom, x, baselineY)
      ctx.altParts.push(atom.text)
    } else if (atom.type === 'math') {
      drawMathAtom(ctx, atom, x, baselineY)
      ctx.altParts.push(texToUnicode(atom.tex, atom.display))
    }
  }
}

function layoutParagraph(ctx, runs, opts = {}) {
  const {
    x = 0,
    maxWidth = ctx.width - x,
    fontSize = ctx.fontSize,
    color = ctx.palette.fg,
    bold = false,
    align = 'left',
    padTop = 0,
    padBottom = 0,
  } = opts
  const atoms = runsToAtoms(runs, {
    fontSize,
    color,
    palette: ctx.palette,
    bold,
    maxWidth,
  })
  const lines = layoutAtoms(atoms, maxWidth)
  const lineGap = fontSize * 0.16
  const startY = ctx.y
  let y = startY + padTop
  let firstBaselineAbs = null
  let drawn = 0

  for (const line of lines) {
    const lineHeight = line.ascent + line.descent + lineGap
    if (y + lineHeight > ctx.maxY + 0.01) {
      ctx.truncated = true
      break
    }
    const baselineY = y + line.ascent + lineGap / 2
    if (firstBaselineAbs === null) firstBaselineAbs = baselineY
    let originX = x
    if (align === 'center') originX = x + Math.max(0, (maxWidth - line.width) / 2)
    else if (align === 'right') originX = x + Math.max(0, maxWidth - line.width)
    drawLineItems(ctx, line, originX, baselineY)
    y += lineHeight
    drawn++
  }

  ctx.y = drawn > 0 ? y + padBottom : startY
  return { firstBaselineAbs, lines }
}

function renderDisplayMath(ctx, tex) {
  const math = loadMath(tex, true)
  if (!math) {
    const fallback = texToUnicode(tex, true) || tex
    layoutParagraph(
      ctx,
      [{ type: 'text', text: fallback, style: { italic: true } }],
      { align: 'center', padTop: 4, padBottom: 8 },
    )
    return
  }

  const baseSize = ctx.fontSize * 1.12
  let scale = baseSize
  let width = math.widthEm * scale
  const maxWidth = ctx.width * 0.92
  if (width > maxWidth) {
    const factor = maxWidth / width
    scale *= factor
    width *= factor
  }
  const ascent = math.ascentEm * scale
  const descent = math.descentEm * scale
  const padTop = 5
  const padBottom = 7
  const height = ascent + descent + padTop + padBottom
  if (ctx.y + height > ctx.maxY + 0.01) {
    ctx.truncated = true
    return
  }
  const x = Math.max(2, (ctx.width - width) / 2)
  const baselineY = ctx.y + padTop + ascent
  const inner = getMathInner(ctx, math)
  const content = inner.split('__MJX_COLOR__').join(ctx.palette.fg)
  ctx.els.push(
    `<g transform="translate(${round(x)},${round(baselineY)}) scale(${round(
      scale / 1000,
      5,
    )})">${content}</g>`,
  )
  ctx.altParts.push(texToUnicode(tex, true))
  ctx.y += height
}

function renderHeading(ctx, block) {
  const sizes = { 1: 24, 2: 20, 3: 17, 4: 15.5, 5: 14.5, 6: 13.5 }
  const fontSize = sizes[block.level] ?? ctx.fontSize
  const padTop = block.level <= 2 ? 7 : 5
  const padBottom = 6
  layoutParagraph(ctx, block.runs, {
    fontSize,
    bold: true,
    padTop,
    padBottom,
  })
}

function renderList(ctx, block) {
  for (const item of block.items) {
    if (ctx.truncated) break
    const level = Math.min(4, Math.floor(item.indent / 2))
    const x0 = 4 + level * 18
    const contentX = x0 + 22
    const before = ctx.y
    const res = layoutParagraph(ctx, item.runs, {
      x: contentX,
      maxWidth: Math.max(60, ctx.width - contentX - 4),
      padTop: 1,
      padBottom: 1,
    })
    if (res.firstBaselineAbs !== null) {
      if (item.ordered) {
        const label = `${item.number}.`
        const labelWidth = measureText(label, ctx.fontSize, {})
        ctx.els.push(
          `<text x="${round(contentX - 6 - labelWidth)}" y="${round(
            res.firstBaselineAbs,
          )}" font-size="${ctx.fontSize}" fill="${ctx.palette.muted}">${escapeText(
            label,
          )}</text>`,
        )
      } else {
        ctx.els.push(
          `<text x="${round(x0 + 4)}" y="${round(res.firstBaselineAbs)}" font-size="${
            ctx.fontSize
          }" fill="${ctx.palette.muted}">•</text>`,
        )
      }
      ctx.altParts.push(' ')
    } else if (ctx.y === before) {
      break
    }
  }
}

function renderQuote(ctx, block) {
  const yStart = ctx.y
  layoutParagraph(ctx, block.runs, {
    x: 12,
    maxWidth: Math.max(60, ctx.width - 16),
    color: ctx.palette.muted,
    padTop: 2,
    padBottom: 2,
  })
  const yEnd = ctx.y
  if (yEnd > yStart + 2) {
    ctx.els.push(
      `<rect x="2" y="${round(yStart + 1)}" width="3" height="${round(
        yEnd - yStart - 2,
      )}" rx="1.5" fill="${ctx.palette.quoteBar}"/>`,
    )
  }
  ctx.y = yEnd + 4
}

function renderTable(ctx, block) {
  const fontSize = Math.max(12, ctx.fontSize - 0.5)
  const padX = 8
  const padY = 4
  const lineGap = fontSize * 0.16
  const columns = block.header.length
  const headerAtoms = block.header.map(runs =>
    runsToAtoms(runs, {
      fontSize,
      color: ctx.palette.fg,
      palette: ctx.palette,
      bold: true,
      maxWidth: ctx.width,
    }),
  )
  const bodyAtoms = block.rows.map(row =>
    row.map(runs =>
      runsToAtoms(runs, {
        fontSize,
        color: ctx.palette.fg,
        palette: ctx.palette,
        maxWidth: ctx.width,
      }),
    ),
  )

  const naturalWidth = atoms => {
    const lines = layoutAtoms(atoms, Infinity)
    let width = 0
    for (const line of lines) width = Math.max(width, line.width)
    return width + padX * 2
  }

  const colWidths = new Array(columns).fill(34)
  for (let c = 0; c < columns; c++) {
    colWidths[c] = Math.max(colWidths[c], naturalWidth(headerAtoms[c] ?? []))
    for (const row of bodyAtoms) {
      colWidths[c] = Math.max(colWidths[c], naturalWidth(row[c] ?? []))
    }
  }
  const available = Math.max(120, ctx.width - 4)
  const totalNatural = colWidths.reduce((sum, w) => sum + w, 0)
  if (totalNatural > available) {
    const factor = available / totalNatural
    for (let c = 0; c < columns; c++) colWidths[c] = Math.max(28, colWidths[c] * factor)
  }
  const totalWidth = colWidths.reduce((sum, w) => sum + w, 0)
  const x0 = 2

  const allRows = [{ atoms: headerAtoms, header: true }, ...bodyAtoms.map(atoms => ({ atoms, header: false }))]
  const startY = ctx.y
  let y = startY
  let truncated = false
  let drawnRows = 0

  for (let r = 0; r < allRows.length; r++) {
    const row = allRows[r]
    const cellLines = []
    let contentHeight = 0
    for (let c = 0; c < columns; c++) {
      const cellWidth = Math.max(16, colWidths[c] - padX * 2)
      const lines = layoutAtoms(row.atoms[c] ?? [], cellWidth)
      let height = 0
      for (const line of lines) height += line.ascent + line.descent + lineGap
      contentHeight = Math.max(contentHeight, height)
      cellLines.push(lines)
    }
    const rowHeight = Math.max(fontSize + padY * 2, contentHeight + padY * 2)
    if (y + rowHeight > ctx.maxY + 0.01) {
      truncated = true
      break
    }

    if (row.header) {
      ctx.els.push(
        `<rect x="${round(x0)}" y="${round(y)}" width="${round(
          totalWidth,
        )}" height="${round(rowHeight)}" fill="${ctx.palette.headerBg}"/>`,
      )
    }
    ctx.els.push(
      `<line x1="${round(x0)}" y1="${round(y)}" x2="${round(
        x0 + totalWidth,
      )}" y2="${round(y)}" stroke="${ctx.palette.border}" stroke-width="1"/>`,
    )

    for (let c = 0; c < columns; c++) {
      const cellX = x0 + colWidths.slice(0, c).reduce((sum, w) => sum + w, 0)
      const innerWidth = colWidths[c] - padX * 2
      const align = block.align[c] ?? 'left'
      let lineTop = y + padY
      for (const line of cellLines[c]) {
        const lineHeight = line.ascent + line.descent + lineGap
        const baselineY = lineTop + line.ascent + lineGap / 2
        let originX = cellX + padX
        if (align === 'center') {
          originX += Math.max(0, (innerWidth - line.width) / 2)
        } else if (align === 'right') {
          originX += Math.max(0, innerWidth - line.width)
        }
        drawLineItems(ctx, line, originX, baselineY)
        lineTop += lineHeight
      }
      ctx.altParts.push(' ')
    }

    ctx.els.push(
      `<line x1="${round(x0)}" y1="${round(y + rowHeight)}" x2="${round(
        x0 + totalWidth,
      )}" y2="${round(y + rowHeight)}" stroke="${ctx.palette.border}" stroke-width="1"/>`,
    )
    y += rowHeight
    drawnRows++
  }

  if (truncated) ctx.truncated = true
  ctx.y = drawnRows > 0 ? y + 6 : startY
}

function renderBlock(ctx, block) {
  switch (block.type) {
    case 'heading':
      renderHeading(ctx, block)
      break
    case 'paragraph':
      layoutParagraph(ctx, block.runs, { padTop: 2, padBottom: 6 })
      break
    case 'math':
      renderDisplayMath(ctx, block.tex)
      break
    case 'list':
      renderList(ctx, block)
      break
    case 'quote':
      renderQuote(ctx, block)
      break
    case 'table':
      renderTable(ctx, block)
      break
    default:
      break
  }
}

const CSS_PALETTE = {
  fg: 'var(--c-fg)',
  muted: 'var(--c-muted)',
  link: 'var(--c-link)',
  codeBg: 'var(--c-code-bg)',
  codeFg: 'var(--c-code-fg)',
  border: 'var(--c-border)',
  headerBg: 'var(--c-header-bg)',
  quoteBar: 'var(--c-quote-bar)',
}

function paletteCss(palette) {
  return (
    `--c-fg:${palette.fg};--c-muted:${palette.muted};--c-link:${palette.link};` +
    `--c-code-bg:${palette.codeBg};--c-code-fg:${palette.codeFg};--c-border:${palette.border};` +
    `--c-header-bg:${palette.headerBg};--c-quote-bar:${palette.quoteBar}`
  )
}

function themeStyle(theme, fallbackTheme) {
  const light = paletteCss(PALETTES.light)
  const dark = paletteCss(PALETTES.dark)
  if (theme === 'light') return `:root{${light}}`
  if (theme === 'dark') return `:root{${dark}}`
  // auto: follows the surface's prefers-color-scheme; the fallback applies when unsupported.
  if (fallbackTheme === 'dark') {
    return `:root{${dark}}@media (prefers-color-scheme:light){:root{${light}}}`
  }
  return `:root{${light}}@media (prefers-color-scheme:dark){:root{${dark}}}`
}

function buildSvg(ctx, height) {
  const alt =
    ctx.altParts
      .join('')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 400) || '公式预览'
  const source =
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ` +
    `width="${ctx.width}" height="${height}" viewBox="0 0 ${ctx.width} ${height}" role="img" ` +
    `aria-label="${escapeAttr(alt)}"><style>${themeStyle(ctx.theme, ctx.fallbackTheme)}</style><g font-family="${escapeAttr(
      FONT_FAMILY,
    )}" fill="${ctx.palette.fg}">${ctx.els.join('')}</g></svg>`
  return { source, alt }
}

// ---------------------------------------------------------------------------
// Block parser
// ---------------------------------------------------------------------------

const TABLE_SEP_RE = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/
const FENCE_RE = /^ {0,3}(`{3,}|~{3,})/
const HEADING_RE = /^ {0,3}(#{1,6})(?:\s+(.*?))?\s*#*\s*$/
const HR_RE = /^ {0,3}(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,})$/
const QUOTE_RE = /^ {0,3}>\s?(.*)$/
const LIST_RE = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/

function splitTableRow(line) {
  let s = line.trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1)
  const cells = []
  let current = ''
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && s[i + 1] === '|') {
      current += '|'
      i++
      continue
    }
    if (s[i] === '|') {
      cells.push(current.trim())
      current = ''
      continue
    }
    current += s[i]
  }
  cells.push(current.trim())
  return cells
}

function parseAlignments(line) {
  return splitTableRow(line).map(cell => {
    const left = cell.startsWith(':')
    const right = cell.endsWith(':')
    if (left && right) return 'center'
    if (right) return 'right'
    return 'left'
  })
}

function isTableStart(lines, i) {
  return (
    i + 1 < lines.length &&
    lines[i].includes('|') &&
    TABLE_SEP_RE.test(lines[i + 1])
  )
}

function matchDisplayStart(line) {
  const trimmed = line.trim()
  if (trimmed.startsWith('$$')) return { open: '$$', close: '$$', rest: trimmed.slice(2) }
  if (trimmed.startsWith('\\[')) return { open: '\\[', close: '\\]', rest: trimmed.slice(2) }
  return null
}

function isBlockStart(lines, i) {
  const line = lines[i]
  if (!line.trim()) return true
  if (FENCE_RE.test(line)) return true
  if (HEADING_RE.test(line)) return true
  if (HR_RE.test(line)) return true
  if (QUOTE_RE.test(line)) return true
  if (LIST_RE.test(line)) return true
  if (matchDisplayStart(line)) return true
  if (isTableStart(lines, i)) return true
  return false
}

function parseBlocks(source) {
  const lines = source.split(/\r?\n/)
  const blocks = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) {
      i++
      continue
    }

    const fence = FENCE_RE.exec(line)
    if (fence) {
      const fenceChar = fence[1][0]
      const fenceLen = fence[1].length
      const rawLines = [line]
      const closeRe =
        fenceChar === '`'
          ? new RegExp(`^ {0,3}\`{${fenceLen},}[ \\t]*$`)
          : new RegExp(`^ {0,3}~{${fenceLen},}[ \\t]*$`)
      i++
      while (i < lines.length) {
        rawLines.push(lines[i])
        const done = closeRe.test(lines[i])
        i++
        if (done) break
      }
      blocks.push({ type: 'code', raw: rawLines.join('\n') })
      continue
    }

    const display = matchDisplayStart(line)
    if (display) {
      const sameLine = display.rest.indexOf(display.close)
      if (sameLine !== -1) {
        const after = display.rest.slice(sameLine + display.close.length).trim()
        if (!after) {
          const tex = display.rest.slice(0, sameLine).trim()
          if (looksLikeFormula(tex)) {
            blocks.push({ type: 'math', tex, raw: line })
            i++
            continue
          }
        }
      } else {
        const innerLines = [display.rest]
        let j = i + 1
        let found = false
        let closingText = ''
        while (j < lines.length) {
          const at = lines[j].indexOf(display.close)
          if (at !== -1) {
            innerLines.push(lines[j].slice(0, at))
            closingText = lines[j].slice(at + display.close.length).trim()
            found = true
            break
          }
          innerLines.push(lines[j])
          j++
        }
        const tex = innerLines.join('\n').trim()
        if (found && !closingText && looksLikeFormula(tex)) {
          blocks.push({ type: 'math', tex, raw: lines.slice(i, j + 1).join('\n') })
          i = j + 1
          continue
        }
      }
    }

    const heading = HEADING_RE.exec(line)
    if (heading) {
      blocks.push({
        type: 'heading',
        level: heading[1].length,
        inline: heading[2] ?? '',
        raw: line,
      })
      i++
      continue
    }

    if (HR_RE.test(line)) {
      blocks.push({ type: 'hr', raw: line })
      i++
      continue
    }

    if (QUOTE_RE.test(line)) {
      const rawLines = []
      const innerLines = []
      while (i < lines.length) {
        const match = QUOTE_RE.exec(lines[i])
        if (!match) break
        rawLines.push(lines[i])
        innerLines.push(match[1])
        i++
      }
      blocks.push({ type: 'quote', inner: innerLines.join('\n'), raw: rawLines.join('\n') })
      continue
    }

    const listMatch = LIST_RE.exec(line)
    if (listMatch) {
      const items = []
      const rawLines = []
      while (i < lines.length) {
        const current = lines[i]
        const match = LIST_RE.exec(current)
        if (match) {
          const marker = match[2]
          const ordered = /^\d/.test(marker)
          items.push({
            indent: match[1].replace(/\t/g, '  ').length,
            ordered,
            number: ordered ? Number.parseInt(marker, 10) : 0,
            content: match[3],
          })
          rawLines.push(current)
          i++
          continue
        }
        if (
          current.trim() &&
          /^\s+/.test(current) &&
          items.length &&
          !FENCE_RE.test(current) &&
          !HEADING_RE.test(current) &&
          !QUOTE_RE.test(current)
        ) {
          items[items.length - 1].content += `\n${current.trim()}`
          rawLines.push(current)
          i++
          continue
        }
        break
      }
      blocks.push({ type: 'list', items, raw: rawLines.join('\n') })
      continue
    }

    if (isTableStart(lines, i)) {
      const rawLines = [lines[i], lines[i + 1]]
      const header = splitTableRow(lines[i])
      const align = parseAlignments(lines[i + 1])
      const rows = []
      i += 2
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(splitTableRow(lines[i]))
        rawLines.push(lines[i])
        i++
      }
      blocks.push({
        type: 'table',
        header,
        align,
        rows,
        raw: rawLines.join('\n'),
      })
      continue
    }

    const rawLines = [line]
    i++
    while (i < lines.length && !isBlockStart(lines, i)) {
      rawLines.push(lines[i])
      i++
    }
    blocks.push({ type: 'paragraph', source: rawLines.join('\n'), raw: rawLines.join('\n') })
  }

  return blocks
}

function prepareBlock(block) {
  switch (block.type) {
    case 'code':
    case 'hr':
      return { math: false, count: 0 }
    case 'math':
      return { math: true, count: 1 }
    case 'heading':
    case 'paragraph': {
      block.runs = parseInline(block.type === 'heading' ? block.inline : block.source)
      return { math: runsHaveMath(block.runs), count: countRunsMath(block.runs) }
    }
    case 'quote': {
      block.runs = parseInline(block.inner)
      return { math: runsHaveMath(block.runs), count: countRunsMath(block.runs) }
    }
    case 'list': {
      let math = false
      let count = 0
      for (const item of block.items) {
        item.runs = parseInline(item.content)
        if (runsHaveMath(item.runs)) math = true
        count += countRunsMath(item.runs)
      }
      return { math, count }
    }
    case 'table': {
      let math = false
      let count = 0
      const prepareCell = cell => {
        const runs = parseInline(cell)
        if (runsHaveMath(runs)) math = true
        count += countRunsMath(runs)
        return runs
      }
      block.header = block.header.map(prepareCell)
      block.rows = block.rows.map(row => row.map(prepareCell))
      return { math, count }
    }
    default:
      return { math: false, count: 0 }
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

function estimateMarkdownHeight(md) {
  let height = 6
  for (const rawLine of md.split('\n')) {
    const line = rawLine.trim()
    if (!line) {
      height += 5
      continue
    }
    const heading = /^(#{1,6})\s/.exec(line)
    if (heading) {
      const level = heading[1].length
      height += (level <= 1 ? 34 : level === 2 ? 30 : level === 3 ? 25 : 21) + 6
      continue
    }
    if (/^([-*+]|\d+\.)\s/.test(line)) {
      height += 22
      continue
    }
    if (/^```/.test(line)) {
      height += 8
      continue
    }
    if (/^\|/.test(line)) {
      height += 26
      continue
    }
    height += Math.max(1, Math.ceil(line.length / 70)) * 21 + 4
  }
  return height
}

export function layoutTypesetPreview(input, options = {}) {
  const text = typeof input === 'string' ? input : ''
  if (!text.trim()) return null

  const theme = options.theme === 'auto' ? 'auto' : options.theme === 'light' ? 'light' : 'dark'
  const fallbackTheme = options.fallbackTheme === 'dark' ? 'dark' : 'light'
  const palette = CSS_PALETTE
  const width = Math.round(
    Math.min(960, Math.max(240, Number.isFinite(options.width) ? options.width : 720)),
  )
  const fontSize = Number.isFinite(options.fontSize) ? options.fontSize : 15
  const maxChars = Math.min(
    MAX_PREVIEW_CHARS,
    Number.isFinite(options.maxChars) ? Math.max(80, options.maxChars) : MAX_PREVIEW_CHARS,
  )
  const maxHeight = Number.isFinite(options.maxHeight)
    ? Math.max(40, options.maxHeight)
    : DEFAULT_MAX_HEIGHT
  const fitHeight = Number.isFinite(options.fitHeight)
    ? Math.max(60, options.fitHeight)
    : 0

  let source = text.length > MAX_SOURCE_SCAN ? text.slice(0, MAX_SOURCE_SCAN) : text
  let truncated = source.length < text.length
  if (source.length > maxChars) {
    let cut = source.slice(0, maxChars)
    const lastNewline = cut.lastIndexOf('\n')
    if (lastNewline > maxChars * 0.5) cut = cut.slice(0, lastNewline)
    source = cut
    truncated = true
  }

  const blocks = parseBlocks(source)
  let formulaCount = 0
  for (const block of blocks) {
    const info = prepareBlock(block)
    block.hasMath = info.math
    formulaCount += info.count
  }
  if (formulaCount === 0) return null

  const parts = []
  let markdownBuffer = []
  let totalHeight = 0
  let stopped = false

  const flushMarkdown = () => {
    if (!markdownBuffer.length) return
    const md = markdownBuffer.join('\n\n').trim()
    markdownBuffer = []
    if (md) {
      parts.push({ type: 'markdown', text: md })
      totalHeight += estimateMarkdownHeight(md)
    }
  }

  for (const block of blocks) {
    if (stopped) {
      truncated = true
      break
    }
    if (!block.hasMath && block.type !== 'math') {
      markdownBuffer.push(block.raw)
      continue
    }
    flushMarkdown()

    const remaining = maxHeight - totalHeight
    if (remaining < 24) {
      truncated = true
      stopped = true
      break
    }
    const ctx = createContext({ width, fontSize, palette, maxY: remaining, theme, fallbackTheme })
    renderBlock(ctx, block)
    if (ctx.truncated) truncated = true
    if (!ctx.els.length) {
      truncated = true
      stopped = true
      continue
    }
    const height = Math.ceil(ctx.y)
    const svg = buildSvg(ctx, height)
    if (!svg.source || svg.source.length > MAX_SVG_SOURCE) return null
    parts.push({
      type: 'svg',
      source: svg.source,
      alt: svg.alt,
      width,
      height,
    })
    totalHeight += height
  }
  flushMarkdown()

  if (!parts.some(part => part.type === 'svg')) return null
  if (fitHeight > 0 && totalHeight > fitHeight) {
    const factor = Math.max(0.68, fitHeight / totalHeight)
    for (const part of parts) {
      if (part.type !== 'svg') continue
      part.width = Math.max(1, Math.round(part.width * factor))
      part.height = Math.max(1, Math.round(part.height * factor))
    }
  }
  return {
    parts,
    formulaCount,
    truncated,
    sourceLength: text.length,
  }
}

export function typesetMathMarkup(tex, display = false) {
  const math = loadMath(String(tex ?? '').trim(), !!display)
  return math ? math.inner : null
}
