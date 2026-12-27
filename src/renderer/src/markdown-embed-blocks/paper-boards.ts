import { translate } from '@/i18n/i18n'
import type { PanZoomSize } from '../../../shared/document-preview/pan-zoom-view'

export type BoardSource = {
  markup: string
  size: PanZoomSize
  title: string
  /** Mermaid diagrams take their colours from the page. */
  mermaid: boolean
}

/** What each board block in a document draws, whether or not its canvas is there. */
export const boardSources = new WeakMap<Element, BoardSource>()

const BOARDS = '[data-board-block]'
/** Where a picture is still read or drawn, and where one did not come; the value says which it is. */
const COMING = 'data-picture-coming'
const MISSING = 'data-picture-missing'
/** A picture may come from a computer far away. */
const COMES_WITHIN_MS = 30_000
const LOOK_AGAIN_MS = 50

/** Waits, while the document is open, for the pictures in it that are still read or drawn. */
export async function whenPicturesAreThere(onScreen: Element): Promise<void> {
  const until = performance.now() + COMES_WITHIN_MS
  while (
    onScreen.isConnected &&
    onScreen.querySelector(`[${COMING}]`) &&
    performance.now() < until
  ) {
    await new Promise((resolve) => setTimeout(resolve, LOOK_AGAIN_MS))
  }
}

/** Paper has a line where a picture did not come: a gap would not be noticed. */
function nameMissingPictures(copy: Element): void {
  for (const place of copy.querySelectorAll(`[${COMING}], [${MISSING}]`)) {
    const note = document.createElement('span')
    note.style.cssText = 'display:block;color:#57606a'
    note.textContent = translate(
      'markdownEmbedBlocks.pictureNotExported',
      'A picture here could not be put into this document: {{name}}',
      { name: place.getAttribute(COMING) ?? place.getAttribute(MISSING) }
    )
    place.replaceWith(note)
  }
}

/** In a copy of a document made for export, puts each whole drawing where the reader has a canvas. */
export async function drawBoardsForPaper(onScreen: Element, copy: Element): Promise<void> {
  const sources = Array.from(onScreen.querySelectorAll(BOARDS), (block) => boardSources.get(block))
  const copies = Array.from(copy.querySelectorAll(BOARDS))
  nameMissingPictures(copy)
  if (sources.length === 0) {
    return
  }
  const { boardOnPaper } = await import('./board/board-on-paper')
  for (const [index, source] of sources.entries()) {
    if (source) {
      copies[index]?.replaceWith(boardOnPaper(source))
    }
  }
}
