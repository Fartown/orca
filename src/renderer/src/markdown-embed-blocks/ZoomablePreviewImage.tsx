import React, { useState } from 'react'
import { PanZoomImageDialog } from '@/components/editor/document-images/PanZoomImageDialog'
import { DownloadImageButton } from '@/components/markdown-reader/image/DownloadImageButton'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { PanZoomSize } from '../../../shared/document-preview/pan-zoom-view'
import { readSvgIntrinsicSize } from '../../../shared/file-preview/svg-document'

type Viewer = { src: string; size: PanZoomSize | null }

/** An SVG sized only by its viewBox loads with a browser default size; its markup has the real one. */
async function readVectorSize(src: string): Promise<PanZoomSize | null> {
  // Only sources already in memory: a remote image is not fetched a second time to measure it.
  if (!/^(?:blob|data):/i.test(src)) {
    return null
  }
  try {
    const blob = await (await fetch(src)).blob()
    return blob.type.startsWith('image/svg') ? readSvgIntrinsicSize(await blob.text()) : null
  } catch {
    return null
  }
}

type ZoomablePreviewImageProps = React.ComponentProps<'img'> & {
  /** What the document says the image is, for the name of a download. */
  source?: string
  /** Handles a modified click (open the file); true when it did, so the viewer stays closed. */
  onModifierClick?: (event: React.MouseEvent<HTMLImageElement>) => boolean
}

/** A document image that opens in the pan and zoom viewer on a plain click. */
export function ZoomablePreviewImage({
  source,
  onModifierClick,
  className,
  alt,
  ...props
}: ZoomablePreviewImageProps): React.JSX.Element {
  const t = useTranslate()
  const [viewer, setViewer] = useState<Viewer | null>(null)
  return (
    <>
      <img
        {...props}
        alt={alt ?? ''}
        // A linked image keeps the link's pointer: its click opens the link, not the viewer.
        className={cn(className, 'cursor-zoom-in [a_&]:cursor-pointer')}
        onClick={(event) => {
          const image = event.currentTarget
          if (onModifierClick?.(event) || image.closest('a') || image.naturalWidth === 0) {
            return
          }
          // Why: the block around the image jumps to its review note on a click.
          event.stopPropagation()
          const src = image.currentSrc || image.src
          void readVectorSize(src).then((size) => setViewer({ src, size }))
        }}
      />
      {viewer ? (
        <PanZoomImageDialog
          open
          onOpenChange={(open) => !open && setViewer(null)}
          src={viewer.src}
          size={viewer.size}
          title={alt?.trim() || t('auto.components.sidebar.MarkdownImageLightbox.image', 'Image')}
          showTitle={Boolean(alt?.trim())}
          toolbarActions={<DownloadImageButton src={viewer.src} source={source} title={alt} />}
        />
      ) : null}
    </>
  )
}
