import type { Element } from 'hast'
import { getMarkdownPreviewTreeText } from '@/components/editor/markdown-preview/render-tree/markdown-preview-tree-content'
import { sliceAtCodeUnitLimit } from '../../../shared/text/surrogate-safe-text-slice'
import { markdownEmbedFence } from './embed-fence'
import { soleSvgImage } from './SvgFileBoard'

/** As much of a text as a comment on a shared page may quote. */
const LONGEST_QUOTE = 2000

function mermaidSource(pre: Element): string | undefined {
  const [code] = pre.children
  return code?.type === 'element' &&
    [code.properties.className].flat().some((name) => name === 'language-mermaid')
    ? getMarkdownPreviewTreeText(code)
    : undefined
}

/**
 * What a comment on a drawing or a page quotes, as it has no words of its own: the file it is in,
 * or the text it is made from. The comment is found again by the same.
 */
export function embedQuote(block: Element | undefined): string | undefined {
  if (block?.tagName === 'p') {
    const image = soleSvgImage(block)
    return image ? image.alt || image.path : undefined
  }
  const source =
    block?.tagName === 'pre'
      ? (markdownEmbedFence(block)?.source ?? mermaidSource(block))
      : undefined
  return source && sliceAtCodeUnitLimit(source, LONGEST_QUOTE).trim()
}
