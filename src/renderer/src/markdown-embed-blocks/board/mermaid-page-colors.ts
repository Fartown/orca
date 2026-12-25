import {
  mermaidSvgHasAuthoredLabelColors,
  readableMermaidLabels
} from '../../../../shared/document-preview/mermaid-diagram'
import { surfaceColor } from '../surface-color'

/** Labels hide the lines under them with the colour of the page, which is not the same everywhere. */
export function matchMermaidToPage(layer: HTMLElement, root: SVGSVGElement, markup: string): void {
  layer.style.setProperty('--pele-bg', surfaceColor(layer) ?? null)
  if (mermaidSvgHasAuthoredLabelColors(markup)) {
    readableMermaidLabels(root)
  }
}
