import type { Element, Root } from 'hast'
import remarkParse from 'remark-parse'
import remarkRehype from 'remark-rehype'
import rehypeRaw from 'rehype-raw'
import { unified } from 'unified'
import {
  MARKDOWN_REHYPE_EXPANSION_PLUGINS,
  MARKDOWN_REHYPE_NORMALIZATION_PLUGINS,
  MARKDOWN_REMARK_PLUGINS
} from '../../editor/markdown-preview/render-tree/markdown-preview-plugins'
import { createDocumentComparison, type ComparedDocument } from './compare-documents'

function treeOf(content: string): Root {
  const processor = unified()
    .use(remarkParse)
    .use(MARKDOWN_REMARK_PLUGINS)
    .use(remarkRehype, { allowDangerousHtml: true })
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
    removedProperties
  }: { titleLine: number | null; removedProperties: Element['properties'] }
): ComparedDocument {
  const compared = createDocumentComparison(removedProperties)(
    treeOf(before),
    treeOf(after),
    ({ position }) => titleLine !== null && position?.start.line === titleLine
  )
  // Colors and formulas last: they take a text apart, and it is compared as it was written.
  const drawing = { tree: compared.tree }
  const takeTree = () => (tree: Root) => {
    drawing.tree = tree
  }
  unified().use(MARKDOWN_REHYPE_EXPANSION_PLUGINS).use(takeTree).runSync(compared.tree)
  return { ...compared, tree: drawing.tree }
}
