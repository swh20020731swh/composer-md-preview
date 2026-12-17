export interface PreviewResult {
  markdown: string
  formulaCount: number
  sourceLength: number
  truncated: boolean
}

export const MAX_PREVIEW_CHARS: number
export const MAX_PREVIEW_LINES: number
export function texToUnicode(tex: string, display?: boolean): string
export function hasMarkdownSyntax(text: string): boolean
export function buildPreview(
  text: string,
  options?: { maxChars?: number; maxLines?: number },
): PreviewResult | null
