import { decodeSvgBase64, svgMarkupDataUri } from '../file-preview/svg-document'
import { readableSvgMarkup } from './readable-diagram'

/** An image file as documents show it: an SVG whose text needs a page behind it brings one. */
export async function readableSvgBlob(blob: Blob): Promise<Blob> {
  if (!blob.type.startsWith('image/svg')) {
    return blob
  }
  const markup = await blob.text()
  const readable = await readableSvgMarkup(markup)
  return readable === markup ? blob : new Blob([readable], { type: blob.type })
}

/** The markup of an SVG held in a data URI; null for any other image. */
export function svgMarkupOfDataUri(uri: string): string | null {
  const comma = uri.indexOf(',')
  const header = uri.slice(0, comma)
  if (!/^data:image\/svg\+xml/i.test(header)) {
    return null
  }
  try {
    const payload = uri.slice(comma + 1)
    return /;base64$/i.test(header) ? decodeSvgBase64(payload) : decodeURIComponent(payload)
  } catch {
    return null
  }
}

/** `readableSvgBlob` for an image already loaded as a data URI. */
export async function readableSvgDataUri(uri: string): Promise<string> {
  const markup = svgMarkupOfDataUri(uri)
  const readable = markup && (await readableSvgMarkup(markup))
  return readable && readable !== markup ? svgMarkupDataUri(readable) : uri
}
