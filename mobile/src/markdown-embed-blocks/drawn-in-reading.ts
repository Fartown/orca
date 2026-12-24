import type { Nodes } from 'mdast'
import { markdownEmbedLanguage } from '../../../src/shared/markdown-embed-blocks/embed-language'
import { codeFenceClosed } from '../components/markdown/blocks/mobile-markdown-code-nodes'
import { isMobileMermaidLanguage } from '../components/markdown/blocks/mobile-mermaid-language'
import { parseMobileMarkdownTree } from '../components/markdown/parsing/mobile-markdown-tree'
import { withFrontMatterAsCode } from '../files/markdown/mobile-markdown-front-matter'

/** An HTML tag, or a fence of something that is drawn: a document with neither is not parsed. */
const MAY_BE_DRAWN = /<[a-z]|(?:`{3}|~{3})[^\n]*(?:svg|mermaid|html-box)/i

function isDrawn(node: Nodes): boolean {
  switch (node.type) {
    case 'code':
      return (
        codeFenceClosed(node) &&
        (isMobileMermaidLanguage(node.lang ?? undefined) ||
          markdownEmbedLanguage(node.lang) !== null)
      )
    case 'htmlSpan':
      return node.tag === 'ins' || node.colors !== undefined
    case 'image':
      // Only the HTML of an image says anything about it.
      return node.data !== undefined
    case 'blockquote':
      return node.data?.layout !== undefined
    default:
      return false
  }
}

const holdsDrawn = (node: Nodes): boolean =>
  isDrawn(node) ||
  (node.data !== undefined && 'side' in node.data) ||
  ('children' in node && node.children.some(holdsDrawn))

/** Whether a document has something in it that its editor can only show as tags or source. */
export const isDrawnInReading = (content: string): boolean =>
  MAY_BE_DRAWN.test(content) &&
  holdsDrawn(parseMobileMarkdownTree(withFrontMatterAsCode(content), false, false, undefined, true))
