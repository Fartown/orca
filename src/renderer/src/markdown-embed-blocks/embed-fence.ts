import type { Element } from 'hast'
import { markdownEmbedLanguageOfClass } from '../../../shared/markdown-embed-blocks/embed-language'
import { fenceText } from './diagram-embed-fence'

export type MarkdownEmbedFence = { language: string; source: string }

/** Whether a `code` element is shown as what it describes instead of as code. */
export function isMarkdownEmbedCode(code: Element): boolean {
  return markdownEmbedLanguageOfClass(code.properties.className) !== null
}

/** What a fenced `code` element describes, when it is shown as that instead of as code. */
export function markdownEmbedCode(code: Element | undefined): MarkdownEmbedFence | null {
  const language = code ? markdownEmbedLanguageOfClass(code.properties.className) : null
  return code && language ? { language, source: fenceText(code) } : null
}

/** The same for the `pre` around the code. */
export function markdownEmbedFence(pre: Element | undefined): MarkdownEmbedFence | null {
  return markdownEmbedCode(
    pre?.children.find(
      (child): child is Element => child.type === 'element' && child.tagName === 'code'
    )
  )
}
