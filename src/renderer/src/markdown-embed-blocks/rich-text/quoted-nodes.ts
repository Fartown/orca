import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { markdownEmbedLanguage } from '../../../../shared/markdown-embed-blocks/embed-language'
import { replaceMarkdownEmbedTags } from '../../../../shared/markdown-embed-blocks/embed-tag'
import { markdownEmbedTagCode } from '../../../../shared/markdown-embed-blocks/embed-tag-code'
import { quoteOfSource } from '../quote-of-source'

type NodeRange = { from: number; to: number }

export const isEmbedCode = ({ type, attrs: { language } }: ProseMirrorNode): boolean =>
  type.name === 'codeBlock' && (language === 'mermaid' || markdownEmbedLanguage(language) !== null)

/** The sources of the drawings and pages whose tags are in `html`, e.g. in the cells of a table. */
function sourcesOfTags(html: string): string[] {
  const sources: string[] = []
  replaceMarkdownEmbedTags(html, (tag, written) => {
    sources.push(markdownEmbedTagCode(tag, written).value)
    return written
  })
  return sources
}

function sourcesOf(node: ProseMirrorNode): string[] {
  const { alt, src, value } = node.attrs
  if (node.type.name === 'image') {
    return [alt, src, `![${alt ?? ''}](${src})`]
  }
  return isEmbedCode(node)
    ? [node.textContent]
    : typeof value === 'string'
      ? sourcesOfTags(value)
      : []
}

const known = new WeakMap<ProseMirrorNode, ReadonlyMap<string, NodeRange[]>>()

/** Where the drawings, pages and pictures of a document are, by what a comment on one quotes. */
export function nodesByQuote(doc: ProseMirrorNode): ReadonlyMap<string, NodeRange[]> {
  const found = known.get(doc)
  if (found) {
    return found
  }
  const nodes = new Map<string, NodeRange[]>()
  doc.descendants((node, from) => {
    const range = { from, to: from + node.nodeSize }
    for (const quote of new Set(sourcesOf(node).map((source) => quoteOfSource(source ?? '')))) {
      if (quote) {
        nodes.set(quote, [...(nodes.get(quote) ?? []), range])
      }
    }
  })
  known.set(doc, nodes)
  return nodes
}
