import {
  mergeAttributes,
  Node,
  type JSONContent,
  type MarkdownRendererHelpers,
  type NodeConfig
} from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import type { RichMarkdownSourceTransport } from '@/components/editor/rich-markdown/document/rich-markdown-source-transport'
import {
  layoutProperties,
  type LayoutProperties
} from '../../../../shared/markdown-embed-blocks/layout-look'
import { readLayoutTags } from '../../../../shared/markdown-embed-blocks/layout-tag'
import { layoutKeys } from './layout-keys'
import { keepOthersBlocks } from './others-blocks'
import { layoutTagTokenizer, type WrittenLayout } from './layout-tag-tokens'

const WRITTEN: WrittenLayout = { open: '', lead: '\n\n', tail: '\n\n', close: '' }

const lookOf = ({ attrs }: ProseMirrorNode): LayoutProperties =>
  layoutProperties(readLayoutTags(String(attrs.open))[0])

/** What the nodes have in common: the two tags they stand for, which are only written back. */
const layoutNode = {
  isolating: true,
  addAttributes: () =>
    Object.fromEntries(
      Object.entries(WRITTEN).map(([name, written]) => [
        name,
        {
          default: written,
          parseHTML: (element: HTMLElement) =>
            element.getAttribute(`data-layout-${name}`) ?? written,
          renderHTML: (attributes: Record<string, unknown>) => ({
            [`data-layout-${name}`]: attributes[name]
          })
        }
      ])
    ),
  renderHTML({ node, HTMLAttributes }) {
    const { className, dataEmoji, style } = lookOf(node)
    return [
      'div',
      mergeAttributes(HTMLAttributes, {
        class: className.join(' '),
        ...(dataEmoji && { 'data-emoji': dataEmoji }),
        ...(style && { style })
      }),
      0
    ]
  },
  /** One element for as long as the block is there: in another, the web pages in it would start again. */
  addNodeView:
    () =>
    ({ node }) => {
      const dom = document.createElement('div')
      const dress = (block: ProseMirrorNode): void => {
        const { className, dataEmoji, style } = lookOf(block)
        dom.classList.add(...className)
        for (const name of Array.from(dom.style)) {
          if (name.startsWith('--')) {
            dom.style.removeProperty(name)
          }
        }
        dom.style.cssText += style ?? ''
        if (dataEmoji) {
          dom.dataset.emoji = dataEmoji
        }
      }
      dress(node)
      return {
        dom,
        contentDOM: dom,
        update: (next) => {
          if (next.type !== node.type) {
            return false
          }
          dress(next)
          return true
        }
      }
    }
} satisfies Partial<NodeConfig>

const parseHTML = (className: string) => () => [{ tag: `div.${className}[data-layout-open]` }]

/** Between tags on the line of the text itself there is only room for that text. */
function renderBlocks(
  { attrs, content = [] }: JSONContent,
  helpers: MarkdownRendererHelpers
): string {
  const { open, lead, tail, close } = { ...WRITTEN, ...attrs }
  const isText = content.length === 1 && content[0].type === 'paragraph'
  const [before, after] = [lead, tail].map((lines) =>
    isText || lines.includes('\n') ? lines : '\n\n'
  )
  return `${open}${before}${helpers.renderChildren(content, '\n\n')}${after}${close}`
}

/** The callouts, grids and columns of a document, for what is in them to be edited like the rest. */
export function createLayoutNodes(transport: RichMarkdownSourceTransport): Node[] {
  const tokenizer = layoutTagTokenizer(transport)
  return [
    Node.create({
      ...layoutNode,
      name: 'calloutBlock',
      group: 'block',
      content: 'block+',
      markdownTokenizer: tokenizer,
      parseMarkdown: ({ written, tokens = [] }, { createNode, parseBlockChildren }) => {
        const blocks = parseBlockChildren?.(tokens) ?? []
        return createNode(
          'calloutBlock',
          written,
          blocks.length > 0 ? blocks : [createNode('paragraph')]
        )
      },
      renderMarkdown: renderBlocks,
      parseHTML: parseHTML('orca-callout'),
      addProseMirrorPlugins: () => [layoutKeys(), keepOthersBlocks()]
    }),
    Node.create({
      ...layoutNode,
      name: 'columnsBlock',
      group: 'block',
      content: 'columnBlock+',
      parseMarkdown: ({ written, tokens = [] }, { createNode, parseChildren }) =>
        createNode('columnsBlock', written, parseChildren(tokens)),
      renderMarkdown: ({ attrs, content = [] }, helpers) => {
        const { open, tail, close } = { ...WRITTEN, ...attrs }
        return `${open}${helpers.renderChildren(content)}${tail}${close}`
      },
      parseHTML: parseHTML('orca-grid')
    }),
    Node.create({
      ...layoutNode,
      name: 'columnBlock',
      content: 'block+',
      parseMarkdown: ({ written, tokens = [] }, { createNode, parseBlockChildren }) => {
        const blocks = parseBlockChildren?.(tokens) ?? []
        return createNode(
          'columnBlock',
          written,
          blocks.length > 0 ? blocks : [createNode('paragraph')]
        )
      },
      renderMarkdown: renderBlocks,
      parseHTML: parseHTML('orca-column')
    })
  ]
}
