import { contrastRatio, luminance, type Rgba } from '../color/rgba-contrast'
import { readSvgIntrinsicSize, svgMarkupDataUri } from '../file-preview/svg-document'
import type { MarkdownDiagramEmbedImage } from './svg-embed-source'

// Grey levels: white, and the canvas PlantUML's own dark scheme uses.
const LIGHT_PAGE = 255
const DARK_PAGE = 27

/** Enough for the labels of a board of several thousand pixels a side to keep their colour. */
const MAX_MEASURED_PIXELS = 4_000_000
/** Every element is laid out three times: a file of more tags than this would hold the app up. */
const MAX_MEASURED_TAGS = 50_000
/** A pixel a label covers less than this says too little about the label's colour. */
const MIN_COVERAGE = 0.3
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

const onPage = (markup: string, page: number): string =>
  withStyle(markup, `:root{background:rgb(${page} ${page} ${page})!important}`)

function isMeasurable(markup: string): boolean {
  if (!/<(?:text|foreignObject)\b/.test(markup)) {
    return false
  }
  let tag = -1
  for (let tags = 0; tags <= MAX_MEASURED_TAGS; tags += 1) {
    tag = markup.indexOf('<', tag + 1)
    if (tag === -1) {
      return true
    }
  }
  return false
}

/** The drawing's pixels with nothing under it. */
async function raster(
  markup: string,
  { width, height }: { width: number; height: number }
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
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  return context.getImageData(0, 0, canvas.width, canvas.height).data
}

function pixelOnPage(pixels: Uint8ClampedArray, index: number, page: number): Rgba {
  const alpha = pixels[index + 3] / 255
  const under = page * (1 - alpha)
  return [
    pixels[index] * alpha + under,
    pixels[index + 1] * alpha + under,
    pixels[index + 2] * alpha + under,
    1
  ]
}

/**
 * Tells, for a page, the share of a drawing's text that cannot be told from what is under it. A
 * copy with the text in one marker colour shows where text is, even as pale as its background.
 */
async function measureText({
  markup,
  size
}: MarkdownDiagramEmbedImage): Promise<(page: number) => number> {
  if (!size || !isMeasurable(markup)) {
    return () => 0
  }
  const [drawn, marked, bare] = await Promise.all([
    raster(markup, size),
    raster(
      withStyle(
        markup,
        'text,text *{fill:#f0f!important;stroke:none!important}foreignObject *{color:#f0f!important}'
      ),
      size
    ),
    raster(
      withStyle(
        markup,
        'text,text *{visibility:hidden!important}foreignObject *{color:transparent!important}'
      ),
      size
    )
  ])
  return (page) => {
    let text = 0
    let hidden = 0
    for (let index = 0; index < drawn.length; index += 4) {
      if (
        marked[index] === bare[index] &&
        marked[index + 1] === bare[index + 1] &&
        marked[index + 2] === bare[index + 2] &&
        marked[index + 3] === bare[index + 3]
      ) {
        continue
      }
      const under = pixelOnPage(bare, index, page)
      const marker = pixelOnPage(marked, index, page)
      const strongest = Math.max(255 - under[0], under[1], 255 - under[2])
      const channel = strongest === 255 - under[0] ? 0 : strongest === under[1] ? 1 : 2
      const covered = (marker[channel] - under[channel]) / (MARKER[channel] - under[channel])
      if (!(covered >= MIN_COVERAGE)) {
        continue
      }
      const shown = pixelOnPage(drawn, index, page)
      const inkOf = (offset: 0 | 1 | 2): number =>
        Math.min(
          255,
          Math.max(0, under[offset] + (shown[offset] - under[offset]) / Math.min(1, covered))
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
}

// A drawing that follows the reader's scheme by itself is left to it, as is one drawn off a page.
const settlesItsOwnColours = (markup: string): boolean =>
  typeof document === 'undefined' || markup.includes('prefers-color-scheme')

/**
 * The drawing to show in a colour scheme. One in colours of its own, an author's or a theme's, is
 * usually made for a white page: when its text cannot be read here, it is shown as drawn for the
 * other scheme, on that scheme's page.
 */
export async function readableDiagram(
  image: MarkdownDiagramEmbedImage,
  dark: boolean,
  drawForOtherScheme?: () => Promise<MarkdownDiagramEmbedImage | null>
): Promise<MarkdownDiagramEmbedImage> {
  if (settlesItsOwnColours(image.markup)) {
    return image
  }
  const [page, otherPage] = dark ? [DARK_PAGE, LIGHT_PAGE] : [LIGHT_PAGE, DARK_PAGE]
  try {
    const hiddenOn = await measureText(image)
    const hidden = hiddenOn(page)
    if (hidden <= HIDDEN_SHARE) {
      return image
    }
    const other = drawForOtherScheme ? await drawForOtherScheme() : image
    if (!other) {
      return image
    }
    const otherHiddenOn = other === image ? hiddenOn : await measureText(other)
    return otherHiddenOn(otherPage) < hidden / 4
      ? { ...other, markup: onPage(other.markup, otherPage) }
      : image
  } catch {
    // Not measurable here: shown as it was drawn.
    return image
  }
}

/** An SVG file is loaded once for both schemes: when its text reads on one page only, that page comes with it. */
export async function readableSvgMarkup(markup: string): Promise<string> {
  if (settlesItsOwnColours(markup)) {
    return markup
  }
  try {
    const hiddenOn = await measureText({ markup, size: readSvgIntrinsicSize(markup) })
    const onLight = hiddenOn(LIGHT_PAGE)
    const onDark = hiddenOn(DARK_PAGE)
    if (onDark > HIDDEN_SHARE && onLight < onDark / 4) {
      return onPage(markup, LIGHT_PAGE)
    }
    return onLight > HIDDEN_SHARE && onDark < onLight / 4 ? onPage(markup, DARK_PAGE) : markup
  } catch {
    return markup
  }
}
