import { createContext, useContext } from 'react'
import type { ExtraProps } from 'react-markdown'
import { useLocalImageSrcResult } from '../../document-images/useLocalImageSrc'
import type { MarkdownCarouselImageContext } from '../../document-images/markdown-image-carousel-export'
import { documentResourceAccess } from '@/lib/files/access/local-file-access'
import { ZoomablePreviewImage } from '@/markdown-embed-blocks/ZoomablePreviewImage'

export type MarkdownPreviewImageContextValue = {
  imageContext: MarkdownCarouselImageContext
  onModifierClick?: (
    event: React.MouseEvent<HTMLImageElement | HTMLDivElement>,
    src?: string
  ) => boolean
}

export const MarkdownPreviewImageContext = createContext<MarkdownPreviewImageContextValue>({
  imageContext: { filePath: '' }
})

export function MarkdownPreviewImage({
  node: _node,
  src,
  alt,
  ...props
}: React.ComponentProps<'img'> & ExtraProps): React.JSX.Element {
  const { imageContext, onModifierClick } = useContext(MarkdownPreviewImageContext)
  // Why: preview images come from document text, so main limits them to the document's roots.
  const { src: resolvedSrc, status } = useLocalImageSrcResult(
    src,
    imageContext.filePath,
    undefined,
    imageContext.runtimeContext,
    documentResourceAccess(imageContext.filePath)
  )
  return (
    <ZoomablePreviewImage
      {...props}
      data-picture-coming={status === 'loading' ? src : undefined}
      data-picture-missing={status === 'failed' ? src : undefined}
      src={resolvedSrc}
      alt={alt ?? ''}
      source={src}
      onModifierClick={(event) => onModifierClick?.(event, src) ?? false}
    />
  )
}
