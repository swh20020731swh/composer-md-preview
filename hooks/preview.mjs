// 墨览 · Claude Code Mod 纯函数预览层
//
// 把输入框草稿中的 Markdown 原样交给 Claude Code 的 Markdown 元素渲染，同时把
// $...$ / $$...$$ / \(...\) / \[...\] 公式经离线 TeX→MathML 引擎转成 Unicode
// 数学文本（Markdown 元素本身不保证支持 LaTeX）。无 DOM、无 Node API，供
// hooks/register.tsx 与测试共用。
import '../lib/agyp-tex.js'

export const MAX_PREVIEW_CHARS = 1200
export const MAX_PREVIEW_LINES = 16
export const MAX_SOURCE_SCAN = 8000

const SUPERSCRIPT = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  '+': '⁺', '-': '⁻', '−': '⁻', '=': '⁼', '(': '⁽', ')': '⁾',
  a: 'ᵃ', b: 'ᵇ', c: 'ᶜ', d: 'ᵈ', e: 'ᵉ', f: 'ᶠ', g: 'ᵍ', h: 'ʰ', i: 'ⁱ', j: 'ʲ', k: 'ᵏ', l: 'ˡ',
  m: 'ᵐ', n: 'ⁿ', o: 'ᵒ', p: 'ᵖ', r: 'ʳ', s: 'ˢ', t: 'ᵗ', u: 'ᵘ', v: 'ᵛ', w: 'ʷ', x: 'ˣ', y: 'ʸ', z: 'ᶻ',
  α: 'ᵅ', β: 'ᵝ', γ: 'ᵞ', δ: 'ᵟ', θ: 'ᶿ', φ: 'ᵠ', χ: 'ᵡ',
}

const SUBSCRIPT = {
  '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉',
  '+': '₊', '-': '₋', '−': '₋', '=': '₌', '(': '₍', ')': '₎',
  a: 'ₐ', e: 'ₑ', h: 'ₕ', i: 'ᵢ', j: 'ⱼ', k: 'ₖ', l: 'ₗ', m: 'ₘ', n: 'ₙ', o: 'ₒ', p: 'ₚ', r: 'ᵣ',
  s: 'ₛ', t: 'ₜ', u: 'ᵤ', v: 'ᵥ', x: 'ₓ', β: 'ᵦ', γ: 'ᵧ', ρ: 'ᵨ', φ: 'ᵩ', χ: 'ᵪ',
}

const BIG_OPS = new Set([...'∑∏∐∫∬∭∮∯∰⋃⋂⋁⋀⨁⨂⨀'])
const FUNCTIONS = new Set([
  'sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'arcsin', 'arccos', 'arctan',
  'sinh', 'cosh', 'tanh', 'log', 'ln', 'lg', 'exp', 'lim', 'max', 'min',
  'sup', 'inf', 'det', 'gcd', 'deg', 'dim', 'ker', 'Pr', 'arg',
])

const OVER_ACCENTS = {
  '^': '̂', 'ˆ': '̂', '~': '̃', '˜': '̃', '¯': '̄', '‾': '̅',
  '˙': '̇', '¨': '̈', '⃛': '⃛', '→': '⃗', '←': '⃖', '↔': '⃔',
  "'": '́', '´': '́', '`': '̀', '˘': '̆', 'ˇ': '̌', '˚': '̊',
  '⏞': '⏞', '﹏': '̰',
}

const UNDER_ACCENTS = {
  '_': '̲', '‾': '̲', '→': '⃡', '←': '⃡', '⏟': '⏟',
}

function isLeafText(tag) {
  return tag === 'mi' || tag === 'mo' || tag === 'mn' || tag === 'ms' || tag === 'mtext' || tag === 'annotation'
}

function decodeEntities(value) {
  return String(value).replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (match, entity) => {
    if (entity === 'amp') return '&'
    if (entity === 'lt') return '<'
    if (entity === 'gt') return '>'
    if (entity === 'quot') return '"'
    if (entity === 'apos') return "'"
    const hex = entity[1] === 'x' || entity[1] === 'X'
    const code = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10)
    return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match
  })
}

function findTagEnd(xml, from) {
  let quote = ''
  for (let i = from + 1; i < xml.length; i++) {
    const ch = xml[i]
    if (quote) {
      if (ch === quote) quote = ''
    } else if (ch === '"' || ch === "'") {
      quote = ch
    } else if (ch === '>') {
      return i
    }
  }
  return -1
}

function parseAttrs(source) {
  const attrs = {}
  const re = /([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
  let match
  while ((match = re.exec(source))) {
    attrs[match[1].toLowerCase()] = decodeEntities(match[2] ?? match[3] ?? '')
  }
  return attrs
}

// 只需覆盖 agyp-tex.js 自己生成的紧凑 MathML；遇到未知标签按子节点拼接处理。
function parseMathML(xml) {
  const root = { tag: '#root', attrs: {}, children: [] }
  const stack = [root]
  let i = 0
  while (i < xml.length) {
    const lt = xml.indexOf('<', i)
    if (lt === -1) {
      pushText(xml.slice(i))
      break
    }
    if (lt > i) pushText(xml.slice(i, lt))
    const gt = findTagEnd(xml, lt)
    if (gt === -1) break
    const raw = xml.slice(lt + 1, gt).trim()
    i = gt + 1
    if (!raw || raw[0] === '?' || raw[0] === '!') continue
    if (raw[0] === '/') {
      const name = raw.slice(1).trim().toLowerCase()
      for (let k = stack.length - 1; k > 0; k--) {
        if (stack[k].tag === name) {
          stack.length = k
          break
        }
      }
      continue
    }
    const selfClosing = raw.endsWith('/')
    const body = selfClosing ? raw.slice(0, -1).trim() : raw
    const split = body.search(/[\s/]/)
    const tag = (split === -1 ? body : body.slice(0, split)).toLowerCase()
    if (!tag) continue
    const attrs = parseAttrs(split === -1 ? '' : body.slice(split + 1))
    const node = { tag, attrs, children: [] }
    stack[stack.length - 1].children.push(node)
    if (!selfClosing) stack.push(node)
  }

  function pushText(text) {
    const parent = stack[stack.length - 1]
    if (!text) return
    if (!text.trim() && !isLeafText(parent.tag)) return
    parent.children.push(decodeEntities(text))
  }

  return root.children.find(child => typeof child !== 'string') ?? null
}

function nodeChildren(node) {
  return node && Array.isArray(node.children) ? node.children : []
}

function childText(node, index) {
  const child = nodeChildren(node)[index]
  return typeof child === 'string' ? child : child ? renderNode(child) : ''
}

function textContent(node) {
  if (typeof node === 'string') return node
  return nodeChildren(node).map(textContent).join('')
}

function mark(chars, table, marker) {
  const raw = chars.replace(/\s+/g, '')
  if (!raw) return ''
  let mapped = ''
  for (const ch of raw) {
    const hit = table[ch]
    if (hit === undefined) {
      mapped = ''
      break
    }
    mapped += hit
  }
  if (mapped) return mapped
  const parts = [...raw]
  return parts.length === 1 ? `${marker}${raw}` : `${marker}(${raw})`
}

function toSup(text) {
  return mark(text, SUPERSCRIPT, '^')
}

function toSub(text) {
  return mark(text, SUBSCRIPT, '_')
}

function isOuterWrapped(text) {
  if (!(text.startsWith('(') && text.endsWith(')'))) return false
  let depth = 0
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '(') depth++
    else if (text[i] === ')') {
      depth--
      if (depth === 0 && i < text.length - 1) return false
    }
  }
  return depth === 0
}

function needsBaseParens(base) {
  if (!base || isOuterWrapped(base)) return false
  const parts = [...base]
  if (parts.length <= 1) return false
  if (/^[\p{L}\p{N}]+$/u.test(base)) return false
  return /[\s+\-−=<>≤≥,;/√]/.test(base) || parts.length > 4
}

function isFracAtom(text) {
  if (!text) return false
  if ([...text].length === 1) return true
  if (/^\d+(\.\d+)?$/.test(text)) return true
  return /^\p{L}[\p{L}\p{N}²³¹⁰⁴⁵⁶⁷⁸⁹₀₁₂₃₄₅₆₇₈₉]*$/u.test(text)
}

function wrapFrac(text) {
  return isFracAtom(text) ? text : `(${text})`
}

function wrapRadicand(text) {
  return !text || isFracAtom(text) ? text : `(${text})`
}

function withBigOpSpace(base, rendered) {
  const trimmed = String(base).trim()
  const chars = [...trimmed]
  const hasBigOp = chars.length > 0 && (BIG_OPS.has(chars[0]) || BIG_OPS.has(chars[chars.length - 1]))
  return hasBigOp && rendered && !/\s$/.test(rendered) ? `${rendered} ` : rendered
}

function withFunctionSpace(base, rendered) {
  return FUNCTIONS.has(String(base).trim()) && rendered && !/\s$/.test(rendered)
    ? `${rendered} `
    : rendered
}

function renderNode(node) {
  if (typeof node === 'string') return node
  if (!node || typeof node.tag !== 'string') return ''
  const kids = () => nodeChildren(node).map(renderNode).join('')
  switch (node.tag) {
    case '#root':
    case 'math':
    case 'mrow':
    case 'mstyle':
    case 'mtd':
    case 'mtr':
      return kids()
    case 'semantics':
      return childText(node, 0)
    case 'annotation':
    case 'mphantom':
      return ''
    case 'mi': {
      const value = textContent(node).trim()
      return FUNCTIONS.has(value) ? `${value} ` : value
    }
    case 'mn':
    case 'ms':
    case 'mtext':
      return textContent(node)
    case 'mo': {
      const value = textContent(node).trim()
      return BIG_OPS.has(value) ? `${value} ` : value
    }
    case 'mspace': {
      const width = Number.parseFloat(node.attrs.width ?? '0')
      if (!Number.isFinite(width) || width <= 0) return ''
      return width >= 0.4 ? ' ' : ' '
    }
    case 'mfrac': {
      const num = childText(node, 0).trim()
      const den = childText(node, 1).trim()
      if (!num) return den
      if (!den) return num
      return `${wrapFrac(num)}/${wrapFrac(den)}`
    }
    case 'msqrt': {
      const body = kids().trim()
      return body ? `√${wrapRadicand(body)}` : ''
    }
    case 'mroot': {
      const body = childText(node, 0).trim()
      const index = childText(node, 1).trim()
      if (!body) return ''
      if (index === '3') return `∛${wrapRadicand(body)}`
      if (index === '4') return `∜${wrapRadicand(body)}`
      return `${toSup(index)}√${wrapRadicand(body)}`
    }
    case 'msup': {
      const base = childText(node, 0).trim()
      const sup = childText(node, 1).trim()
      const wrapped = needsBaseParens(base) ? `(${base})` : base
      return withFunctionSpace(base, `${wrapped}${toSup(sup)}`)
    }
    case 'msub': {
      const base = childText(node, 0).trim()
      const sub = childText(node, 1).trim()
      const wrapped = needsBaseParens(base) ? `(${base})` : base
      return withFunctionSpace(base, withBigOpSpace(base, `${wrapped}${toSub(sub)}`))
    }
    case 'msubsup': {
      const base = childText(node, 0).trim()
      const sub = childText(node, 1).trim()
      const sup = childText(node, 2).trim()
      const wrapped = needsBaseParens(base) ? `(${base})` : base
      return withBigOpSpace(base, `${wrapped}${toSub(sub)}${toSup(sup)}`)
    }
    case 'mover': {
      const base = childText(node, 0).trim()
      const over = childText(node, 1).trim()
      const accent = OVER_ACCENTS[over]
      if (accent) {
        if (accent === '̅' || accent === '̄' || accent === '⏞') {
          return [...base].map(ch => `${ch}${accent}`).join('')
        }
        return `${base}${accent}`
      }
      if (!over) return base
      return `${base}${toSup(over)}`
    }
    case 'munder': {
      const base = childText(node, 0).trim()
      const under = childText(node, 1).trim()
      if (!under) return base
      const accent = UNDER_ACCENTS[under]
      if (accent) {
        if (accent === '̲' || accent === '⏟') {
          return [...base].map(ch => `${ch}${accent}`).join('')
        }
        return `${base}${accent}`
      }
      return withFunctionSpace(base, withBigOpSpace(base, `${base}${toSub(under)}`))
    }
    case 'munderover': {
      const base = childText(node, 0).trim()
      const under = childText(node, 1).trim()
      const over = childText(node, 2).trim()
      return withBigOpSpace(base, `${base}${toSub(under)}${toSup(over)}`)
    }
    case 'mtable': {
      const rows = nodeChildren(node)
        .filter(child => typeof child !== 'string' && child.tag === 'mtr')
        .map(row =>
          nodeChildren(row)
            .filter(cell => typeof cell !== 'string' && cell.tag === 'mtd')
            .map(cell => renderNode(cell).trim())
            .join('  '),
        )
      return rows.join('; ')
    }
    case 'menclose':
      return `[${kids().trim()}]`
    default:
      return kids()
  }
}

function parseMathMLSafe(xml) {
  try {
    return parseMathML(xml)
  } catch {
    return null
  }
}

export function texToUnicode(tex, display = false) {
  const source = String(tex ?? '').trim()
  if (!source) return ''
  const engine = globalThis.AgyPreviewEngine
  if (!engine || typeof engine.latexToMathML !== 'function') return source
  const result = engine.latexToMathML(source, !!display)
  if (!result || !result.ok || !result.mathml) return source
  const root = parseMathMLSafe(result.mathml)
  if (!root) return source
  const rendered = renderNode(root).trim()
  return rendered || source
}

function escapeForMarkdown(text) {
  return String(text)
    .replace(/\\/g, '\\\\')
    .replace(/([`*_[\]{}<>#|&~])/g, '\\$1')
    .replace(/^(\s*)([+-])/gm, '$1\\$2')
}

function renderDisplayMath(tex) {
  return `\n\n${escapeForMarkdown(texToUnicode(tex, true))}\n\n`
}

function renderInlineMath(tex) {
  return escapeForMarkdown(texToUnicode(tex, false))
}

// 说明文字里的 `$...$`、`$$...$$`、`\(...\)` 这类占位示例不是公式：
// 去掉空白后若只剩省略号/句点，或完全没有字母、数字、反斜杠命令，就不解析。
export function looksLikeFormula(tex) {
  const text = String(tex ?? '').trim()
  if (!text) return false
  if (/^[.\s…·。]+$/.test(text)) return false
  if (!/[\p{L}\p{N}\\]/u.test(text)) return false
  return true
}

export function findClosingBackticks(text, from, length) {
  let j = from
  while (j < text.length) {
    if (text[j] === '`') {
      let k = j
      while (k < text.length && text[k] === '`') k++
      if (k - j === length) return j
      j = k
    } else {
      j++
    }
  }
  return -1
}

export function findClosingDoubleDollar(text, from) {
  for (let j = from; j < text.length - 1; j++) {
    if (text[j] === '\\') {
      j++
      continue
    }
    if (text[j] === '$' && text[j + 1] === '$') return j
  }
  return -1
}

export function findClosingSingleDollar(text, from) {
  for (let j = from; j < text.length; j++) {
    const ch = text[j]
    if (ch === '\\') {
      j++
      continue
    }
    if (ch === '\n') return -1
    if (ch === '$') {
      const prev = text[j - 1] ?? ''
      const after = text[j + 1] ?? ''
      if (prev && !/\s/.test(prev) && !/[0-9]/.test(after)) return j
    }
  }
  return -1
}

const BLOCK_MARKDOWN_RE =
  /(?:^|\n) {0,3}(?:#{1,6}\s|>\s?|`{3}|~{3}|[-*+]\s|\d{1,9}[.)]\s|(?:[-*_]\s*){3,}\r?$|\|.*\|)/m
const INLINE_MARKDOWN_RE =
  /`[^`\n]+`|\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|!?\[[^\]\n]+\]\([^)\n]+\)|\*[^*\s\n][^*\n]*\*|(?:^|\s)_[^_\s][^_\n]*_(?:\s|[.,!?;:]|$)/m

export function hasMarkdownSyntax(text) {
  const source = String(text ?? '')
  return BLOCK_MARKDOWN_RE.test(source) || INLINE_MARKDOWN_RE.test(source)
}

function transformPreview(text, options = {}) {
  const maxChars = Number.isFinite(options.maxChars) ? Math.max(80, options.maxChars) : MAX_PREVIEW_CHARS
  const maxLines = Number.isFinite(options.maxLines) ? Math.max(1, options.maxLines) : MAX_PREVIEW_LINES
  const source = text.length > MAX_SOURCE_SCAN ? text.slice(0, MAX_SOURCE_SCAN) : text
  let truncated = source.length < text.length

  let out = ''
  let formulaCount = 0
  let markdownSpans = 0
  let i = 0

  while (i < source.length) {
    const ch = source[i]

    // 围栏代码块整段原样保留，不解析里面的 $ 或反引号。
    if ((i === 0 || source[i - 1] === '\n')) {
      const fence = /^( {0,3})(`{3,}|~{3,})/.exec(source.slice(i, i + 80))
      if (fence) {
        const fenceChar = fence[2][0]
        const fenceLen = fence[2].length
        const openLineEnd = source.indexOf('\n', i)
        if (openLineEnd === -1) {
          out += source.slice(i)
          i = source.length
          markdownSpans++
          break
        }
        const closeRe =
          fenceChar === '`'
            ? new RegExp(`^ {0,3}\`{${fenceLen},}[ \\t]*$`)
            : new RegExp(`^ {0,3}~{${fenceLen},}[ \\t]*$`)
        let pos = openLineEnd + 1
        let endPos = source.length
        while (pos <= source.length) {
          const lineEnd = source.indexOf('\n', pos)
          const line = lineEnd === -1 ? source.slice(pos) : source.slice(pos, lineEnd)
          if (closeRe.test(line)) {
            endPos = lineEnd === -1 ? source.length : lineEnd
            break
          }
          if (lineEnd === -1) break
          pos = lineEnd + 1
        }
        out += source.slice(i, endPos)
        i = endPos
        markdownSpans++
        continue
      }
    }

    // 行内代码原样保留。
    if (ch === '`') {
      let run = 1
      while (source[i + run] === '`') run++
      const close = findClosingBackticks(source, i + run, run)
      if (close !== -1) {
        out += source.slice(i, close + run)
        i = close + run
        markdownSpans++
        continue
      }
      out += source.slice(i, i + run)
      i += run
      continue
    }

    // 反斜杠：\(...\) 与 \[...\] 是公式，其余保留转义。
    if (ch === '\\') {
      const next = source[i + 1]
      if (next === '(' || next === '[') {
        const close = next === '(' ? '\\)' : '\\]'
        const end = source.indexOf(close, i + 2)
        if (end !== -1) {
          const tex = source.slice(i + 2, end)
          if (looksLikeFormula(tex)) {
            out += next === '(' ? renderInlineMath(tex) : renderDisplayMath(tex)
            formulaCount++
            i = end + 2
            continue
          }
        }
      }
      if (next === undefined) {
        out += ch
        i++
      } else {
        out += ch + next
        i += 2
      }
      continue
    }

    if (ch === '$') {
      if (source[i + 1] === '$') {
        const end = findClosingDoubleDollar(source, i + 2)
        if (end !== -1) {
          const tex = source.slice(i + 2, end)
          if (looksLikeFormula(tex)) {
            out += renderDisplayMath(tex)
            formulaCount++
            i = end + 2
            continue
          }
        }
        // 未闭合、空公式或占位示例：保留字面 $，继续扫描。
        out += '$'
        i++
        continue
      }

      const next = source[i + 1]
      if (next && !/\s/.test(next) && next !== '$') {
        const end = findClosingSingleDollar(source, i + 1)
        if (end !== -1) {
          const tex = source.slice(i + 1, end)
          if (looksLikeFormula(tex)) {
            out += renderInlineMath(tex)
            formulaCount++
            i = end + 1
            continue
          }
        }
      }
      out += '$'
      i++
      continue
    }

    out += ch
    i++
  }

  let markdown = out.trim().replace(/\n{3,}/g, '\n\n')
  const lines = markdown.split('\n')
  if (lines.length > maxLines) {
    lines.length = maxLines
    markdown = lines.join('\n')
    truncated = true
  }
  if (markdown.length > maxChars) {
    markdown = markdown.slice(0, maxChars).trimEnd()
    truncated = true
  }
  if (truncated) {
    markdown += '\n\n…（预览已截断）'
  }

  return { markdown, formulaCount, markdownSpans, sourceLength: text.length, truncated }
}

export function buildPreview(input, options = {}) {
  const text = typeof input === 'string' ? input : ''
  if (!text.trim()) return null
  const result = transformPreview(text, options)
  if (result.formulaCount === 0 && !hasMarkdownSyntax(text)) return null
  return {
    markdown: result.markdown,
    formulaCount: result.formulaCount,
    sourceLength: result.sourceLength,
    truncated: result.truncated,
  }
}
