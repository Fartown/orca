import { useCallback } from 'react'
import { svgMarkupDataUri } from '../../../src/shared/file-preview/svg-document'
import {
  withPictures,
  type BringPicture
} from '../../../src/shared/markdown-embed-blocks/board/board-pictures'
import { svgMarkupOfDataUri } from '../../../src/shared/markdown-embed-blocks/readable-svg-image'
import { drawnSvgSize } from '../../../src/shared/markdown-embed-blocks/svg-embed-source'
import { getMobilePalette } from '../theme/mobile-theme'
import { pictureFromComputer, useDocumentContact } from './drawing-pictures'

const DENSITY = 2
/** As much as one canvas holds on every iPhone. */
const MAX_PIXELS = 16_000_000
/** A canvas with a longer side comes out blank. */
const MAX_SIDE = 16_384

export const isDrawingUri = (uri: string): boolean => /^data:image\/svg\+xml[;,]/i.test(uri)

async function drawingAsPng(uri: string, bring: BringPicture): Promise<string> {
  const markup = svgMarkupOfDataUri(uri) ?? ''
  const { width, height } = drawnSvgSize(markup)
  const image = new Image()
  image.src = svgMarkupDataUri(await withPictures(markup, bring))
  await image.decode()
  // As `imagePngLayout` of the desktop, which is upstream's and draws on code a phone's page lacks.
  const density = Math.min(
    DENSITY,
    Math.sqrt(MAX_PIXELS / (width * height)),
    MAX_SIDE / Math.max(width, height)
  )
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.floor(width * density))
  canvas.height = Math.max(1, Math.floor(height * density))
  const context = canvas.getContext('2d')
  if (!context) {
    throw new Error('No canvas to draw the picture on')
  }
  context.fillStyle = getMobilePalette().bgBase
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/png')
}

/** Makes pixels of a drawing, on the page it is seen on: other apps of the phone take no SVG. */
export function useDrawingAsPng(): (uri: string) => Promise<string> {
  const contact = useDocumentContact()
  return useCallback(
    (uri) => drawingAsPng(uri, (address) => pictureFromComputer(contact, address)),
    [contact]
  )
}
