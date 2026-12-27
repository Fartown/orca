import { renderImagePngDataUrl } from '@/components/editor/document-images/image-png-export'
import { svgMarkupDataUri } from '../../../../shared/file-preview/svg-document'
import {
  drawingMarkup,
  type BoardPicture
} from '../../../../shared/markdown-embed-blocks/board/board-picture'
import { embedPictures } from '../../../../shared/markdown-embed-blocks/board/board-pictures'

const REVOKE_MS = 30_000

async function picturePng(
  { drawing, size }: BoardPicture,
  background: string | null
): Promise<string> {
  await embedPictures(drawing)
  return renderImagePngDataUrl(svgMarkupDataUri(drawingMarkup(drawing)), size, background, true)
}

export function downloadFile(name: string, content: Blob | string): void {
  const url = typeof content === 'string' ? content : URL.createObjectURL(content)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  anchor.click()
  if (typeof content !== 'string') {
    window.setTimeout(() => URL.revokeObjectURL(url), REVOKE_MS)
  }
}

/** How something the reader asked for ended. */
export type BoardOutcome =
  | 'copied'
  | 'downloaded'
  | 'pictureDownloaded'
  | 'copyRefused'
  | 'copyUndrawn'
  | 'downloadUndrawn'

type PictureFile = { picture: () => BoardPicture; background: string | null; name: string }

export async function downloadPicture(file: PictureFile): Promise<BoardOutcome> {
  try {
    downloadFile(file.name, await picturePng(file.picture(), file.background))
    return 'downloaded'
  } catch {
    return 'downloadUndrawn'
  }
}

export async function downloadMarkup(name: string, markup: () => string): Promise<BoardOutcome> {
  try {
    downloadFile(name, new Blob([markup()], { type: 'image/svg+xml' }))
    return 'downloaded'
  } catch {
    return 'downloadUndrawn'
  }
}

export async function copyPicture(file: PictureFile): Promise<BoardOutcome> {
  let png: string
  try {
    png = await picturePng(file.picture(), file.background)
  } catch {
    return 'copyUndrawn'
  }
  try {
    await window.api.ui.writeClipboardImage(png)
    return 'copied'
  } catch {
    // A page without https may not put pictures on the clipboard, but it can hand over a file.
    downloadFile(file.name, png)
    return 'pictureDownloaded'
  }
}

export async function copyWords(words: string): Promise<BoardOutcome> {
  try {
    await window.api.ui.writeClipboardText(words)
    return 'copied'
  } catch {
    return 'copyRefused'
  }
}
