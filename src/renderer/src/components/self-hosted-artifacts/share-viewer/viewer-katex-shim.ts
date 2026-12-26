import type Katex from 'katex'

let katex: typeof Katex | null = null

/** Whether the document may have formulas in it: dollars, or a block of math. */
export const hasShareMath = (markdown: string): boolean => /\$|```\s*math|~~~\s*math/.test(markdown)

/** Without it, a formula is shown as it is written. */
export const loadShareMath = async (): Promise<void> => {
  katex ??= (await import('katex')).default
}

/** The part of KaTeX that the page's Markdown is drawn with. */
export default {
  renderToString: (...input: Parameters<typeof Katex.renderToString>): string => {
    if (!katex) {
      throw new Error('KaTeX is not loaded')
    }
    return katex.renderToString(...input)
  }
}
