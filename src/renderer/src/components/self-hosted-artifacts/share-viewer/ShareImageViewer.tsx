import React, { useContext, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { useReadableSvgImage } from '@/markdown-embed-blocks/use-readable-svg-image'
import { ZoomablePreviewImage } from '@/markdown-embed-blocks/ZoomablePreviewImage'
import { SHARE_COMMENT_CHROME_ATTRIBUTE } from './share-comment-blocks'
import { ShareImageSizesContext } from './share-document-context'

const lengthOf = (value: number | string | undefined): number | string | undefined =>
  typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value

/** An image of a shared page, which opens as it does in Orca, or says that it did not load. */
export function ShareImage({
  src,
  alt,
  width,
  height,
  style,
  ...props
}: React.ComponentProps<'img'>): React.JSX.Element {
  const t = useTranslate()
  const shownSrc = useReadableSvgImage(src)
  const sizes = useContext(ShareImageSizesContext)
  const [fileWidth, fileHeight] = (src && sizes[src]) || []
  const [failedSrc, setFailedSrc] = useState<string>()
  if (shownSrc && failedSrc === shownSrc) {
    return (
      <span className="share-image-missing" {...{ [SHARE_COMMENT_CHROME_ATTRIBUTE]: '' }}>
        {t('markdownReader.page.imageFailed', 'Image not loaded: {{name}}', { name: alt || src })}
      </span>
    )
  }
  return (
    <ZoomablePreviewImage
      {...props}
      loading="lazy"
      // Its place is kept until it comes; the size that the document gives goes by its width.
      width={fileWidth ?? width}
      height={fileHeight ?? height}
      style={
        fileWidth && (width || height)
          ? {
              ...style,
              ...(width ? { width: lengthOf(width) } : { width: 'auto', height: lengthOf(height) })
            }
          : style
      }
      src={shownSrc}
      alt={alt ?? ''}
      source={src}
      // A page on the local network has no https, and browsers then take no pictures.
      canCopy={window.isSecureContext}
      onError={() => setFailedSrc(shownSrc)}
    />
  )
}
