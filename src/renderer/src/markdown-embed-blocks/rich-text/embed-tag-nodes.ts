import type { Node } from '@tiptap/core'
import { DOMSerializer } from '@tiptap/pm/model'
import { ReactNodeViewRenderer } from '@tiptap/react'
import { readRichEmbedTag, RichEmbedTag } from './RichEmbedTag'

/** Shows the embed tags among the pieces of raw HTML that `node` keeps as they were written. */
export function withEmbedTags(node: Node): Node {
  const tokenizer = node.config.markdownTokenizer
  return node.extend({
    markdownTokenizer:
      tokenizer && typeof tokenizer !== 'function' && tokenizer.level === 'block'
        ? {
            ...tokenizer,
            tokenize(source, tokens, lexer) {
              // Ordered lists leave a space in front of the blocks of an item.
              const start = source.search(/[^ ]/)
              const token =
                start < 4 ? tokenizer.tokenize(source.slice(start), tokens, lexer) : undefined
              return token && { ...token, raw: source.slice(0, start) + (token.raw ?? '') }
            }
          }
        : tokenizer,
    addNodeView() {
      const renderTag = ReactNodeViewRenderer(RichEmbedTag, {
        // A tag that was written anew is another block.
        update: ({ oldNode, newNode }) => oldNode.attrs.value === newNode.attrs.value
      })
      return (view) =>
        readRichEmbedTag(view.node)
          ? renderTag(view)
          : DOMSerializer.renderSpec(document, view.node.type.spec.toDOM?.(view.node) ?? ['span'])
    }
  })
}
