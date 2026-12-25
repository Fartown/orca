import React, { useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { useReadableSvgImage } from '@/markdown-embed-blocks/use-readable-svg-image'
import { ZoomablePreviewImage } from '@/markdown-embed-blocks/ZoomablePreviewImage'
import { SHARE_COMMENT_CHROME_ATTRIBUTE } from './share-comment-blocks'

/** An image of a shared page, which opens as it does in Orca, or says that it did not load. */
export function ShareImage({ src, alt, ...props }: React.ComponentProps<'img'>): React.JSX.Element {
  const t = useTranslate()
  const shownSrc = useReadableSvgImage(src)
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
      src={shownSrc}
      alt={alt ?? ''}
      source={src}
      // A page on the local network has no https, and browsers then take no pictures.
      canCopy={window.isSecureContext}
      onError={() => setFailedSrc(shownSrc)}
    />
  )
}
