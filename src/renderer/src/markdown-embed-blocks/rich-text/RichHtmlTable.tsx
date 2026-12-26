import type React from 'react'
import { useMemo } from 'react'
import { NodeViewWrapper, type Editor, type NodeViewProps } from '@tiptap/react'
import Markdown, { type Components, type ExtraProps, type Options } from 'react-markdown'
import rehypeRaw from 'rehype-raw'
import rehypeSanitize from 'rehype-sanitize'
import { rehypeCellRoom } from '@/components/markdown-reader/tables/cell-room'
import { cn } from '@/lib/class-names'
import { remarkEmbedTagsInHtml } from '../../../../shared/markdown-embed-blocks/remark-embed-tags'
import { commentMarkdownSanitizeSchema } from '../../../../shared/markdown/comment-markdown-sanitize-schema'
import { useEmbedFence } from '../chat/chat-embed-fence'
import { MarkdownEmbedBlock } from '../MarkdownEmbedBlock'
import { rehypeTextColors } from '../text-colors'
import { RichDocumentImage } from './RichHtmlImage'

const HTML_OPTIONS: Options = {
  remarkPlugins: [remarkEmbedTagsInHtml],
  rehypePlugins: [
    rehypeRaw,
    [rehypeSanitize, commentMarkdownSanitizeSchema],
    rehypeTextColors,
    rehypeCellRoom
  ],
  urlTransform: (url) => url
}

/** The code in a cell, or the block it stands for. */
function CellCode({ node, children }: React.PropsWithChildren<ExtraProps>): React.JSX.Element {
  const fence = useEmbedFence(node)
  return fence ? (
    <MarkdownEmbedBlock language={fence.language} source={fence.source} />
  ) : (
    <pre>{children}</pre>
  )
}

const cellComponents = (editor: Editor): Components => ({
  // The frame every table of the document has, which scrolls a wide one.
  table: ({ node: _node, ...table }) => (
    <span className="tableWrapper scrollbar-editor block">
      <table {...table} />
    </span>
  ),
  img: ({ src, alt, width, height }) => (
    <RichDocumentImage editor={editor} src={src} alt={alt} width={width} height={height} />
  ),
  pre: CellCode
})

/** The table as the preview draws it. Its source stays as it was written, and is not edited here. */
export function RichHtmlTable({ node, editor, selected }: NodeViewProps): React.JSX.Element {
  const components = useMemo(() => cellComponents(editor), [editor])
  return (
    <NodeViewWrapper
      as={node.isInline ? 'span' : 'div'}
      data-html-table=""
      className={cn('block', selected && 'outline-2 outline-offset-2 outline-ring/80')}
    >
      <Markdown {...HTML_OPTIONS} components={components}>
        {String(node.attrs.value)}
      </Markdown>
    </NodeViewWrapper>
  )
}
