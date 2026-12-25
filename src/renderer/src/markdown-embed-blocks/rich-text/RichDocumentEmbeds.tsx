import type React from 'react'
import { useCallback, useSyncExternalStore } from 'react'
import type { Editor } from '@tiptap/core'
import MermaidBlock from '@/components/editor/diagrams/MermaidBlock'
import { useMermaidDiagramExpand } from '@/components/editor/diagrams/use-mermaid-diagram-expand'
import {
  getRichMarkdownImageResolverContextVersion,
  readRichMarkdownImageResolverContext,
  subscribeRichMarkdownImageResolverContext
} from '@/components/editor/rich-markdown/images/rich-markdown-image-context'
import { recomputeOn } from '@/lib/recompute-on'
import { DocumentEmbeds } from '../DocumentEmbeds'

const NOT_READY = { filePath: '', runtimeContext: null }

/** What the embed blocks of a document being edited have to know about it. */
export function RichDocumentEmbeds({
  editor,
  fileId,
  children
}: {
  editor: Editor | null
  fileId: string
  children: React.ReactNode
}): React.JSX.Element {
  const expand = useMermaidDiagramExpand()
  const subscribe = useCallback(
    (listener: () => void) =>
      editor ? subscribeRichMarkdownImageResolverContext(editor, listener) : () => undefined,
    [editor]
  )
  const version = useSyncExternalStore(subscribe, () =>
    editor ? getRichMarkdownImageResolverContextVersion(editor) : -1
  )
  const imageContext = recomputeOn([version], () =>
    editor ? readRichMarkdownImageResolverContext(editor) : NOT_READY
  )
  const renderMermaid = useCallback(
    (source: string) => <MermaidBlock content={source.trim()} onExpand={expand} />,
    [expand]
  )
  return (
    <DocumentEmbeds fileId={fileId} imageContext={imageContext} renderMermaid={renderMermaid}>
      {children}
    </DocumentEmbeds>
  )
}
