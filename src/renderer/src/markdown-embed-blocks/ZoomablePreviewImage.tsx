import React, { useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { PanZoomSize } from '../../../shared/document-preview/pan-zoom-view'
import { isSvgFilePath, readSvgIntrinsicSize } from '../../../shared/file-preview/svg-document'
import { dataUrlBlob } from '@/components/markdown-reader/image/data-url-blob'
import { imageFileName } from '@/components/markdown-reader/image/image-file-name'
import { PictureWindow } from './PictureWindow'

type Viewer = {
  src: string
  size: PanZoomSize
  isDrawing: boolean
  thumbnail: HTMLImageElement
}

/** An SVG sized only by its viewBox loads with a browser default size; its markup has the real one. */
async function readVectorSize(src: string): Promise<PanZoomSize | null> {
  // Only sources already in memory: a remote image is not fetched a second time to measure it.
  if (!/^(?:blob|data):/i.test(src)) {
    return null
  }
  try {
    const blob = dataUrlBlob(src) ?? (await (await fetch(src)).blob())
    return blob.type.startsWith('image/svg') ? readSvgIntrinsicSize(await blob.text()) : null
  } catch {
    return null
  }
}

/** A height alone has to be said again: the page gives pictures the one that goes with their width. */
function sizeOf({ width, height }: React.ComponentProps<'img'>): React.CSSProperties | undefined {
  return height === undefined || width !== undefined
    ? undefined
    : { width: 'auto', height: /^\d+$/.test(String(height)) ? Number(height) : height }
}

/** The name of the file, for a picture that the document says nothing of. */
const nameOf = (source: string | undefined): string | undefined =>
  source && !/^(?:data|blob):/i.test(source) ? imageFileName(source, undefined, '') : undefined

type ZoomablePreviewImageProps = React.ComponentProps<'img'> & {
  /** What the document says the image is, for the name of a download. */
  source?: string
  /** Off where the clipboard takes no pictures. */
  canCopy?: boolean
  /** Handles a modified click (open the file); true when it did, so the viewer stays closed. */
  onModifierClick?: (event: React.MouseEvent<HTMLImageElement>) => boolean
}

/** A document image that fills the window on a plain click. */
export function ZoomablePreviewImage({
  source,
  canCopy = true,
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
        style={{ ...sizeOf(props), ...props.style }}
        alt={alt ?? ''}
        // A linked image keeps the link's pointer: its click opens the link, not the viewer.
        className={cn(className, 'cursor-zoom-in [a_&]:cursor-pointer')}
        tabIndex={0}
        aria-haspopup="dialog"
        onKeyDown={(event) => {
          if (
            (event.key === 'Enter' || event.key === ' ') &&
            event.target === event.currentTarget
          ) {
            event.preventDefault()
            event.currentTarget.click()
          }
        }}
        onClick={(event) => {
          const image = event.currentTarget
          if (onModifierClick?.(event) || image.closest('a') || image.naturalWidth === 0) {
            return
          }
          // Why: the block around the image jumps to its review note on a click.
          event.stopPropagation()
          const src = image.currentSrc || image.src
          const natural = { width: image.naturalWidth, height: image.naturalHeight }
          void readVectorSize(src).then((vector) =>
            setViewer({
              src,
              size: vector ?? natural,
              isDrawing: vector !== null || isSvgFilePath((source ?? src).replace(/[?#].*$/, '')),
              thumbnail: image
            })
          )
        }}
      />
      {viewer ? (
        <PictureWindow
          {...viewer}
          title={
            alt?.trim() ||
            nameOf(source) ||
            t('auto.components.sidebar.MarkdownImageLightbox.image', 'Image')
          }
          source={source}
          canCopy={canCopy}
          onClose={() => setViewer(null)}
        />
      ) : null}
    </>
  )
}
