import type React from 'react'
import { useEffect, useState } from 'react'
import type { Element as HastElement } from 'hast'
import { isSvgFilePath, readSvgIntrinsicSize } from '../../../shared/file-preview/svg-document'
import { SvgBoard } from './SvgBoard'

/** Smaller than this it is an icon or a badge, not a board. */
const BOARD_AREA = 40_000

/** The picture a paragraph is there for: an SVG file with nothing beside it. */
export function soleSvgImage(
  paragraph: HastElement | undefined
): { src: string; alt: string } | null {
  const shown = paragraph?.children.filter(
    (child) => child.type !== 'text' || child.value.trim() !== ''
  )
  const image = shown?.length === 1 ? shown[0] : undefined
  if (image?.type !== 'element' || image.tagName !== 'img') {
    return null
  }
  const { src, alt } = image.properties
  return typeof src === 'string' && isSvgFilePath(src.replace(/[?#].*$/, ''))
    ? { src, alt: typeof alt === 'string' ? alt : '' }
    : null
}

const fileName = (src: string): string =>
  decodeURIComponent(
    src
      .replace(/[?#].*$/, '')
      .split('/')
      .at(-1) ?? ''
  )

/** An SVG file this site serves, as a board; `image` is what it was shown as otherwise. */
export function SvgFileBoard({
  src,
  alt,
  image
}: {
  src: string
  alt: string
  image: React.ReactNode
}): React.ReactNode {
  const [file, setFile] = useState<{ src: string; markup: string | null } | null>(null)
  useEffect(() => {
    const unmounted = new AbortController()
    const load = async (): Promise<string | null> => {
      const url = new URL(src, window.location.href)
      if (url.origin !== window.location.origin) {
        return null
      }
      const response = await fetch(url, { signal: unmounted.signal })
      const markup = response.ok ? await response.text() : ''
      const size = readSvgIntrinsicSize(markup)
      return size && size.width * size.height >= BOARD_AREA ? markup : null
    }
    void load()
      .catch(() => null)
      .then((markup) => !unmounted.signal.aborted && setFile({ src, markup }))
    return () => unmounted.abort()
  }, [src])
  if (file?.src !== src) {
    return null
  }
  return file.markup === null ? (
    image
  ) : (
    <SvgBoard markup={file.markup} title={alt || fileName(src)} />
  )
}
