import type React from 'react'
import { useContext, useMemo } from 'react'
import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react'
import { matchMarkdownEmbedTag } from '../../../../shared/markdown-embed-blocks/embed-tag'
import {
  markdownEmbedTagCode,
  type MarkdownEmbedTagCode
} from '../../../../shared/markdown-embed-blocks/embed-tag-code'
import { EmbedSurfaceContext, showsEmbeds } from '../embed-surface'
import { MarkdownEmbedBlock } from '../MarkdownEmbedBlock'

/** What the embed tag kept in `node` stands for, or null for any other node. */
export function readRichEmbedTag({
  attrs: { value }
}: NodeViewProps['node']): MarkdownEmbedTagCode | null {
  const tag = typeof value === 'string' ? matchMarkdownEmbedTag(value, value.search(/\S/)) : null
  return tag && markdownEmbedTagCode(tag, value)
}

/** An embed tag in the rich editor: the block it stands for, or its text where blocks are not shown. */
export function RichEmbedTag({ node }: NodeViewProps): React.JSX.Element {
  const surface = useContext(EmbedSurfaceContext)
  const embed = useMemo(() => readRichEmbedTag(node), [node])
  const as = node.isInline ? 'span' : 'div'
  if (embed && showsEmbeds(surface)) {
    return (
      <NodeViewWrapper as={as} className="block">
        <MarkdownEmbedBlock language={embed.language} source={embed.value} />
      </NodeViewWrapper>
    )
  }
  return node.isInline ? (
    <NodeViewWrapper as={as}>{node.attrs.value}</NodeViewWrapper>
  ) : (
    <NodeViewWrapper as={as}>
      <pre>{node.attrs.value}</pre>
    </NodeViewWrapper>
  )
}
