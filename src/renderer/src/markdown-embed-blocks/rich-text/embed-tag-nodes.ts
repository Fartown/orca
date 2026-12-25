import type { Node } from '@tiptap/core'
import { DOMSerializer } from '@tiptap/pm/model'
import { ReactNodeViewRenderer, type ReactNodeViewRendererOptions } from '@tiptap/react'
import { isHtmlTable } from './html-table'
import { readRichEmbedTag, RichEmbedTag } from './RichEmbedTag'
import { isRichHtmlImage, RichHtmlImage } from './RichHtmlImage'
import { RichHtmlTable } from './RichHtmlTable'
import { textLookTags } from './text-look-tags'

/** Shows what the pieces of raw HTML that `node` keeps as they were written stand for. */
export function withEmbedTags(node: Node): Node {
  const tokenizer = node.config.markdownTokenizer
  return node.extend({
    markdownTokenizer:
      tokenizer && typeof tokenizer !== 'function' && tokenizer.level === 'block'
        ? {
            ...tokenizer,
            tokenize(source, tokens, lexer) {
              // A block of a list item can be indented more than the text of the item.
              const start = source.search(/[^ ]/)
              const token =
                start < 4 ? tokenizer.tokenize(source.slice(start), tokens, lexer) : undefined
              return token && { ...token, raw: source.slice(0, start) + (token.raw ?? '') }
            }
          }
        : tokenizer,
    addProseMirrorPlugins: () => (node.config.inline ? [textLookTags()] : []),
    addNodeView() {
      // A tag that was written anew is another block.
      const update: ReactNodeViewRendererOptions['update'] = ({ oldNode, newNode }) =>
        oldNode.attrs.value === newNode.attrs.value
      const renderTag = ReactNodeViewRenderer(RichEmbedTag, { update })
      const renderImage = ReactNodeViewRenderer(RichHtmlImage, { update })
      const renderTable = ReactNodeViewRenderer(RichHtmlTable, { update })
      return (view) =>
        readRichEmbedTag(view.node)
          ? renderTag(view)
          : isRichHtmlImage(view.node)
            ? renderImage(view)
            : isHtmlTable(view.node)
              ? renderTable(view)
              : DOMSerializer.renderSpec(
                  document,
                  view.node.type.spec.toDOM?.(view.node) ?? ['span']
                )
    }
  })
}
