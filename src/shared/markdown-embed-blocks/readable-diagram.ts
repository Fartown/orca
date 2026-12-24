import { contrastRatio, luminance, type Rgba } from '../color/rgba-contrast'
import { svgMarkupDataUri } from '../file-preview/svg-document'
import type { MarkdownDiagramEmbedImage } from './svg-embed-source'

// White, and the canvas PlantUML's own dark scheme uses.
const LIGHT_PAGE = '#ffffff'
const DARK_PAGE = '#1b1b1b'

const MAX_MEASURED_PIXELS = 2_000_000
/** Below this share, what cannot be read is a detail and not a label. */
const HIDDEN_SHARE = 0.02
const MARKER = [255, 0, 255] as const

function withStyle(markup: string, css: string): string {
  const end = markup.lastIndexOf('</svg')
  if (end === -1) {
    throw new Error('No svg root to style')
  }
  return `${markup.slice(0, end)}<style>${css}</style>${markup.slice(end)}`
}

async function raster(
  markup: string,
  { width, height }: { width: number; height: number },
  page: string
): Promise<Uint8ClampedArray> {
  const image = new Image()
  image.src = svgMarkupDataUri(markup)
  await image.decode()
  const scale = Math.min(1, Math.sqrt(MAX_MEASURED_PIXELS / (width * height)))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) {
    throw new Error('No canvas to measure the drawing on')
  }
  context.fillStyle = page
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  return context.getImageData(0, 0, canvas.width, canvas.height).data
}

/**
 * Of a drawing's text, the share that cannot be told from what is under it on `page`. A copy with
 * the text in one marker colour shows where text is, even where it is as pale as its background.
 */
async function hiddenTextShare(image: MarkdownDiagramEmbedImage, page: string): Promise<number> {
  const { markup, size } = image
  if (!size || !/<(?:text|foreignObject)\b/.test(markup)) {
    return 0
  }
  const [drawn, marked, bare] = await Promise.all([
    raster(markup, size, page),
    raster(
      withStyle(
        markup,
        'text,text *{fill:#f0f!important;stroke:none!important}foreignObject *{color:#f0f!important}'
      ),
      size,
      page
    ),
    raster(
      withStyle(
        markup,
        'text,text *{visibility:hidden!important}foreignObject *{color:transparent!important}'
      ),
      size,
      page
    )
  ])
  let text = 0
  let hidden = 0
  for (let index = 0; index < drawn.length; index += 4) {
    if (marked[index + 1] === bare[index + 1] && marked[index] === bare[index]) {
      continue
    }
    const under: Rgba = [bare[index], bare[index + 1], bare[index + 2], 1]
    const channel = under[1] > 127 ? 1 : 0
    const covered = (marked[index + channel] - under[channel]) / (MARKER[channel] - under[channel])
    if (!(covered >= 0.5)) {
      continue
    }
    const inkOf = (offset: 0 | 1 | 2): number =>
      Math.min(
        255,
        Math.max(0, under[offset] + (drawn[index + offset] - under[offset]) / Math.min(1, covered))
      )
    text += 1
    // Pale captions are common on white and still read there; the same ratio on a dark ground does not.
    const minimum = luminance(under) < 0.2 ? 3 : 1.8
    if (contrastRatio([inkOf(0), inkOf(1), inkOf(2), 1], under) < minimum) {
      hidden += 1
    }
  }
  return text === 0 ? 0 : hidden / text
}

/**
 * The drawing to show in a colour scheme. One in colours of its own, an author's or a theme's, is
 * usually made for a white page: when its text cannot be read here, it is shown as drawn for the
 * other scheme, on that scheme's page.
 */
export async function readableDiagram(
  image: MarkdownDiagramEmbedImage,
  dark: boolean,
  drawForOtherScheme: () => Promise<MarkdownDiagramEmbedImage | null> = async () => image
): Promise<MarkdownDiagramEmbedImage> {
  // A drawing that follows the reader's scheme by itself is left to it.
  if (typeof document === 'undefined' || image.markup.includes('prefers-color-scheme')) {
    return image
  }
  const [page, otherPage] = dark ? [DARK_PAGE, LIGHT_PAGE] : [LIGHT_PAGE, DARK_PAGE]
  try {
    const hidden = await hiddenTextShare(image, page)
    const other = hidden > HIDDEN_SHARE ? await drawForOtherScheme() : null
    return other && (await hiddenTextShare(other, otherPage)) < hidden / 4
      ? { ...other, markup: withStyle(other.markup, `:root{background:${otherPage}!important}`) }
      : image
  } catch {
    // Not measurable here: shown as it was drawn.
    return image
  }
}
