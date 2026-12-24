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

/** In a copy of a document made for export, puts each whole drawing where the reader has a canvas. */
export async function drawBoardsForPaper(onScreen: Element, copy: Element): Promise<void> {
  const sources = Array.from(onScreen.querySelectorAll(BOARDS), (block) => boardSources.get(block))
  if (sources.length === 0) {
    return
  }
  const copies = Array.from(copy.querySelectorAll(BOARDS))
  const { boardOnPaper } = await import('./board/board-on-paper')
  for (const [index, source] of sources.entries()) {
    if (source) {
      copies[index]?.replaceWith(boardOnPaper(source))
    }
  }
}
