export interface TypesetMarkdownPart {
  type: 'markdown'
  text: string
}

export interface TypesetSvgPart {
  type: 'svg'
  source: string
  alt: string
  width: number
  height: number
}

export type TypesetPart = TypesetMarkdownPart | TypesetSvgPart

export interface TypesetPreview {
  parts: TypesetPart[]
  formulaCount: number
  truncated: boolean
  sourceLength: number
}

export interface TypesetOptions {
  theme?: 'dark' | 'light' | 'auto'
  fallbackTheme?: 'dark' | 'light'
  width?: number
  fontSize?: number
  maxChars?: number
  maxHeight?: number
  fitHeight?: number
}

export function layoutTypesetPreview(
  input: string,
  options?: TypesetOptions,
): TypesetPreview | null

export function typesetMathMarkup(tex: string, display?: boolean): string | null
