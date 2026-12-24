import { svgMarkupOfDataUri } from '../../../src/shared/markdown-embed-blocks/readable-svg-image'
import { drawnSvgSize } from '../../../src/shared/markdown-embed-blocks/svg-embed-source'
import { getMobilePalette } from '../theme/mobile-theme'

/** As much as one canvas holds on every iPhone. */
const MAX_PIXELS = 16_000_000
const DENSITY = 2

export const isDrawingUri = (uri: string): boolean => /^data:image\/svg\+xml[;,]/i.test(uri)

/** A drawing as pixels, on the page it is seen on: other apps of the phone take no SVG. */
export async function drawingAsPng(uri: string): Promise<string> {
  const { width, height } = drawnSvgSize(svgMarkupOfDataUri(uri) ?? '')
  const image = new Image()
  image.src = uri
  await image.decode()
  const density = Math.min(DENSITY, Math.sqrt(MAX_PIXELS / (width * height)))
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
