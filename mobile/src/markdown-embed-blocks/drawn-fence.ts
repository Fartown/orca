import type { Code } from 'mdast'
import { markdownEmbedLanguage } from '../../../src/shared/markdown-embed-blocks/embed-language'
import { codeFenceClosed } from '../components/markdown/blocks/mobile-markdown-code-nodes'
import { isMobileMermaidLanguage } from '../components/markdown/blocks/mobile-mermaid-language'

/** Whether a code block is shown as what it describes, not as code. */
export const isDrawnFence = (node: Code): boolean =>
  codeFenceClosed(node) &&
  (isMobileMermaidLanguage(node.lang ?? undefined) || markdownEmbedLanguage(node.lang) !== null)
