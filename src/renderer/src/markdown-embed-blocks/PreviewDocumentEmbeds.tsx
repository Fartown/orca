import type React from 'react'
import { createElement, useCallback } from 'react'
import type { Components } from 'react-markdown'
import {
  MarkdownPreviewImageContext,
  type MarkdownPreviewImageContextValue
} from '@/components/editor/markdown-preview/render-tree/MarkdownPreviewImage'
import { DocumentEmbeds } from './DocumentEmbeds'

/** What the images and the embed blocks of a previewed document have to know about it. */
export function PreviewDocumentEmbeds({
  fileId,
  images,
  renderCode,
  children
}: {
  fileId: string | null
  images: MarkdownPreviewImageContextValue
  /** How the preview draws fenced code, a Mermaid diagram included. */
  renderCode: Components['code']
  children: React.ReactNode
}): React.JSX.Element {
  const renderMermaid = useCallback(
    (source: string) =>
      renderCode ? createElement(renderCode, { className: 'language-mermaid' }, source) : null,
    [renderCode]
  )
  return (
    <MarkdownPreviewImageContext value={images}>
      <DocumentEmbeds
        fileId={fileId}
        imageContext={images.imageContext}
        renderMermaid={renderMermaid}
      >
        {children}
      </DocumentEmbeds>
    </MarkdownPreviewImageContext>
  )
}
