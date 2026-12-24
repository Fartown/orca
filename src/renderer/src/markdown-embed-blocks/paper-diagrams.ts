import { svgMarkupDataUri } from '../../../shared/file-preview/svg-document'
import { svgDiagrams } from '../../../shared/markdown-embed-blocks/svg-diagram-store'

/** The source behind each drawing on screen, for whoever needs it drawn another way. */
export const diagramSources = new WeakMap<Element, string>()

/** In a copy of a document made for export, shows every drawing in light colours: paper is white. */
export async function drawDiagramsForPaper(onScreen: Element, copy: Element): Promise<void> {
  const copies = copy.querySelectorAll('svg')
  await Promise.all(
    Array.from(onScreen.querySelectorAll('svg'), async (svg, index) => {
      const source = diagramSources.get(svg)
      const drawn = source && (await svgDiagrams.draw(source, false))
      if (drawn && 'markup' in drawn) {
        copies[index]?.querySelector('image')?.setAttribute('href', svgMarkupDataUri(drawn.markup))
      }
    })
  )
}
