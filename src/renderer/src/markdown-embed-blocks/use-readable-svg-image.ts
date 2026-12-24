import { useEffect, useState } from 'react'
import { isSvgFilePath, svgMarkupDataUri } from '../../../shared/file-preview/svg-document'
import { readableSvgMarkup } from '../../../shared/markdown-embed-blocks/readable-diagram'

function addressOf(src: string): URL | null {
  try {
    return new URL(src, window.location.href)
  } catch {
    // Mistyped: the image shows as broken, and the rest of the page as it is.
    return null
  }
}

/** The source to show for an image this site serves: an SVG whose text needs a page behind it brings one. */
export function useReadableSvgImage(src: string | undefined): string | undefined {
  const [readable, setReadable] = useState<{ src: string; uri: string } | null>(null)
  useEffect(() => {
    const url = src ? addressOf(src) : null
    if (!src || url?.origin !== window.location.origin || !isSvgFilePath(url.pathname)) {
      return
    }
    const unmounted = new AbortController()
    const load = async (): Promise<void> => {
      const response = await fetch(url, { signal: unmounted.signal })
      const markup = response.ok ? await response.text() : ''
      const shown = await readableSvgMarkup(markup)
      if (shown !== markup && !unmounted.signal.aborted) {
        setReadable({ src, uri: svgMarkupDataUri(shown) })
      }
    }
    // Why: the <img> loads the file by itself, so a failure here only leaves it as it was drawn.
    load().catch(() => undefined)
    return () => unmounted.abort()
  }, [src])
  return readable?.src === src ? readable?.uri : src
}
