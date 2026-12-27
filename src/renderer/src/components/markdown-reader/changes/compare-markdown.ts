import type { Element, Root, RootContent } from 'hast'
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
import { titleLine } from '../document-info/title-line'
import { createDocumentComparison, type ComparedDocument } from './compare-documents'
import type { DocumentChange } from './document-blocks'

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

/** The title is above the text, and no part of what is compared. */
function takeTitle(tree: Root, content: string): RootContent[] {
  const line = titleLine(content)
  const at = tree.children.findIndex(
    (node) => node.type === 'element' && node.position?.start.line === line
  )
  return line === null || at === -1 ? [] : tree.children.splice(0, at + 1)
}

const withTitle = (title: RootContent[], { children }: Root): Root => ({
  type: 'root',
  children: [...title, ...children]
})

/** The document as it is now, drawn with what changed in it since `before`. */
export function compareMarkdown(
  before: string,
  after: string,
  {
    removedProperties,
    footnoteLabel,
    noteOnRemoved
  }: {
    removedProperties: Element['properties']
    footnoteLabel?: string
    /** Said where blocks went and nothing came; without it, such a place is an empty box. */
    noteOnRemoved?: (count: number) => string
  }
): ComparedDocument {
  const old = markdownTree(before, footnoteLabel)
  takeTitle(old, before)
  const now = markdownTree(after, footnoteLabel)
  const title = takeTitle(now, after)
  const compared = createDocumentComparison(removedProperties, noteOnRemoved)(old, now)
  return {
    ...compared,
    tree: withTitle(title, compared.tree),
    marked: withTitle(title, compared.marked)
  }
}

/** Of what was there before only digests are known: the blocks that are different have a line beside them. */
export function markChangedBlocks(
  content: string,
  changes: readonly DocumentChange[],
  footnoteLabel?: string
): ComparedDocument {
  const now = markdownTree(content, footnoteLabel)
  const title = takeTitle(now, content)
  let count = 0
  const children = now.children.map((node): RootContent => {
    const { start, end } = node.position ?? {}
    const isChanged =
      node.type === 'element' &&
      start !== undefined &&
      end !== undefined &&
      changes.some(({ startLine, endLine }) => startLine <= end.line && endLine >= start.line)
    return isChanged
      ? {
          type: 'element',
          tagName: 'div',
          properties: { className: ['orca-change'], dataOrcaChange: String(count++) },
          children: [node]
        }
      : node
  })
  const marked = withTitle(title, { type: 'root', children })
  return { tree: marked, marked, changes: count, added: 0, removed: 0, isTooLong: true }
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
