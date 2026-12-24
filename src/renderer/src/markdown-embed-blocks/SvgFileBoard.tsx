import type React from 'react'
import { useContext, useMemo } from 'react'
import type { Element as HastElement } from 'hast'
import { isSvgFilePath, readSvgIntrinsicSize } from '../../../shared/file-preview/svg-document'
import { useEmbedFile } from './embed-files'
import { EmbedSurfaceContext } from './embed-surface'
import { SvgBoard } from './SvgBoard'

/** Smaller than this it is an icon or a badge, not a board. */
const BOARD_AREA = 40_000

/** The picture a paragraph is there for: an SVG file with nothing beside it. */
export function soleSvgImage(
  paragraph: HastElement | undefined
): { path: string; alt: string } | null {
  const shown = paragraph?.children.filter(
    (child) => child.type !== 'text' || child.value.trim() !== ''
  )
  const image = shown?.length === 1 ? shown[0] : undefined
  if (image?.type !== 'element' || image.tagName !== 'img') {
    return null
  }
  const { src, alt } = image.properties
  const path = typeof src === 'string' ? src.replace(/[?#].*$/, '') : ''
  return isSvgFilePath(path) ? { path, alt: typeof alt === 'string' ? alt : '' } : null
}

function isBoardSized(markup: string): boolean {
  const size = readSvgIntrinsicSize(markup)
  return size !== null && size.width * size.height >= BOARD_AREA
}

/** An SVG file beside the document, as a board; `image` is what it is shown as otherwise. */
export function SvgFileBoard({
  path,
  alt,
  image
}: {
  path: string
  alt: string
  image: React.ReactNode
}): React.ReactNode {
  const { files } = useContext(EmbedSurfaceContext)
  const file = useEmbedFile(files, path, true)
  const markup = file.state === 'read' ? file.text : null
  const isBoard = useMemo(() => markup !== null && isBoardSized(markup), [markup])
  if (file.state === 'reading') {
    return null
  }
  return markup !== null && isBoard ? <SvgBoard markup={markup} title={alt} file={path} /> : image
}
