import type React from 'react'
import { useCallback, useLayoutEffect, useMemo, useState } from 'react'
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

/** Hears of the end before anything inside does: cleanups run from the outside in. */
function useBeforeLeaving(): NonNullable<EmbedSurface['beforeLeaving']> {
  const [blocks] = useState(() => new Set<() => void>())
  useLayoutEffect(() => () => blocks.forEach((leave) => leave()), [blocks])
  return useCallback(
    (leave) => {
      blocks.add(leave)
      return () => {
        blocks.delete(leave)
      }
    },
    [blocks]
  )
}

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
  const beforeLeaving = useBeforeLeaving()
  const surface = useMemo<EmbedSurface>(
    () => ({
      document,
      files,
      beforeLeaving,
      renderMermaid,
      windowButtons: { start: hasMacTrafficLights && !windowFullScreen, end: hasCustomTitleBar }
    }),
    [beforeLeaving, document, files, renderMermaid, windowFullScreen]
  )
  return <EmbedSurfaceContext value={surface}>{children}</EmbedSurfaceContext>
}
