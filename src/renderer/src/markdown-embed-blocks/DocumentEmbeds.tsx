import type React from 'react'
import { useMemo } from 'react'
import { hasCustomTitleBar, hasMacTrafficLights } from '@/app-shell/chrome/app-window-chrome'
import type { MarkdownCarouselImageContext } from '@/components/editor/document-images/markdown-image-carousel-export'
import { useAppStore } from '@/store/index'
import { subscribeAppStoreKeys, useAppStoreKey } from '@/store/use-app-store-keys'
import { documentEmbedFiles } from './document-embed-files'
import { EmbedSurfaceContext, type EmbedDocument, type EmbedSurface } from './embed-surface'

/** The file of an editor tab, open for as long as a tab shows it or a preview of it. */
const openFileDocument = (fileId: string): EmbedDocument => ({
  key: fileId,
  isOpen: () =>
    useAppStore
      .getState()
      .openFiles.some((file) => file.id === fileId || file.markdownPreviewSourceFileId === fileId),
  subscribe: (listener) => subscribeAppStoreKeys(['openFiles'], listener)
})

/** Lets the blocks of a document in an editor tab read its files and keep their pages running. */
export function DocumentEmbeds({
  fileId,
  imageContext: { filePath, runtimeContext },
  renderMermaid,
  children
}: {
  fileId: string | null
  imageContext: MarkdownCarouselImageContext
  renderMermaid: EmbedSurface['renderMermaid']
  children: React.ReactNode
}): React.JSX.Element {
  const windowFullScreen = useAppStoreKey('isFullScreen')
  const document = useMemo(() => (fileId === null ? null : openFileDocument(fileId)), [fileId])
  const files = useMemo(
    () => documentEmbedFiles(filePath, runtimeContext),
    [filePath, runtimeContext]
  )
  const surface = useMemo<EmbedSurface>(
    () => ({
      document,
      files,
      renderMermaid,
      windowButtons: { start: hasMacTrafficLights && !windowFullScreen, end: hasCustomTitleBar }
    }),
    [document, files, renderMermaid, windowFullScreen]
  )
  return <EmbedSurfaceContext value={surface}>{children}</EmbedSurfaceContext>
}
