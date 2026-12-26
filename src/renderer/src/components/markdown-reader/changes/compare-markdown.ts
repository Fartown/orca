import type { Element, Root } from 'hast'
import remarkParse from 'remark-parse'
import remarkRehype from 'remark-rehype'
import rehypeRaw from 'rehype-raw'
import { unified } from 'unified'
import { rehypePierreHighlight } from '@/lib/markdown/markdown-code-highlight'
import {
  MARKDOWN_REHYPE_EXPANSION_PLUGINS,
  MARKDOWN_REHYPE_NORMALIZATION_PLUGINS,
  MARKDOWN_REMARK_PLUGINS
} from '../../editor/markdown-preview/render-tree/markdown-preview-plugins'
import { createDocumentComparison, type ComparedDocument } from './compare-documents'

/** `footnoteLabel` is the title over the notes at the end. */
export function markdownTree(content: string, footnoteLabel?: string): Root {
  const processor = unified()
    .use(remarkParse)
    .use(MARKDOWN_REMARK_PLUGINS)
    .use(remarkRehype, {
      allowDangerousHtml: true,
      ...(footnoteLabel ? { footnoteLabel, footnoteLabelProperties: {} } : {})
    })
    .use(rehypeRaw)
    .use(MARKDOWN_REHYPE_NORMALIZATION_PLUGINS)
  return processor.runSync(processor.parse(content), content)
}

/** The document as it is now, drawn with what changed in it since `before`. */
export function compareMarkdown(
  before: string,
  after: string,
  {
    titleLine,
    removedProperties,
    footnoteLabel,
    noteOnRemoved
  }: {
    titleLine: number | null
    removedProperties: Element['properties']
    footnoteLabel?: string
    /** Said where blocks went and nothing came; without it, such a place is an empty box. */
    noteOnRemoved?: (count: number) => string
  }
): ComparedDocument {
  return createDocumentComparison(removedProperties, noteOnRemoved)(
    markdownTree(before, footnoteLabel),
    markdownTree(after, footnoteLabel),
    ({ position }) => titleLine !== null && position?.start.line === titleLine
  )
}

/** Colors and formulas last: they take a text apart, and it is compared as it was written. */
export function expandMarkdown(compared: Root, { withColors }: { withColors: boolean }): Root {
  const drawing = { tree: compared }
  const takeTree = () => (tree: Root) => {
    drawing.tree = tree
  }
  unified()
    .use(
      MARKDOWN_REHYPE_EXPANSION_PLUGINS.filter((one) => withColors || one !== rehypePierreHighlight)
    )
    .use(takeTree)
    .runSync(structuredClone(compared))
  return drawing.tree
}
