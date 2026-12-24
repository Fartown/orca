import type { MarkdownDiagramEmbedLanguage } from '../../../shared/markdown-embed-blocks/diagram-embed-language'
import { svgMarkupDataUri } from '../../../shared/file-preview/svg-document'
import { DIAGRAM_STORES } from './diagram-stores'

export type DiagramFence = { language: MarkdownDiagramEmbedLanguage; source: string }

/** The fence behind each drawing on screen, for whoever needs it drawn another way. */
export const diagramFences = new WeakMap<Element, DiagramFence>()

/** In a copy of a document made for export, shows every drawing in light colours: paper is white. */
export async function drawDiagramsForPaper(onScreen: Element, copy: Element): Promise<void> {
  const copies = copy.querySelectorAll('svg')
  await Promise.all(
    Array.from(onScreen.querySelectorAll('svg'), async (svg, index) => {
      const fence = diagramFences.get(svg)
      const drawn = fence && (await DIAGRAM_STORES[fence.language].draw(fence.source, false))
      if (drawn && 'markup' in drawn) {
        copies[index]?.querySelector('image')?.setAttribute('href', svgMarkupDataUri(drawn.markup))
      }
    })
  )
}
